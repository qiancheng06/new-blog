import { strict as assert } from "node:assert"
import { test } from "node:test"
import { parseBill } from "./parse.ts"
import { planImport, summarize } from "./ledger.ts"

const wechat = "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注"
const ali = "交易时间,交易分类,交易对方,对方账号,商品说明,收/支,金额,收/付款方式,交易状态,交易订单号,商家订单号,备注,"
const longId = "0000000180991234567891234567"

function payment(id = longId, amount = "￥32.50", status = "支付成功", order = "ORD01", type = "商户消费") {
  return ["2026/1/1 02:59:59", type, "示例食堂", '"午餐,套餐"', "支出", amount, "零钱", status, id + "\t", order, "/"].join(",")
}

function refund(id, amount, order = "ORD01") {
  return ["2026-01-01 12:00:00", "商户消费-退款", "示例食堂", "退款", "收入", amount, "零钱", "退款成功", id, order, "/"].join(",")
}

async function parse(rows, alias = "主号", header = wechat) {
  return parseBill(new File(["\ufeff合成对账单\r\n\r\n", header, "\r\n", rows.join("\r\n")], "test.csv"), alias)
}
const merge = (saved, preview, edits = new Map()) => planImport(saved, preview.rows, edits)

test("personal CSV → preview → account-scoped upsert → net by Shanghai study day", async () => {
  const initial = await parse([
    payment(), payment(), payment("B", "0.29", "支付成功", "ORD02").replace("02:59:59", "03:00:00"),
    payment("T", "200", "交易成功", "/", "转账"), payment("X", "20", "交易关闭"),
    payment("U", "2", "处理中"), refund("R", "5.00"),
  ])
  assert.equal(initial.header, 3)
  assert.equal(initial.rows[0].id, longId)
  assert.equal(initial.rows[0].bill.cents, 3250)
  const key = initial.rows[0].bill.key
  const result = merge([], initial, new Map([[key, "学习"]]))
  assert.equal(result.added, 6)
  assert.equal(result.duplicates, 1)
  assert(!JSON.stringify(result.bills).includes("示例食堂"))
  assert(!JSON.stringify(result.bills).includes(longId))
  assert.equal(merge(result.bills, initial).duplicates, 7)
  const net = summarize(result.bills)
  assert.equal(net.total, 2779)
  assert.equal(net.reviews.size, 1)
  assert.deepEqual(net.categories, [["学习", 2750], ["餐饮", 29]])
  assert.deepEqual(net.days, [["2026-01-01", 29], ["2025-12-31", 2750]])
  assert.equal(summarize(result.bills, "2025-12-31").total, 2750)
  const changed = merge(result.bills, await parse([payment(longId, "32.5", "已退款(￥5.00)")]))
  assert.equal(changed.updated, 1)
  assert.equal(changed.bills[0].category, "学习")
  assert.equal(summarize(changed.bills).total, 2779)
  const more = merge(changed.bills, await parse([refund("R2", "2.10")]))
  assert.equal(summarize(more.bills).total, 2569)
  const full = merge(more.bills, await parse([payment(longId, "32.50", "已全额退款")]))
  assert.equal(summarize(full.bills).total, 29)
  assert.equal(merge(full.bills, await parse([payment()])).skipped, 1)

  const second = merge(full.bills, await parse([payment()], "副号"))
  const alipay = await parse([
    "2026-01-01 03:00:00,交通出行,示例公交,/,公共交通,支出,2.00,余额,交易成功," + longId + "\t,ORD01\t,/,",
  ], "主号", ali)
  assert.equal(alipay.platform, "支付宝")
  const both = merge(second.bills, alipay)
  assert.equal(summarize(both.bills).total, 3479)
})

