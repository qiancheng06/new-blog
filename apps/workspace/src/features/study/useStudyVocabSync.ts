"use client"

import { useEffect, useRef, useState } from "react"
import {
  fetchMaimemoDiagnosis,
  fetchMaimemoProgress,
  fetchStudyVocabPlan,
  resolveStudyVocabPercent,
  type MaimemoDiagnosisResponse,
  type MaimemoProgressResponse,
  type VocabPlanResponse,
} from "./studyApi"

// Shanghai UTC+08, with 00:00–02:59 belonging to the previous study day.
const STUDY_OFFSET = (8 - 3) * 3_600_000

export function studyDay(now = Date.now()) {
  return new Date(now + STUDY_OFFSET).toISOString().slice(0, 10)
}

export function formatStudySample(iso: string) {
  if (!Number.isFinite(Date.parse(iso))) return "时间未知"
  return new Date(Date.parse(iso) + 8 * 3_600_000).toISOString().slice(0, 16).replace("T", " ")
}

export interface VocabState {
  day: string
  revision: number
  plan: VocabPlanResponse | null
  legacy: MaimemoProgressResponse | null
  diagnosis: MaimemoDiagnosisResponse | null
  lastDiagnosis: string | null
  lastSuccess: string | null
  error: string | null
  loading: boolean
  refreshing: boolean
}

function initialState(): VocabState {
  return {
    day: studyDay(), revision: 0, plan: null, legacy: null, diagnosis: null,
    lastDiagnosis: null, lastSuccess: null, error: null, loading: true, refreshing: false,
  }
}

function currentSample(iso: string | null, day: string): iso is string {
  return !!iso && Number.isFinite(Date.parse(iso)) && studyDay(Date.parse(iso)) === day
}

