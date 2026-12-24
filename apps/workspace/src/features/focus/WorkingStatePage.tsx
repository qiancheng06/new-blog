"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import { Pin, RefreshCw, RotateCcw, Save, Sparkles } from "lucide-react"
import Link from "next/link"
import {
  describeMemoryApiError,
  getMemoryWorkingState,
  isMemoryPinned,
  isWorkingStatePopulated,
  memoryStateLabel,
  patchMemoryWorkingState,
  resetMemoryWorkingState,
  type MemoryProjectionState,
  type MemoryWorkingStateRow,
} from "@/features/memory/memoryApi"
import { listRuntimeProjects, runtimeApiErrorMessage, type RuntimeProject } from "@/features/workspace/runtimeWorkApi"
import { StateBlock } from "@/shared/ui/StateBlock"

interface WorkingStateDraft {
  projectId: string
  topics: string
  questions: string
  pinned: boolean
  state: MemoryProjectionState
  reason: string
}

const emptyDraft: WorkingStateDraft = {
  projectId: "",
  topics: "",
  questions: "",
  pinned: false,
  state: "active",
  reason: "",
}

export function WorkingStatePage({ embedded = false }: { embedded?: boolean } = {}) {
  const [workingState, setWorkingState] = useState<MemoryWorkingStateRow | null>(null)
  const [projects, setProjects] = useState<RuntimeProject[]>([])
  const [draft, setDraft] = useState<WorkingStateDraft>(emptyDraft)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  const [resetReason, setResetReason] = useState("清空重置工作态")
  const [stateError, setStateError] = useState("")
  const [projectsError, setProjectsError] = useState("")
  const [notice, setNotice] = useState("")

  const syncDraftFromState = useCallback((row: MemoryWorkingStateRow) => {
    setDraft({
      projectId: row.current_project_id ?? "",
      topics: row.active_topics.join("，"),
      questions: row.current_questions.join("\n"),
      pinned: isMemoryPinned(row.pinned),
      state: row.state,
      reason: "",
    })
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    setStateError("")
    setProjectsError("")
    const [stateResult, projectResult] = await Promise.allSettled([
      getMemoryWorkingState(),
      listRuntimeProjects(),
    ])
    if (stateResult.status === "fulfilled") {
      setWorkingState(stateResult.value)
      syncDraftFromState(stateResult.value)
    } else {
      setStateError(runtimeApiErrorMessage(stateResult.reason, "Persona API 暂不可用。启动本地服务后可读取当前工作状态。"))
    }
    if (projectResult.status === "fulfilled") setProjects(projectResult.value)
    else setProjectsError(runtimeApiErrorMessage(projectResult.reason, "运行项目列表暂不可用。"))
    setLoading(false)
  }, [syncDraftFromState])

  useEffect(() => { void load() }, [load])

  const activeProjects = useMemo(
    () => projects.filter((project) => project.status === "active" || project.status === "paused"),
    [projects],
  )

  const hasChanges = Boolean(workingState) && (
    draft.projectId !== (workingState?.current_project_id ?? "")
    || !sameList(splitList(draft.topics), workingState?.active_topics ?? [])
    || !sameList(splitList(draft.questions), workingState?.current_questions ?? [])
    || draft.pinned !== isMemoryPinned(workingState?.pinned)
    || draft.state !== (workingState?.state ?? "active")
  )

  const populated = isWorkingStatePopulated(workingState)

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workingState || !hasChanges || saving || resetting) return
    const trimmedReason = draft.reason.trim()
    if (!trimmedReason) {
      setStateError("请填写变更原因。")
      return
    }
    setSaving(true)
    setStateError("")
    setNotice("")
    try {
      const nextTopics = splitList(draft.topics).slice(0, 12)
      const nextQuestions = splitList(draft.questions).slice(0, 10)
      const res = await patchMemoryWorkingState({
        currentProjectId: draft.projectId || null,
        activeTopics: nextTopics,
        currentQuestions: nextQuestions,
        mode: "S1",
        pinned: draft.pinned,
        state: draft.state,
        reason: trimmedReason,
      })
      const nextState = res.workingState ?? (await getMemoryWorkingState())
      setWorkingState(nextState)
      syncDraftFromState(nextState)
      setNotice("L4 活跃工作态已更新并记录审计。")
    } catch (cause) {
      setStateError(describeMemoryApiError(cause, "工作状态保存失败，请检查服务连接或字段后重试。"))
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmReset() {
    if (!workingState || saving || resetting) return
    const trimmedReason = resetReason.trim()
    if (!trimmedReason) {
      setStateError("请填写清空重置原因。")
      return
    }
    setResetting(true)
    setStateError("")
    setNotice("")
    try {
      const res = await resetMemoryWorkingState({ reason: trimmedReason })
      const nextState = res.workingState ?? (await getMemoryWorkingState())
      setWorkingState(nextState)
      syncDraftFromState(nextState)
      setResetConfirmOpen(false)
      setResetReason("清空重置工作态")
      setNotice("已清空重置 L4 活跃工作态（保留审计记录）。")
    } catch (cause) {
      setStateError(describeMemoryApiError(cause, "清空重置工作态失败，请稍后重试。"))
    } finally {
      setResetting(false)
    }
  }

  const currentProject = projects.find((project) => project.id === workingState?.current_project_id)

  const content = (
    <>
      {!embedded ? (
        <div className="page-heading compact-page-heading">
          <div>
            <p className="eyebrow">工作区 / 专注</p>
            <h1>专注</h1>
          </div>
          <button className="quiet-button" type="button" onClick={() => void load()} disabled={loading || saving || resetting}>
            <RefreshCw size={14} />刷新
          </button>
        </div>
      ) : null}

      {stateError && !workingState ? (
        <section className="feature-panel working-state-error">
          <StateBlock title="当前工作状态暂不可用" message={stateError} tone="error" />
          <Link className="outline-button" href="/ai/settings">检查服务连接</Link>
        </section>
      ) : null}
      {loading && !workingState ? (
        <section className="feature-panel working-state-loading" aria-label="正在读取工作状态">
          <div /><div /><div />
        </section>
      ) : null}
      {!loading && workingState ? (
        <>
          <section className="feature-panel working-state-summary" data-working-state-panel="true">
            <div className="working-state-summary-icon"><Sparkles size={15} /></div>
            <div>
              <div className="working-state-badges">
                <span className="working-state-mode">L4 · {workingState.mode}</span>
                <span className={`ai-memory-badge ${workingState.state}`}>{memoryStateLabel(workingState.state)}</span>
                {isMemoryPinned(workingState.pinned) ? (
                  <span className="memory-v2-pin-badge">
                    <Pin size={10} aria-hidden="true" /> 置顶
                  </span>
                ) : null}
              </div>
              <h2>{currentProject?.name ?? (workingState.current_project_id ? "所选项目暂不可读取" : "未指定当前项目")}</h2>
              {workingState.state_reason ? <p>{workingState.state_reason}</p> : null}
            </div>
            <div className="working-state-updated">
              <span>最近更新</span>
              <time>{formatDateTime(workingState.updated_at)}</time>
              <div className="working-state-summary-btns">
                {embedded ? (
                  <button className="quiet-button" type="button" onClick={() => void load()} disabled={loading || saving || resetting}>
                    <RefreshCw size={12} />刷新
                  </button>
                ) : null}
                <button
                  type="button"
                  className="memory-v2-danger-btn"
                  data-working-state-reset-trigger="true"
                  disabled={saving || resetting || (!populated && !isMemoryPinned(workingState.pinned) && workingState.state === "active")}
                  onClick={() => setResetConfirmOpen((open) => !open)}
                >
                  <RotateCcw size={11} aria-hidden="true" />
                  <span>清空重置</span>
                </button>
              </div>
            </div>
          </section>

          {resetConfirmOpen ? (
            <div className="memory-v2-confirm-bar working-state-reset-confirm" role="region" aria-label="确认清空重置工作态">
              <div className="memory-v2-confirm-head">
                <strong>确认清空当前 L4 工作态？（解除项目/主题/问题关联，恢复 active 并取消置顶）</strong>
              </div>
              <div className="memory-v2-confirm-row">
                <input
                  value={resetReason}
                  maxLength={500}
                  aria-label="清空重置原因"
                  placeholder="清空原因（必填）"
                  disabled={resetting}
                  onChange={(event) => setResetReason(event.target.value)}
                />
                <button
                  type="button"
                  className="memory-v2-ghost-btn"
                  disabled={resetting}
                  onClick={() => setResetConfirmOpen(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="memory-v2-danger-btn"
                  data-working-state-reset-confirm="true"
                  disabled={resetting || !resetReason.trim()}
                  onClick={() => void handleConfirmReset()}
                >
                  {resetting ? "清空中…" : "确认清空"}
                </button>
              </div>
            </div>
          ) : null}

          {projectsError ? <p className="runtime-notice working-state-warning" role="status">{projectsError}</p> : null}
          <form className="feature-panel working-state-form" onSubmit={(event) => void handleSave(event)}>
            <div className="working-state-form-heading">
              <div><h2>L4 活跃工作态编辑</h2></div>
              <div className="working-state-controls-inline">
                <label className="memory-v2-checkbox">
                  <input
                    type="checkbox"
                    checked={draft.pinned}
                    disabled={saving || resetting}
                    onChange={(event) => setDraft((current) => ({ ...current, pinned: event.target.checked }))}
                  />
                  <span>置顶</span>
                </label>
                <label className="working-state-inline-select">
                  <span>状态</span>
                  <select
                    value={draft.state}
                    aria-label="工作态状态"
                    disabled={saving || resetting}
                    onChange={(event) => setDraft((current) => ({
                      ...current,
                      state: event.target.value as MemoryProjectionState,
                    }))}
                  >
                    <option value="active">活跃</option>
                    <option value="archived">已归档</option>
                    <option value="suppressed">已抑制</option>
                  </select>
                </label>
              </div>
            </div>

            <label className="working-state-field">
              <span>当前项目</span>
              <select
                value={draft.projectId}
                disabled={projectsError !== "" || saving || resetting}
                onChange={(event) => setDraft((current) => ({ ...current, projectId: event.target.value }))}
              >
                <option value="">不指定项目</option>
                {workingState.current_project_id && !projects.some((project) => project.id === workingState.current_project_id) ? (
                  <option value={workingState.current_project_id}>当前项目（不可用或已结束）</option>
                ) : null}
                {activeProjects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}{project.status === "paused" ? "（已暂停）" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="working-state-field">
              <span>当前主题（最多 12 项）</span>
              <textarea
                rows={2}
                maxLength={2000}
                value={draft.topics}
                disabled={saving || resetting}
                onChange={(event) => setDraft((current) => ({ ...current, topics: event.target.value }))}
                placeholder="多个主题用逗号或换行分隔"
              />
            </label>
            <label className="working-state-field">
              <span>当前问题（最多 10 项）</span>
              <textarea
                rows={3}
                maxLength={3000}
                value={draft.questions}
                disabled={saving || resetting}
                onChange={(event) => setDraft((current) => ({ ...current, questions: event.target.value }))}
                placeholder="每行一项"
              />
            </label>
            <label className="working-state-field">
              <span>变更原因（必填）</span>
              <input
                required
                maxLength={500}
                value={draft.reason}
                disabled={saving || resetting}
                onChange={(event) => setDraft((current) => ({ ...current, reason: event.target.value }))}
                placeholder="简要说明调整原因"
              />
            </label>
            {stateError ? <StateBlock message={stateError} tone="error" compact /> : null}
            {notice ? <p className="runtime-notice" role="status">{notice}</p> : null}
            <footer className="working-state-form-footer">
              <span />
              <button
                className="compact-button active"
                type="submit"
                disabled={saving || resetting || !hasChanges || !draft.reason.trim()}
              >
                <Save size={13} />
                {saving ? "保存中…" : hasChanges ? "保存工作态" : "无待保存更改"}
              </button>
            </footer>
          </form>
        </>
      ) : null}
    </>
  )

  if (embedded) {
    return <div className="memory-focus-embedded">{content}</div>
  }

  return <main className="utility-page workspace-data-page working-state-page">{content}</main>
}

function splitList(value: string): string[] {
  return value.split(/[，,\n]/).map((item) => item.trim()).filter(Boolean)
}

function sameList(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

function formatDateTime(value: string): string {
  if (!value) return "未记录"
  const normalized = value.includes("T") || value.endsWith("Z") ? value : `${value.replace(" ", "T")}Z`
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", { dateStyle: "medium", timeStyle: "short" })
}