test("ambiguous, orphan and excessive refunds remain reviewable across imports", async () => {
  const orphan = merge([], await parse([refund("R", "5.10")]))
  assert.equal(summarize(orphan.bills).reviews.size, 1)
  const matched = merge(orphan.bills, await parse([payment()]))
  assert.equal(summarize(matched.bills).total, 2740)
  const ambiguous = merge(matched.bills, await parse([payment("B")]))
  assert.equal(summarize(ambiguous.bills).total, 6500)
  assert.equal(summarize(ambiguous.bills).reviews.size, 1)
  const excessive = merge(matched.bills, await parse([refund("R2", "30")]))
  assert.equal(summarize(excessive.bills).reviews.size, 2)
  assert.equal(summarize(excessive.bills).total, 3250)
})

test("merchant order is not globally unique and an unspecified refund need not be full", async () => {
  const separate = await parse([
    payment("A", "100.00", "支付成功", "001"),
    refund("R", "50.00", "001").replace("示例食堂", "另一商家"),
  ])
  const unmatched = summarize(merge([], separate).bills)
  assert.equal(unmatched.total, 10000)
  assert.equal(unmatched.reviews.size, 1)
  const status = await parse([payment("A", "100.00", "已退款", "001")])
  const unknown = merge([], status)
  assert.equal(summarize(unknown.bills).gross, 0)
  assert.equal(summarize(unknown.bills).reviews.size, 1)
  const settled = merge(unknown.bills, await parse([refund("R", "50.00", "001")]))
  assert.equal(summarize(settled.bills).total, 5000)
  assert.equal(summarize(settled.bills).reviews.size, 1)
})

test("explicit refund reference, separate scopes, transfers and repeat confirmation", async () => {
  const initial = await parse([
    payment("A"), payment("B"), payment("C", "50", "交易成功", "/", "零钱充值"),
    payment("D", "60", "支付成功", "/", "信用卡还款"), payment("E", "70", "已支付", "/", "微信红包"),
    payment("F", "80", "支付成功", "/", "零钱提现"), payment("G", "90", "待付款"),
  ])
  const base = merge([], initial)
  assert.equal(summarize(base.bills).total, 6500)
  const original = await parse([refund("R", "10", "/") + ",A"], "主号", wechat + ",原交易单号")
  const other = await parse([refund("R", "10", "/") + ",A"], "副号", wechat + ",原交易单号")
  const scoped = merge(merge(base.bills, original).bills, other)
  assert.equal(summarize(scoped.bills).total, 5500)
  assert.equal(summarize(scoped.bills).reviews.size, 2)
  const paid = await parse([payment("G", "90", "支付成功", "/")])
  const resolved = merge(scoped.bills, paid)
  assert.equal(resolved.updated, 1)
  assert.equal(summarize(resolved.bills).total, 14500)
  const excluded = merge(resolved.bills, paid, new Map([[paid.rows[0].bill.key, "不计入"]]))
  assert.equal(summarize(excluded.bills).total, 5500)
  assert.equal(merge(excluded.bills, paid).duplicates, 1)
  assert.equal(summarize(resolved.bills).total, 14500)
})

test("no lossy IDs, malformed amounts, invalid dates or duplicate-key overwrites", async () => {
  const preview = await parse([
    payment(""), payment("1.25E+25"), payment("F", "0.009"), payment("G", "=10+2"),
    payment("H").replace("2026/1/1", "2026/2/29"), payment("I", "-1"), payment("J", "1,2"),
    payment("K", "1.01"), payment("K", "1.02"), payment("L", '"¥1,234.56"', "已退款￥34.56"),
  ])
  const result = merge([], preview)
  assert.equal(result.skipped, 9)
  assert.equal(result.added, 1)
  assert.equal(summarize(result.bills).total, 120000)
  const conflict = merge(result.bills, await parse([payment("L", "5")]))
  assert.equal(conflict.skipped, 1)
  assert.equal(summarize(conflict.bills).total, 120000)
  await assert.rejects(parse([], "主号", "交易时间,交易类型"), /表头/)
  await assert.rejects(parse([payment()], "主号", wechat + ",交易单号"), /重复列/)
  await assert.rejects(parseBill(new File(["123"], "test.zip"), "主号"), /解压/)
  await assert.rejects(parseBill({ name: "test.csv", size: 8388609 }, "主号"), /8 MiB/)
})
