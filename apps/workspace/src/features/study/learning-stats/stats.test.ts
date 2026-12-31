import assert from "node:assert/strict"
import { test } from "node:test"
import { IncompleteHistory, isStudyDate, learningStats, loadHistory } from "./stats"

const end = "2029-01-01"
const subjects = [{ id: "math" }, { id: "english" }]
const block = {
  id: "early", subjectId: "math", status: "done", date: "2028-12-31", dayOffset: 1,
  startsAt: "2029-01-01T02:30:00+08:00", endsAt: "2029-01-01T03:30:00+08:00",
  completedAt: "2029-01-01T08:45:00+08:00", durationMinutes: 60,
}
const later = {
  ...block, id: "later", date: end, dayOffset: 0, subjectId: "english",
  startsAt: "2029-01-01T03:00:00+08:00", endsAt: "2029-01-01T03:30:00+08:00", durationMinutes: 30,
}
const planned = {
  ...later, id: "planned", status: "scheduled", durationMinutes: 90,
  startsAt: "2029-01-01T09:00:00+08:00", endsAt: "2029-01-01T10:30:00+08:00", completedAt: null,
}

function previous(id: string, date: string) {
  return { ...block, id, date, dayOffset: 0, startsAt: date + "T08:00:00+08:00", endsAt: date + "T09:00:00+08:00" }
}

test("count one overnight block once on its API study date, and a 03:00 start on the next day", async t => {
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(new URL(url).search, "?startDate=2028-12-03&endDate=2029-01-01")
    return Response.json({ blocks: [block, { ...block }, later] })
  })
  const history = await loadHistory(end, subjects)
  const { days, total } = learningStats(history, end, 7, "")
  assert.deepEqual(days.map(day => day.doneMinutes), [0, 0, 0, 0, 0, 60, 30])
  assert.equal(total.doneBlocks, 2)
  assert.equal(total.doneMinutes, 90)
})

test("subject and period changes recompute block counts, minutes and daily totals", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ blocks: [
    block, later, planned, { ...planned, id: "skip", status: "skipped" },
    previous("previous", "2028-12-25"), previous("first", "2028-12-03"), previous("future", "2029-01-02"),
  ] }))
  const history = await loadHistory(end, subjects)
  const week = learningStats(history, end, 7, "")
  assert.deepEqual(week.total, {
    doneBlocks: 2, scheduledBlocks: 3, doneMinutes: 90, plannedMinutes: 180, completion: 67,
  })
  assert.deepEqual(week.bySubject.get("math"), learningStats(history, end, 7, "math").total)
  assert.equal(week.bySubject.get("math")?.completion, 100)
  assert.equal(learningStats(history, end, 7, "english").total.completion, 50)
  assert.equal(learningStats(history, end, 14, "math").total.doneMinutes, 120)
  assert.equal(learningStats(history, end, 30, "").total.doneMinutes, 210)
})

test("empty or skipped has no denominator, scheduled but unfinished is 0%", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({
    blocks: [{ ...block, status: "skipped", completedAt: null }, planned],
  }))
  const history = await loadHistory(end, subjects)
  assert.equal(learningStats([], end, 7, "").total.completion, null)
  assert.equal(learningStats(history, end, 7, "math").total.completion, null)
  const { total, days } = learningStats(history, end, 7, "english")
  assert.equal(total.completion, 0)
  assert.equal(total.doneMinutes, 0)
  assert.equal(days[5].completion, null)
  assert.equal(days[6].completion, 0)
})

test("empty response list, missing fields, conflicting IDs and transport errors stay distinct", async t => {
  let payload: unknown = { blocks: [] }
  t.mock.method(globalThis, "fetch", async () => Response.json(payload))
  assert.deepEqual(await loadHistory(end, subjects), [])
  assert.equal(isStudyDate("2029-02-29"), false)
  for (payload of [
    null, {}, { blocks: [{ ...block, durationMinutes: null }] }, { blocks: [{ ...block, status: undefined }] },
    { blocks: [{ ...block, date: undefined }] }, { blocks: [block, { ...block, date: end }] },
    { blocks: [{ ...block, subjectId: "unknown" }] },
  ]) {
    await assert.rejects(loadHistory(end, subjects), IncompleteHistory)
  }
  t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 503 }))
  await assert.rejects(loadHistory(end, subjects), { status: 503 })
})
