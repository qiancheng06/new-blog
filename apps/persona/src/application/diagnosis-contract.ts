import { isDeepStrictEqual } from "node:util"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import { mock } from "node:test"
import { diagnose, type Word } from "../domain/study/diagnosis.js"
import { query, run } from "../infra/db/pool.js"
import { maimemoAccount } from "../infra/maimemo.js"

const asOf = "2026-12-24T15:59:59Z"
const row = (id: number, next = "2026-12-24T16:00:00Z") => ({
  voc_id: String(id), add_date: asOf, next_study_date: next, tags: ["STICKING"],
})
const word = (id: number, first_response: Word["first_response"] = "VAGUE"): Word => ({
  voc_id: String(id), voc_spelling: id ? "generation" : "generate", first_response, is_finished: false, is_new: true,
})
function metrics() {
  const test = (words: Word[], records = words.map((_, i) => row(i))) =>
    diagnose(asOf, { finished: 0, total: words.length, study_time: 90000 }, words, records, 0)
  const blank = word(0, "STUDY_RESPONSE_UNSPECIFIED")
  const empty = test([blank])
  assert.equal(empty.summary.knownRate + empty.summary.trueNewDensity, 0)
  assert.equal(empty.batches[0].kind, "mixed")
  const sample = test([blank, word(1, "FORGET")])
  assert.deepEqual(sample.summary, { finished: 0, total: 2, studyMinutes: 2, newCount: 2, reviewCount: 0,
    unstartedCount: 1, inProgressCount: 1, trueNewCount: 1, knownRate: 0, trueNewDensity: 1 })
  assert.deepEqual(sample.cognateClusters, [["generate", "generation"]])
  const batch = (known: number, wf: number) => Array.from({ length: 20 }, (_, i) =>
    word(i, i < wf ? "WELL_FAMILIAR" : i < known ? "FAMILIAR" : "VAGUE"))
  assert.equal(test(batch(13, 0)).batches[0].kind, "screening")
  assert.equal(test(batch(7, 1)).batches[0].kind, "mixed")
  assert.equal(test(batch(7, 0)).batches[0].kind, "high_density")
  const mixed = [...batch(13, 0), ...batch(7, 0)].map((w, i) => ({ ...w, voc_id: String(i) }))
  assert.equal(test(mixed, mixed.map((_, i) => ({ ...row(i), add_date: i < 20 ? "2026-12-20" : asOf })).reverse()).forecast.riskLevel, "watch")
  const days = [asOf, "2026-12-24T16:00:00Z", "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29",
    "2026-12-30", "2026-12-31", "2027-01-01", "2126-12-24"]
  const load = test([], days.map((date, i) => ({ ...row(i, date), last_response: "WELL_FAMILIAR" }))).forecast
  assert.deepEqual(load.next3Days.map(r => r.due), [1, 1, 1])
  assert.equal(load.next3dTotal, 3)
  assert.equal(load.next7dTotal, 7)
  for (const [n, level] of [[149, "safe"], [150, "watch"], [249, "watch"], [250, "avalanche_risk"]] as const) {
    for (const day of days.slice(1, 4)) assert.equal(test([], Array.from({ length: n }, (_, i) => row(i, day))).forecast.riskLevel, level)
  }
  assert.equal(test([], Array.from({ length: 250 }, (_, i) => row(i, days[7]))).forecast.riskLevel, "watch")
  const words = Array.from({ length: 250 }, (_, i) => word(i))
  assert.equal(test(words.slice(0, 100)).forecast.riskLevel, "safe")
  assert.equal(test(words.slice(0, 101)).forecast.riskLevel, "watch")
  const backlog = test(words.map(w => ({ ...w, is_new: false })), words.map((_, i) => row(i, asOf)))
  assert.equal(backlog.forecast.riskLevel, "avalanche_risk")
  assert.equal(backlog.recommendations[0].code, "pause")

  // Real loose-cap scenario: 2026-12-27 00:54+08:00 (study day 2026-12-26), progress=50/400 (65m), 77 items (13 new + 64 review)
  const realAsOf = "2026-12-26T16:54:00.000Z"
  const realWords: Word[] = [
    ...Array.from({ length: 13 }, (_, i) => ({
      voc_id: `rn-${i}`, voc_spelling: `newword${i}`, first_response: (i < 5 ? "VAGUE" : "STUDY_RESPONSE_UNSPECIFIED") as Word["first_response"],
      is_new: true, is_finished: false,
    })),
    ...Array.from({ length: 64 }, (_, i) => ({
      voc_id: `rr-${i}`, voc_spelling: `revword${i}`, first_response: (i < 20 ? "FORGET" : "FAMILIAR") as Word["first_response"],
      is_new: false, is_finished: i < 50,
    })),
  ]
  const realRecords = realWords.map(w => ({ voc_id: w.voc_id, add_date: "2026-12-26T01:00:00Z", next_study_date: "2026-12-28", tags: [] }))
  const realHealthy = diagnose(realAsOf, { finished: 50, total: 400, study_time: 3900000 }, realWords, realRecords, 0)
  assert.equal(realHealthy.partial, false, "loose app cap (total=400 vs 77 items) must not trigger partial")
  assert.equal(realHealthy.summary.finished, 50)
  assert.equal(realHealthy.summary.total, 400)
  assert.equal(realHealthy.summary.studyMinutes, 65)
  assert.equal(realHealthy.summary.newCount, 13)
  assert.equal(realHealthy.summary.reviewCount, 64)
  assert.equal(realHealthy.forecast.riskLevel, "safe")

  // Unstarted/unfinished new words without study records yet must NOT trigger partial or fabricate batches.
  const reviewOnlyRecords = realWords.filter(w => !w.is_new).map(w => ({ voc_id: w.voc_id, add_date: "2026-12-26T01:00:00Z", next_study_date: "2026-12-28", tags: [] }))
  const unstartedNoRecords = diagnose(realAsOf, { finished: 50, total: 400, study_time: 3900000 }, realWords, reviewOnlyRecords, 0)
  assert.equal(unstartedNoRecords.partial, false, "unstarted new words without records must not trigger partial")
  assert.equal(unstartedNoRecords.forecast.riskLevel, "safe")
  assert.equal(unstartedNoRecords.batches.length, 1)
  assert.equal(unstartedNoRecords.batches[0].total, 64, "must not fabricate batches for unstarted words missing records")
  assert.equal(unstartedNoRecords.batches[0].finished, 50)

  // Missing record for an already-finished word still marks partial.
  const finishedMissingRecord = diagnose(realAsOf, { finished: 50, total: 400, study_time: 3900000 }, realWords, reviewOnlyRecords.slice(1), 0)
  assert.equal(finishedMissingRecord.partial, true)
  assert.equal(finishedMissingRecord.forecast.riskLevel, "watch")

  // Real anomalies MUST still mark partial: finished>0 with empty items, or items cannot cover finished.
  const missingEmpty = diagnose(realAsOf, { finished: 50, total: 400, study_time: 3900000 }, [], [], 0)
  assert.equal(missingEmpty.partial, true)
  assert.equal(missingEmpty.forecast.riskLevel, "watch")
  const missingFinished = diagnose(
    realAsOf,
    { finished: 50, total: 400, study_time: 3900000 },
    realWords.map((w, i) => ({ ...w, is_finished: i < 30 })),
    realRecords,
    0,
  )
  assert.equal(missingFinished.partial, true)
  assert.equal(missingFinished.forecast.riskLevel, "watch")
}

