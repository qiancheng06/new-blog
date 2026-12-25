import assert from "node:assert/strict"
import { queryOne, run } from "../infra/db/pool.js"
import type { Call } from "./study-contract.js"

export async function verifyOutline(call: Call, web: Call, subjects: { id: string; activationState: string; totalNodes: number }[],
    base: string, device?: string) {
  assert.deepEqual(subjects.map(s => s.activationState), ["planned", "active", "planned", "planned"])
  assert(subjects.every(s => s.totalNodes === 3))
  const [{ id: math }, { id: subjectId }] = subjects
  const get = "/study/outline?subjectId=" + subjectId
  const subject = "/study/subjects/" + subjectId
  const put = subject + "/outline"
  const path = "/study/outline/nodes"
  const read = () => call(get)
  const overview = async () => (await call("/study/overview")).subjects[1]
  const replace = (nodes: unknown[], status = 200) =>
    call(put, "PUT", { mode: "replace", preserveProgress: true, nodes, activationState: "active" }, status)
  const merge = (nodes: unknown[], status = 200) => call(put, "PUT", { mode: "merge", nodes }, status)
  assert.deepEqual((await read()).nodes.map((n: any) => n.title), ["词汇双轨（墨墨联动）", "语法与长难句", "真题阅读与写作"])
  const other = (await call("/study/outline?subjectId=" + math)).nodes[0].id
  const dry = await call("/study/schedule/generate", "POST", { startDate: "2027-04-01", endDate: "2027-04-01" })
  assert(dry.blocks.length && dry.blocks.every((b: any) => b.subjectId === subjectId))
  await call(subject, "PATCH", { activationState: "completed" })
  assert.equal((await overview()).activationState, "completed")
  await call(subject, "PATCH", { activationState: "invalid" }, 400)
  const root = { id: "a", title: "单元甲" }
  const child = { id: "b", title: "同名", parentId: "a" }
  const before = await read()
  for (const nodes of [[root, child, { title: "第三层", parentId: "b" }], [{ ...root, parentId: "a" }],
    [{ ...root, parentId: "b" }, child], [{ ...child, parentId: other }], [{ ...root, source: "bot" }],
    [{ ...root, sourceAuthor: "fake" }], [{ ...root, lectureDone: 1 }], [{ ...root, notes: "n".repeat(501) }],
    [{ ...root, title: "n".repeat(121) }], [{ ...root, sortOrder: -1 }]]) await replace(nodes, 400)
  await replace([root, root], 409)
  await replace([{ ...root, id: other }], 409)
  assert.deepEqual(await read(), before)
  assert.equal((await replace([])).progress.weightedProgressPercent, 0)
  assert.equal((await overview()).activationState, "active")
  await call(path, "POST", { subjectId, ...root, source: "user" }, 400)
  await call(path, "POST", { subjectId, ...root }, 201)
  await call(path, "POST", { subjectId, ...root }, 409)
  await call(path, "POST", { subjectId, ...child }, 201)
  await call(path + "/a", "DELETE", undefined, 409)
  await call(path + "/b", "PATCH", { sourceAuthor: "fake" }, 400)
  await call(path + "/b", "PATCH", { practiceDone: true, needsReview: true, notes: "私有备注", sortOrder: 4 })
  assert.deepEqual((await read()).progress, { totalNodes: 2, lectureDoneCount: 0, practiceDoneCount: 1,
    reviewDoneCount: 0, needsReviewCount: 1, weightedProgressPercent: 17 })
  assert.equal((await overview()).weightedProgressPercent, 17)
  assert.equal((await read()).needsReview[0].id, "b")
  const block = { subjectId, date: "2027-06-01", startsAt: "2027-06-01T09:00:00+08:00",
    endsAt: "2027-06-01T10:00:00+08:00", outlineNodeId: "b", outlineStep: "lecture" }
  for (const bad of [{ subjectId: math }, { outlineNodeId: "missing" }, { outlineNodeId: null }, { outlineStep: null }]) {
    await call("/study/blocks", "POST", { ...block, ...bad }, 400)
  }
  const id = (await call("/study/blocks", "POST", block, 201)).block.id
  const detail = "/study/blocks/" + id
  await call(detail, "PATCH", { subjectId: math }, 400)
  await call(detail, "PATCH", { status: "completed", incrementUnits: 99 }, 400)
  assert.equal((await read()).progress.lectureDoneCount, 0)
  assert.equal((await call(detail)).block.status, "scheduled")
  const done = (await call(detail, "PATCH", { status: "completed" })).block
  assert.equal(done.status, "done")
  assert.equal((await call(detail, "PATCH", { status: "done" })).block.completedAt, done.completedAt)
  assert.equal((await overview()).completedUnits, 0)
  assert.equal((await read()).progress.lectureDoneCount, 1)
  assert.equal((await call("/study/overview?date=" + block.date)).todayBlocks[0].outlineNodeId, "b")
  assert.equal((await call("/study/blocks?startDate=" + block.date)).blocks[0].outlineStep, "lecture")
  await merge([{ id: "b", reviewDone: true }, { id: "c", title: "单元乙" }, { ...child, id: "d", parentId: "c" }])
  const changed = await replace([{ ...root, title: "改名" }, { ...child, id: "e", lectureDone: false },
    { id: "c", title: "单元乙" }, { ...child, id: "f", parentId: "c" }])
  assert.equal(changed.needsReview[0].id, "e")
  assert.equal(changed.progress.weightedProgressPercent, 25)
  assert.equal((await call(detail)).block.outlineNodeId, "e")
  await merge([{ ...child, id: "g" }])
  const saved = await read()
  await replace([root, { ...child, id: "h" }], 409)
  assert.deepEqual(await read(), saved)
  const auditCount = () => queryOne("SELECT count(*) n FROM events WHERE type='study_outline_updated'").n
  const count = auditCount()
  run("CREATE TEMP TRIGGER fail_import BEFORE DELETE ON study_outline_nodes BEGIN SELECT RAISE(ABORT,'test'); END")
  try {
    await replace([{ ...root, title: "回滚" }], 500)
  } finally {
    run("DROP TRIGGER fail_import")
  }
  assert.equal(auditCount(), count)
  assert.deepEqual(await read(), saved)
  assert.equal((await call(detail)).block.outlineNodeId, "e")
  await call(path + "/e", "DELETE")
  assert.equal((await call(detail)).block.outlineStep, null)
  assert.equal((await call(detail)).block.outlineNodeId, null)
  await call(detail, "DELETE")
  await replace(Array.from({ length: 200 }, (_, i) => ({ id: "x" + i, title: "项目" + i })))
  await merge([root], 400)
  assert.equal((await read()).progress.totalNodes, 200)
  await replace([{ ...root, practiceDone: true }])
  const renamed = await replace([{ ...root, title: "新标题", practiceDone: false }])
  assert.equal(renamed.nodes[0].practiceDone, true)
  const reset = await call(put, "PUT", { mode: "replace", preserveProgress: false, nodes: [root] })
  assert.equal(reset.progress.practiceDoneCount, 0)
  const fallback = await replace([{ title: root.title }])
  assert.equal(fallback.nodes[0].id, root.id)
  await web(put, "PUT", {}, 403, { Origin: "https://untrusted.example" })
  const preflight = await fetch(base + put, { method: "OPTIONS", headers: { Origin: "http://127.0.0.1:5173" } })
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get("access-control-allow-methods")!, /PUT/)
  const dedicated = "/bot" + put
  const auth = (token: string) => ({ Authorization: "Bearer " + token })
  const body = { mode: "merge", nodes: [root], preserveProgress: true }
  if (device) {
    process.env.STUDY_PLANNER_BOT_TOKEN = device
    try {
      await web(put, "PUT", body, 403, auth(device))
    } finally {
      delete process.env.STUDY_PLANNER_BOT_TOKEN
    }
    await web("/mobile/v1" + put, "PUT", body, 401, auth("invalid"))
    return
  }
  const planner = "s".repeat(40)
  const shared = "p".repeat(40)
  const named = "n".repeat(40)
  process.env.PROJECT_PROGRESS_BOT_TOKEN = shared
  process.env.STUDY_PLANNER_BOT_TOKEN = planner
  try {
    await web(dedicated, "PUT", body, 403)
    await web(put, "PUT", { ...body, nodes: [{ ...root, notes: planner }] }, 400, auth(planner))
    for (const route of [put, dedicated]) {
      await web(route, "PUT", body, 403, auth("invalid"))
      await web(route, "PUT", body, 403, { ...auth(planner), Origin: "http://127.0.0.1:5173" })
      await web(route, "PUT", { ...body, preserveProgress: false }, 400, auth(planner))
      await web(route, "PUT", { ...body, nodes: [{ ...root, sourceAuthor: "fake" }] }, 400, auth(planner))
      for (const [token, name] of [[shared, "Bot"], [planner, "考研规划师"]]) {
        assert.deepEqual(await web(route, "PUT", body, 200, auth(token)), { subjectId, updated: true })
        const node = (await read()).nodes[0]
        assert.equal(node.source, "bot")
        assert.equal(node.sourceAuthor, name)
      }
    }
    process.env.PROJECT_PROGRESS_BOTS = JSON.stringify([{ name: "模拟规划师", token: named }])
    await web(put, "PUT", body, 403, auth(shared))
    await web(put, "PUT", { ...body, mode: "replace", activationState: "planned" }, 200, auth(named))
    assert.equal((await read()).nodes[0].sourceAuthor, "模拟规划师")
    assert.equal((await overview()).activationState, "planned")
    await web(get, "GET", undefined, 403, auth(planner))
    await web("/projects/p/progress", "POST", {}, 403, auth(planner))
    await web("/mobile/v1" + put, "PUT", body, 401, auth(planner))
    assert(!queryOne("SELECT 1 FROM events WHERE payload LIKE ?", ["%" + planner + "%"]))
  } finally {
    delete process.env.PROJECT_PROGRESS_BOTS
    delete process.env.PROJECT_PROGRESS_BOT_TOKEN
    delete process.env.STUDY_PLANNER_BOT_TOKEN
  }
}
