import assert from "node:assert/strict"
import test from "node:test"
import { matchesFilter, mistakeKey, readMistakes, writeMistake, type Mistake } from "./mistakes"

function memoryStore() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value) },
  }
}

const subject = { planId: "p", id: "s" }
const desktop = { isDesktop: true, session: { paired: true, deviceId: "a" } }
const key = mistakeKey(subject, desktop)!
const entry: Mistake = {
  id: "1", question: "练习册 P25 第 3 题", correction: "遗漏定义域", nodeId: null,
  reviewDate: "2028-02-29", masteredOn: null,
}

test("本机重读按配对、工作区计划和科目隔离，缺少标识时不使用共享键", () => {
  const store = memoryStore()
  assert.ok(key)
  writeMistake(store, key, null, entry)
  assert.deepEqual(readMistakes(store, key), [entry])
  for (const other of [
    mistakeKey(subject, { isDesktop: true, session: { paired: true, deviceId: "b" } }),
    mistakeKey(subject, { isDesktop: false, session: null }),
    mistakeKey({ ...subject, planId: "q" }, desktop),
    mistakeKey({ ...subject, id: "t" }, desktop),
  ]) {
    assert.ok(other)
    assert.deepEqual(readMistakes(store, other), [])
  }
  assert.equal(mistakeKey(null, desktop), null)
  assert.equal(mistakeKey({ ...subject, planId: " " }, desktop), null)
  assert.equal(mistakeKey({ ...subject, id: "" }, desktop), null)
  assert.equal(mistakeKey(subject, { isDesktop: true, session: null }), null)
  assert.equal(mistakeKey(subject, { isDesktop: true, session: { paired: false, deviceId: "a" } }), null)
})

test("改期、到期、完成和恢复均按学习日判断，恢复原日期和关联", () => {
  const store = memoryStore()
  writeMistake(store, key, null, entry)
  const edited = { ...entry, nodeId: "node", reviewDate: "2028-03-01" }
  writeMistake(store, key, entry, edited)
  const [pending] = readMistakes(store, key)
  assert.equal(matchesFilter(pending, "pending", "2028-02-29"), true)
  assert.equal(matchesFilter(pending, "due", "2028-02-29"), false)
  assert.equal(matchesFilter(pending, "due", "2028-03-01"), true)
  assert.equal(matchesFilter(pending, "due", "2028-03-02"), true)
  writeMistake(store, key, pending, { ...pending, masteredOn: "2028-03-02" })
  const [done] = readMistakes(store, key)
  assert.equal(matchesFilter(done, "mastered", "2028-03-02"), true)
  assert.equal(matchesFilter(done, "due", "2028-03-02"), false)
  assert.equal(matchesFilter(done, "pending", "2028-03-02"), false)
  writeMistake(store, key, done, { ...done, masteredOn: null })
  assert.deepEqual(readMistakes(store, key), [edited])
  writeMistake(store, key, edited, null)
  assert.deepEqual(readMistakes(store, key), [])
})

test("损坏记录、重复 ID、无效日期及写入失败均不覆盖原数据", () => {
  const store = memoryStore()
  for (const raw of ["{", "[{}]", JSON.stringify([entry, entry]), JSON.stringify([{ ...entry, reviewDate: "2027-02-29" }])]) {
    store.setItem(key, raw)
    assert.throws(() => writeMistake(store, key, null, entry))
    assert.equal(store.getItem(key), raw)
  }
  store.setItem(key, JSON.stringify([entry]))
  store.setItem = () => { throw new Error("quota") }
  assert.throws(() => writeMistake(store, key, entry, null), /quota/)
  assert.deepEqual(readMistakes(store, key), [entry])
})

test("其他窗口新增的错题保留，过期编辑不能覆盖或复活已变更的错题", () => {
  const store = memoryStore()
  const other = { ...entry, id: "2" }
  const changed = { ...entry, correction: "重新订正" }
  writeMistake(store, key, null, entry)
  writeMistake(store, key, null, other)
  writeMistake(store, key, entry, changed)
  assert.equal(writeMistake(store, key, entry, null), null)
  assert.deepEqual(readMistakes(store, key), [other, changed])
  writeMistake(store, key, changed, null)
  assert.equal(writeMistake(store, key, changed, entry), null)
  assert.deepEqual(readMistakes(store, key), [other])
})