type Call = (route: string, body?: unknown, code?: number, token?: string, method?: string, origin?: string) => Promise<any>
export async function verifyDiagnosis(call: Call, bearer: string) {
  metrics()
  const web = "/study/maimemo/diagnosis", mobile = "/mobile/v1" + web
  const refresh = web + "?refresh=1"
  const put = (apiKey: string) => call("/integrations/maimemo/config", { apiKey }, 200, undefined, "PUT")
  delete process.env.MAIMEMO_API_TOKEN
  assert.equal((await call(web)).status, "unconfigured")
  const key = randomUUID()
  process.env.MAIMEMO_API_TOKEN = randomUUID()
  await put(key)
  let expected = key, mode = "normal", calls = 0, invalid = 0
  let start!: () => void, release!: () => void
  const started = new Promise<void>(resolve => { start = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  let startBurst!: () => void, releaseBurst!: () => void
  const burstStarted = new Promise<void>(resolve => { startBurst = resolve })
  const burstGate = new Promise<void>(resolve => { releaseBurst = resolve })
  const server = createServer(async (req, res) => {
    calls++
    const progress = "/proxy/api/v1/memo/study/get_study_progress"
    const today = "/proxy/api/v1/memo/study/get_today_items"
    const records = "/proxy/api/v1/memo/study/query_study_records"
    let raw = ""
    for await (const chunk of req) raw += chunk
    if (req.method !== "POST" || req.headers.authorization !== "Bearer " + expected ||
        req.headers["content-type"] !== "application/json") {
      invalid++
      return res.writeHead(404).end()
    }
    const body = JSON.parse(raw)
    const send = (value: unknown) => res.end(JSON.stringify(value))
    if (mode === "rollover") mock.timers.tick(1)
    if (mode === "slow") { start(); await gate }
    if (mode === "burst" && req.url === progress) { startBurst(); await burstGate }
    if (mode === "timeout") return
    if (mode === "fail") return res.writeHead(500).end(key)
    if (mode === "real_loose_cap" || mode === "missing_finished" || mode === "real_unstarted_and_dups" || mode === "dup_below_finished") {
      if (req.url === progress && isDeepStrictEqual(body, {})) return send({ data: { progress: { finished: 50, total: 400, study_time: 3900000 } } })
      const filter = { voc_ids: [], spellings: [], limit: 1000 }
      if (mode === "dup_below_finished") {
        // 50 raw items where 10 are duplicates => only 40 unique finished words (< finished=50) => MUST mark partial!
        if (req.url === today && isDeepStrictEqual(body, filter)) {
          const items = [
            ...Array.from({ length: 40 }, (_, i) => ({
              voc_id: String(i + 1), voc_spelling: `dupword${i}`, order: i,
              is_new: false, is_finished: true, first_response: "FAMILIAR",
            })),
            ...Array.from({ length: 10 }, (_, i) => ({
              voc_id: String(i + 1), voc_spelling: `dupword${i}`, order: 40 + i,
              is_new: false, is_finished: true, first_response: "FAMILIAR",
            })),
          ]
          return send({ data: { today_items: items } })
        }
        if (req.url === records && isDeepStrictEqual(body, { ...filter, as_count: false })) {
          return send({
            data: {
              count: 40,
              records: Array.from({ length: 40 }, (_, i) => ({
                voc_id: String(i + 1), add_date: "2026-12-26T01:00:00Z", next_study_date: "2026-12-28", tags: [],
              })),
            },
          })
        }
      }
      const realIds = mode === "missing_finished" ? [] : Array.from({ length: 77 }, (_, i) => i)
      if (req.url === today && isDeepStrictEqual(body, filter)) {
        const baseItems = realIds.map(i => ({
          voc_id: String(i + 1),
          voc_spelling: i < 13 ? `newword${i}` : `revword${i}`,
          order: i,
          is_new: i < 13,
          is_finished: i >= 13 && i < 63,
          first_response: i < 5 ? "VAGUE" : i < 13 ? "STUDY_RESPONSE_UNSPECIFIED" : i < 33 ? "FORGET" : "FAMILIAR",
        }))
        const today_items = mode === "real_unstarted_and_dups"
          ? [...baseItems, baseItems[0], baseItems[13]]
          : baseItems
        return send({ data: { today_items } })
      }
      if (req.url === records && isDeepStrictEqual(body, { ...filter, as_count: false })) {
        if (mode === "real_unstarted_and_dups") {
          // Only the 64 review words have study records (13 unstarted/unfinished new words have no records yet), plus 2 duplicate records.
          const reviewRecs = realIds.slice(13).map(i => ({
            voc_id: String(i + 1),
            add_date: "2026-12-26T01:00:00Z",
            next_study_date: "2026-12-28",
            tags: [],
          }))
          const duped = [...reviewRecs, reviewRecs[0], reviewRecs[1]]
          return send({ data: { count: duped.length, records: duped } })
        }
        return send({
          data: {
            count: realIds.length,
            records: realIds.map(i => ({
              voc_id: String(i + 1),
              add_date: "2026-12-26T01:00:00Z",
              next_study_date: "2026-12-28",
              tags: [],
            })),
          },
        })
      }
    }
    if (mode === "at_limit_1000") {
      if (req.url === progress && isDeepStrictEqual(body, {})) return send({ data: { progress: { finished: 50, total: 1000, study_time: 3900000 } } })
      const filter = { voc_ids: [], spellings: [], limit: 1000 }
      const fullIds = Array.from({ length: 1000 }, (_, i) => i)
      if (req.url === today && isDeepStrictEqual(body, filter)) {
        return send({
          data: {
            today_items: fullIds.map(i => ({
              voc_id: String(i + 1),
              voc_spelling: `capword${i}`,
              order: i,
              is_new: true,
              is_finished: i < 50,
              first_response: i < 50 ? "FAMILIAR" : "STUDY_RESPONSE_UNSPECIFIED",
            })),
          },
        })
      }
      if (req.url === records && isDeepStrictEqual(body, { ...filter, as_count: false })) {
        return send({
          data: {
            count: 1000,
            records: fullIds.map(i => ({
              voc_id: String(i + 1),
              add_date: "2026-12-26T01:00:00Z",
              next_study_date: "2026-12-28",
              tags: [],
            })),
          },
        })
      }
    }
    const total = ["pages", "gap", "limited"].includes(mode) ? 1001 : 2
    if (req.url === progress && isDeepStrictEqual(body, {})) return send({ finished: 0, total, study_time: 90000 })
    const second = mode === "pages" && body.offset === 1000
    const filter = { voc_ids: [], spellings: [], limit: 1000, ...(second && { offset: 1000 }) }
    const ids = second ? [1000] : Array.from({ length: Math.min(1000, total) }, (_, i) => i)
    const next_offset = mode === "pages" && !second ? 1000 : undefined
    if (req.url === today && isDeepStrictEqual(body, filter)) {
      const today_items = ids.map(i => ({ ...word(i), order: i, first_response: i ? "VAGUE" : undefined }))
      return send({ data: { today_items, next_offset }, errors: mode === "business" ? [key] : [] })
    }
    if (req.url === records && isDeepStrictEqual(body, { ...filter, as_count: false })) {
      if (mode === "countOnly") return send({ count: 10 })
      return send({ success: mode !== "rejected", data: { next_offset, count: total, records: ids.map(i => ({
        ...row(mode === "gap" && i === 1 ? 0 : i), voc_spelling: word(i).voc_spelling,
        study_count: 1, next_study_date: i ? "2126-12-24" : undefined,
        tags: mode === "tags" ? undefined : [i ? "STICKING" : "STUDY_RECORD_TAG_UNSPECIFIED"],
      })) } })
    }
    if (req.url === records && isDeepStrictEqual(body, { ...filter, tags: ["STICKING"], as_count: true })) {
      return send({ data: { count: mode === "tags" ? 2 : 7 } })
    }
    invalid++
    res.writeHead(400).end()
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const addr = server.address()
  assert(addr && typeof addr !== "string")
  process.env.MAIMEMO_API_BASE_URL = "http://127.0.0.1:" + addr.port + "/proxy/"
  try {
    await call(mobile, undefined, 401)
    await call(mobile, undefined, 401, "bad")
    await call(web, undefined, 403, bearer)
    await call(web, undefined, 403, undefined, "GET", "https://invalid.example")
    assert.equal(calls, 0)
    const first = await call(web)
    assert.equal(first.status, "ok")
    assert.equal(first.summary.unstartedCount, 1)
    assert.equal(first.forecast.stickingCount, 1)
    assert.deepEqual(first.cognateClusters, [["generate", "generation"]])
    assert(!JSON.stringify(first).includes(key))
    assert.deepEqual(await call(mobile, undefined, 200, bearer), { ...first, cached: true })
    assert.equal(calls, 3)
    mode = "tags"
    assert.equal((await call(mobile + "?refresh=1", undefined, 200, bearer)).forecast.stickingCount, 2)
    assert.equal(calls, 7)
    mode = "fail"
    mock.timers.tick(90000)
    const stale = await call(web)
    assert(stale.stale && stale.cached && stale.status === "error" && !JSON.stringify(stale).includes(key))
    mode = "pages"
    assert.equal((await call(refresh)).summary.newCount, 1001)
    assert.equal(calls, 13)
    mode = "gap"
    const gap = await call(refresh)
    assert(gap.partial && gap.forecast.riskLevel === "watch")
    assert.equal(gap.batches[0].total, 999)
    mock.timers.tick(60000)
    mode = "limited"
    const limited = await call(refresh)
    assert(limited.partial && limited.summary.newCount === 1000)
    assert.equal(calls, 21)
    mode = "countOnly"
    const countOnly = await call(refresh)
    assert(countOnly.partial && countOnly.forecast.stickingCount === 7)
    for (mode of ["business", "rejected"]) {
      const failed = await call(refresh)
      assert(failed.status === "error" && !JSON.stringify(failed).includes(key))
    }
    mode = "slow"
    const old = call(refresh, undefined, 409)
    await Promise.race([started, old.then(() => assert.fail("missing pending request"))])
    expected = randomUUID()
    await put(expected)
    mode = "fail"
    const changed = await call(web)
    assert(!changed.stale && !changed.summary)
    release()
    await old
    assert.equal(invalid, 0)
    expected = key
    await put(key)
    mock.timers.tick(60000)
    mode = "burst"
    const before = calls
    const burst = Promise.all(Array.from({ length: 20 }, () => call(refresh)))
    await Promise.race([burstStarted, burst])
    await Promise.race([new Promise(resolve => setTimeout(resolve, 150)), burst])
    releaseBurst()
    await burst
    mode = "normal"
    assert.equal(calls, before + 3)
    const account = maimemoAccount(key)
    const fill = (n: number, age: number) => run(`WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<?)
      INSERT INTO maimemo_requests SELECT ?,? FROM seq`, [n, account, Date.now() - age])
    fill(16, 0)
    assert.equal((await call("/study/maimemo?refresh=1")).status, "ok")
    assert.equal((await call(refresh)).status, "rate_limited")
    mock.timers.tick(10000)
    fill(20, 10000)
    assert.equal((await call(refresh)).status, "rate_limited")
    mock.timers.tick(60000)
    const used = query("SELECT * FROM maimemo_requests WHERE account=?", [account])
    fill(2000 - used.length, 60000)
    assert.equal((await call(refresh)).status, "rate_limited")
    assert.equal(calls, before + 4)
    mock.timers.tick(18_000_000)
    assert.equal((await call(refresh)).status, "ok")
    mode = "timeout"
    const timedOut = await call(refresh)
    assert(timedOut.stale && timedOut.status === "error" && !JSON.stringify(timedOut).includes(key))
    mode = "normal"
    mock.timers.setTime(Date.parse("2027-01-01T02:59:59.999+08:00"))
    const night = await call(web)
    assert.equal(night.forecast.next3Days[0].date, "2027-01-01")
    assert.equal((await call(web)).cached, true)
    mode = "rollover"
    await call(refresh, undefined, 409)
    mode = "normal"
    const morning = await call(web)
    assert.equal(morning.cached, false)
    assert.equal(morning.forecast.next3Days[0].date, "2027-01-02")
    // Verify real loose-cap scenario (50/400, 65m, 77 items) is healthy (status=ok, partial=false)
    // and real anomalies (missing finished items, >=limit truncation) stay partial=true.
    mock.timers.setTime(Date.parse("2026-12-27T00:54:00+08:00"))
    mode = "real_loose_cap"
    const realOk = await call(refresh)
    assert.equal(realOk.status, "ok")
    assert.equal(realOk.partial, false)
    assert.equal(realOk.stale, false)
    assert.equal(realOk.errorMessage, null)
    assert.equal(realOk.summary.finished, 50)
    assert.equal(realOk.summary.total, 400)
    assert.equal(realOk.summary.studyMinutes, 65)
    assert.equal(realOk.summary.newCount, 13)
    assert.equal(realOk.summary.reviewCount, 64)
    assert.equal(realOk.forecast.riskLevel, "safe")
    // Unstarted new words lacking records + safe duplicate deduplication (still covering all 50 finished) => healthy ok/partial=false
    mode = "real_unstarted_and_dups"
    const unstartedDupsOk = await call(refresh)
    assert.equal(unstartedDupsOk.status, "ok")
    assert.equal(unstartedDupsOk.partial, false)
    assert.equal(unstartedDupsOk.stale, false)
    assert.equal(unstartedDupsOk.errorMessage, null)
    assert.equal(unstartedDupsOk.summary.finished, 50)
    assert.equal(unstartedDupsOk.summary.total, 400)
    assert.equal(unstartedDupsOk.summary.studyMinutes, 65)
    assert.equal(unstartedDupsOk.summary.newCount, 13)
    assert.equal(unstartedDupsOk.summary.reviewCount, 64)
    assert.equal(unstartedDupsOk.batches.length, 1)
    assert.equal(unstartedDupsOk.batches[0].total, 64)
    assert.equal(unstartedDupsOk.batches[0].finished, 50)
    assert.equal(unstartedDupsOk.forecast.riskLevel, "safe")
    // Duplicates that drop deduplicated finished count below progress.finished MUST still mark partial
    mock.timers.tick(11_000)
    mode = "dup_below_finished"
    const dupBelow = await call(refresh)
    assert.equal(dupBelow.status, "partial")
    assert.equal(dupBelow.partial, true)
    assert.equal(dupBelow.forecast.riskLevel, "watch")
    mock.timers.tick(11_000)
    mode = "missing_finished"
    const missing = await call(refresh)
    assert.equal(missing.status, "partial")
    assert.equal(missing.partial, true)
    assert.equal(missing.forecast.riskLevel, "watch")
    mock.timers.tick(11_000)
    mode = "at_limit_1000"
    const atLimit = await call(refresh)
    assert.equal(atLimit.status, "partial")
    assert.equal(atLimit.partial, true)
    assert.equal(atLimit.summary.newCount, 1000)
    mode = "normal"
    assert.equal(invalid, 0)
    run("UPDATE mobile_access_tokens SET expires_at='2001-01-01'")
    await call(mobile, undefined, 401, bearer)
    run("UPDATE mobile_access_tokens SET expires_at='2099-01-01'")
    run("UPDATE mobile_devices SET revoked_at=datetime('now')")
    await call(mobile, undefined, 401, bearer)
    assert(!JSON.stringify(query("SELECT * FROM maimemo_requests")).includes(key))
  } finally {
    release()
    releaseBurst()
    server.closeAllConnections()
    server.close()
  }
}
