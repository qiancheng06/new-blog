import { strict as assert } from "node:assert"
import { test } from "node:test"
import { duration, mondayOf, naturalDate } from "./reading"

test("Shanghai civil days cross at midnight, independent of the 03:00 study cutoff", () => {
  assert.equal(naturalDate(Date.parse("2026-12-31T15:59:59Z")), "2026-12-31")
  assert.equal(naturalDate(Date.parse("2026-12-31T16:00:00Z")), "2027-01-01")
  assert.equal(naturalDate(Date.parse("2027-01-01T02:59:59+08:00")), "2027-01-01")
  assert.equal(naturalDate(Date.parse("2027-01-01T03:00:00+08:00")), "2027-01-01")
  assert.equal(mondayOf("2027-01-01"), 1798387200)
  assert.equal(mondayOf("2027-01-03"), 1798387200)
  assert.equal(mondayOf("2027-01-04"), 1798387200 + 604800)
})

test("missing, explicit zero and sub-minute time remain distinct", () => {
  assert.equal(duration(null), "无数据")
  assert.equal(duration(0), "0 秒")
  assert.equal(duration(31), "31 秒")
  assert.equal(duration(60), "1 分钟")
  assert.equal(duration(3600), "1 小时")
  assert.equal(duration(3665), "1 小时 1 分钟 5 秒")
})
