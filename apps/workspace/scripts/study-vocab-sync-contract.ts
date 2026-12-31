import assert from "node:assert/strict"
import { PersonaApiError } from "../src/shared/api/personaApi"
import { type VocabPlanResponse, resolveStudyVocabPercent } from "../src/features/study/studyApi"
import { createStudyVocabSync, formatStudySample, studyDay, type VocabState } from "../src/features/study/useStudyVocabSync"

export async function checkStudyVocabSync(example: VocabPlanResponse) {
  const realNow = Date.now
  let now = Date.parse("2026-12-31T18:59:59Z")
  Date.now = () => now
  try {
    const requests: Array<{ path: string; resolve: (data: unknown) => void; reject: (err: Error) => void }> = []
    let state!: VocabState
    const owner = createStudyVocabSync(false, next => { state = next }, <T>(path: string) =>
      new Promise<T>((resolve, reject) => requests.push({ path, resolve: data => resolve(data as T), reject })))
    const snapshot = () => {
      const plan = structuredClone(example)
      plan.todayPlan.asOf = new Date(now).toISOString()
      plan.todayPlan.currentStudyDate = studyDay()
      return plan
    }
    const before = snapshot()
    before.todayPlan.cached = false
    before.todayPlan.autoCompletion.studyMinutes = 16
    assert.equal(studyDay(), "2026-12-31")
    assert.equal(formatStudySample(before.todayPlan.asOf!), "2027-01-01 02:59")
    const first = owner.load()
    requests.shift()!.resolve(before)
    await first
    assert.equal(state.revision, 1, "the first live plan may have qualified after the overview read")
    assert.equal(state.lastSuccess, before.todayPlan.asOf)
    now += 1000
    assert.equal(studyDay(), "2027-01-01")
    owner.resume()
    owner.resume()
    assert.equal(requests.length, 1)
    assert.equal(state.day, "2027-01-01")
    assert.equal(state.plan, null)
    requests.shift()!.reject(new Error("offline"))
    await new Promise(resolve => setImmediate(resolve))
    assert.ok(state.error)
    assert.equal(state.lastSuccess, before.todayPlan.asOf)
    assert.equal(state.plan, null)

    for (const late of ["response", "error", "configuration_changed"]) {
      now += 120000
      const old = owner.load()
      const obsolete = requests.shift()!
      const fresh = owner.load("manual")
      owner.resume()
      void owner.load("manual")
      assert.equal(requests.length, 1)
      assert.equal(requests[0].path, "/api/study/vocab-plan?refresh=1")
      const next = snapshot()
      requests.shift()!.resolve(next)
      await fresh
      if (late === "response") obsolete.resolve(before)
      else obsolete.reject(new PersonaApiError(late, late === "error" ? 503 : 409, { code: late }))
      await old
      assert.equal(state.error, null)
      assert.equal(state.lastSuccess, next.todayPlan.asOf)
      assert.equal(state.plan?.todayPlan.currentStudyDate, "2027-01-01")
      assert.equal(state.refreshing, false)
      assert.equal(requests.length, 0)
    }

    const incomplete = snapshot()
    delete incomplete.todayPlan.tracks[0].completedWords
    const last = state.lastSuccess
    for (const bad of [before, incomplete, {}, { ...example, todayPlan: { ...snapshot().todayPlan, partial: true } }]) {
      const failed = owner.load("manual")
      requests.shift()!.resolve(bad)
      await failed
      assert.ok(state.error)
      assert.equal(state.lastSuccess, last)
      assert.equal(state.plan, null)
      assert.equal(requests.length, 0)
    }
    const retry = owner.load("manual")
    const zero = snapshot()
    Object.assign(zero.todayPlan.autoCompletion, { percent: 0, totalPlannedWords: 0, finishedWords: 0, studyMinutes: 0, maimemoTotalWords: 400 })
    requests.shift()!.resolve(zero)
    await retry
    assert.equal(state.error, null)
    assert.equal(state.plan?.todayPlan.autoCompletion.totalPlannedWords, 0)
    assert.equal(resolveStudyVocabPercent(state.plan, state.legacy), null)

    const legacy = owner.load()
    requests.shift()!.reject(new PersonaApiError("not found", 404))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(requests[0].path, "/api/study/maimemo")
    requests.shift()!.resolve({ configured: true, status: "ok", fetchedAt: new Date(now).toISOString(), progress: { finished: 0, total: 61 } })
    await legacy
    assert.equal(resolveStudyVocabPercent(state.plan, state.legacy), 0)
    owner.stop()

    // Both endpoints return 200, but only matching complete samples may share the detail panel.
    const current = snapshot()
    const { asOf, autoCompletion: auto } = current.todayPlan
    const diagnosis = {
      configured: true, status: "ok", asOf, batches: [],
      summary: {
        finished: auto.finishedWords, total: auto.totalPlannedWords, studyMinutes: auto.studyMinutes,
        trueNewCount: auto.trueNewCount, newCount: 5, reviewCount: 2,
        unstartedCount: 2, inProgressCount: 2, knownRate: 0.4, trueNewDensity: 0.4,
      },
    }
    const study = createStudyVocabSync(true, next => { state = next }, async <T>(path: string) =>
      (path.includes("/diagnosis") ? diagnosis : current) as T)
    await study.load()
    assert.equal(state.diagnosis?.asOf, asOf)
    diagnosis.asOf = before.todayPlan.asOf
    await study.load("manual")
    assert.equal(state.diagnosis, null)
    assert.equal(state.lastDiagnosis, asOf)
    diagnosis.asOf = asOf
    diagnosis.summary.finished++
    await study.load("manual")
    assert.equal(state.diagnosis, null)
    diagnosis.summary.finished--
    await study.load("manual")
    assert.equal(state.diagnosis?.asOf, asOf)
    study.stop()
  } finally {
    Date.now = realNow
  }
}