// One owner per mounted view. A manual refresh supersedes a background read,
// while focus, visibility and the cutoff timer can all join the same request.
export function createStudyVocabSync(
  withDiagnosis: boolean,
  publish: (next: VocabState) => void,
  fetcher?: <T>(path: string) => Promise<T>,
) {
  let state = initialState()
  let pending: "manual" | "background" | null = null
  let sequence = 0
  let lastAttempt = 0

  function commit(patch: Partial<VocabState>) {
    state = { ...state, ...patch }
    publish(state)
  }

  async function load(kind: "manual" | "background" | "saved" = "background"): Promise<void> {
    const day = studyDay()
    const changed = state.day !== day
    const refresh = kind === "manual"
    if (!changed && pending && (kind === "background" || (refresh && pending === "manual"))) return
    const id = ++sequence
    pending = refresh ? "manual" : "background"
    const recheck = lastAttempt !== 0 && !changed && kind !== "saved"
    lastAttempt = Date.now()
    if (changed) {
      commit({ ...initialState(), lastSuccess: state.lastSuccess, lastDiagnosis: state.lastDiagnosis, refreshing: refresh })
    } else {
      commit({ refreshing: refresh })
    }

    const options = {
      refresh, fetcher,
      onConfigurationChanged() {
        if (id !== sequence || day !== studyDay()) throw new Error("Superseded")
        commit({ ...initialState(), revision: state.revision, refreshing: refresh })
      },
    }
    const [planResult, detail] = await Promise.all([
      fetchStudyVocabPlan(options).catch(() => undefined),
      withDiagnosis ? fetchMaimemoDiagnosis(options).catch(() => null) : null,
    ])
    if (id !== sequence) return
    // Only a confirmed 404 can use the legacy progress endpoint.
    const legacy = planResult === null
      ? await fetchMaimemoProgress(options).catch(() => null)
      : null
    if (id !== sequence) return
    pending = null
    if (day !== studyDay()) return load()

    const plan = planResult ?? null
    const today = plan?.todayPlan
    const sample = today?.asOf ?? legacy?.fetchedAt ?? null
    const inactive = plan
      ? !plan.config.enabled || (today?.dataStatus === "unconfigured" && !today.degraded)
      : legacy?.status === "unconfigured"
    let error: string | null = null
    if (!plan && !legacy) error = "同步失败"
    else if (today && today.currentStudyDate !== day) error = "学习日已变化"
    else if (!inactive) {
      const status = today?.dataStatus ?? legacy?.status
      if (status === "unauthorized") error = "授权失效"
      else if (status === "rate_limited") error = "请求过于频繁"
      else if (today?.partial || status === "partial") error = "数据不完整"
      else if (today ? today.degraded || today.mode === "unconfigured" : legacy?.stale || legacy?.status !== "ok" || !legacy.progress) {
        error = "同步失败"
      } else if (!currentSample(sample, day) || (state.lastSuccess && Date.parse(sample) < Date.parse(state.lastSuccess))) {
        error = "采样时间异常"
      }
    }
    const cachedSample = (today?.stale && today.cached && !today.partial) || (legacy?.stale && legacy.cached)
    let lastSuccess = state.lastSuccess
    if (!error) lastSuccess = inactive ? null : sample
    else if (cachedSample && currentSample(sample, day) && (!lastSuccess || Date.parse(sample) > Date.parse(lastSuccess))) {
      lastSuccess = sample
    }

    // A parallel diagnosis may have sampled another day or configuration.
    // Never pair its counters with the accepted plan, even when both returned 200.
    const auto = today?.autoCompletion
    const summary = detail?.summary
    const matches = !today?.asOf || (
      auto && summary && detail.asOf && Date.parse(detail.asOf) === Date.parse(today.asOf)
      && auto.finishedWords === summary.finished && auto.trueNewCount === summary.trueNewCount
      && auto.studyMinutes === summary.studyMinutes
      && (auto.maimemoTotalWords == null || auto.maimemoTotalWords === summary.total)
    )
    const complete = detail?.status === "ok" && !detail.stale && !detail.partial && summary
      && currentSample(detail.asOf, day) && matches
    const diagnosis = complete || (detail?.status === "unconfigured" && inactive) ? detail : null
    const lastDiagnosis = diagnosis ? diagnosis.asOf : state.lastDiagnosis

    // The parallel overview may have read SQLite before the first live plan
    // recorded a check-in. Only the overview decides whether a day qualifies.
    const mayHaveCheckedIn = kind !== "saved" && today && !today.stale && !today.cached && auto &&
      (auto.completed || auto.studyMinutes >= 15 || (auto.maimemoTotalWords != null &&
        auto.maimemoTotalWords > 0 && auto.finishedWords >= auto.maimemoTotalWords))

    commit({
      day, revision: state.revision + Number(Boolean(recheck || mayHaveCheckedIn)),
      plan: error ? null : plan, legacy: error ? null : legacy,
      diagnosis: error ? null : diagnosis, lastDiagnosis, lastSuccess, error, refreshing: false, loading: false,
    })
  }

  function resume() {
    const elapsed = Date.now() - lastAttempt
    const age = state.lastSuccess ? Date.now() - Date.parse(state.lastSuccess) : elapsed
    // A healthy diagnosis is reusable for 90 seconds. Allow a failed request
    // to retry sooner without firing twice for visibilitychange + focus.
    const due = age >= 90_000 || state.error || (withDiagnosis && !state.diagnosis)
    if (state.day !== studyDay() || elapsed < 0 || (elapsed > 1000 && due)) {
      void load()
    }
  }

  return { load, resume, stop() { sequence++ } }
}

export function useStudyVocabSync(withDiagnosis: boolean, refreshTick = 0) {
  const [state, setState] = useState(initialState)
  const sync = useRef<ReturnType<typeof createStudyVocabSync> | null>(null)
  useEffect(() => {
    const owner = createStudyVocabSync(withDiagnosis, setState)
    sync.current = owner
    let timer: number
    function wake() {
      window.clearTimeout(timer)
      if (document.visibilityState !== "hidden") owner.resume()
      timer = window.setTimeout(wake, 86_400_000 - ((Date.now() + STUDY_OFFSET) % 86_400_000))
    }
    void owner.load()
    wake()
    window.addEventListener("focus", wake)
    window.addEventListener("pageshow", wake)
    document.addEventListener("visibilitychange", wake)
    return () => {
      owner.stop()
      sync.current = null
      window.clearTimeout(timer)
      window.removeEventListener("focus", wake)
      window.removeEventListener("pageshow", wake)
      document.removeEventListener("visibilitychange", wake)
    }
  }, [withDiagnosis])
  useEffect(() => {
    if (refreshTick) void sync.current?.load()
  }, [refreshTick])

  return {
    ...state,
    percent: resolveStudyVocabPercent(state.plan, state.legacy),
    warning: state.error
      ? `${state.error}，进度已过期 · ${state.lastSuccess ? "上次成功 " + formatStudySample(state.lastSuccess) + "（上海）" : "暂无成功采样"}`
      : null,
    refresh: () => void sync.current?.load("manual"),
    reloadAfterSave: () => sync.current?.load("saved"),
  }
}
