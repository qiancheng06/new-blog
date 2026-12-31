import assert from "node:assert/strict"
import { test } from "node:test"
import { readCsv } from "./csv.ts"

const parse = text => readCsv(new TextEncoder().encode(text))

test("UTF-8 preamble, physical row numbers, quoted strings and unmodified identifiers", () => {
  const csv = '说明：以下为"合成"明细\r\n\r\n交易时间,商品,交易单号,备注,\r\n'
    + '12:34, "食堂,""一楼""\r\n窗口" \t,000012345678901234567890\t,=1+1,\r'
    + '14:56,"",001,普通备注,'
  for (const bom of ["", "\ufeff"]) {
    const { encoding, rows } = parse(bom + csv)
    assert.equal(encoding, "UTF-8")
    assert.deepEqual(rows.map(row => row.line), [1, 2, 3, 4, 6])
    assert.deepEqual(rows[3].cells, ["12:34", '食堂,"一楼"\r\n窗口', "000012345678901234567890\t", "=1+1", ""])
    assert.deepEqual(rows[4].cells, ["14:56", "", "001", "普通备注", ""])
  }
})

test("GBK title and four-byte GB18030 character in a synthetic export", () => {
  const bytes = Buffer.from(
    "bdbbd2d7cab1bce42cbdbbd2d7b6d4b7bd2cbdf0b6eea3a8d4aaa3a90d0a"
    + "323032372d30312d30312031323a33343a35362cbacfb3c9953282362c31332e3530",
    "hex",
  )
  assert.deepEqual(readCsv(bytes), {
    encoding: "GB18030",
    rows: [
      { line: 1, cells: ["交易时间", "交易对方", "金额（元）"] },
      { line: 2, cells: ["2027-01-01 12:34:56", "合成𠀀", "13.50"] },
    ],
  })
})

test("bad encoding and malformed quoted fields fail without exposing contents", () => {
  for (const bytes of [[], [0xff], [0xef, 0xbb, 0xbf, 0xd6, 0xd0], [65, 0, 66]]) {
    assert.throws(() => readCsv(Uint8Array.from(bytes)), /编码/)
  }
  for (const bad of ['"保密\n内容', '"保密"内容,0']) {
    assert.throws(() => parse('标题\n"一\n二",1\n交易,' + bad), error =>
      /第 4 行引号/.test(error.message) && !error.message.includes("保密"))
  }
  assert.deepEqual(parse("重试,成功\n").rows, [{ line: 1, cells: ["重试", "成功"] }])
})

test("bound decoded cells and CSV structure, including empty columns", () => {
  assert.equal(parse('"'.repeat(8194)).rows[0].cells[0].length, 4096)
  assert.throws(() => parse('"'.repeat(8196)), /4096/)
  assert.throws(() => parse("一".repeat(4097)), /4096/)
  assert.throws(() => parse(",".repeat(64)), /64 列/)
  assert.throws(() => parse("1\n".repeat(50_001)), /50,000 行/)
  assert.throws(() => parse((",".repeat(63) + "\n").repeat(12_501)), /800,000/)
})
