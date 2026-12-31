import type { Bill, Category, PreviewRow } from "./parse"

export interface Ledger {
  version: string
  bills: Bill[]
  previous?: Bill[]
}

export function emptyLedger(): Ledger {
  return { version: "", bills: [] }
}

export function planImport(saved: Bill[], rows: PreviewRow[], edits: Map<string, Category>) {
  const next = new Map(saved.map(b => [b.key, b]))
  const seen = new Map<string, Bill>()
  const conflicts = new Set<string>()
  for (const { bill } of rows) {
    if (!bill) continue
    const first = seen.get(bill.key)
    if (first && JSON.stringify(first) !== JSON.stringify(bill)) conflicts.add(bill.key)
    seen.set(bill.key, bill)
  }

  let added = 0, updated = 0, skipped = 0, duplicates = 0
  const actions = rows.map(({ bill, issue }) => {
    if (!bill || conflicts.has(bill.key)) {
      skipped++
      return { label: issue || "同一交易号有冲突，跳过", problem: true }
    }
    if (!seen.delete(bill.key)) {
      duplicates++
      return { label: "重复" }
    }
    const old = next.get(bill.key)
    if (old && (old.cents !== bill.cents || old.time !== bill.time ||
      (old.merchantOrder && bill.merchantOrder && old.merchantOrder !== bill.merchantOrder) ||
      (old.original && bill.original && old.original !== bill.original) ||
      (old.kind !== "待复核" && old.kind !== bill.kind && bill.kind !== "已关闭" && bill.kind !== "待复核"))) {
      skipped++
      return { label: "同号金额、时间、订单或收支冲突，跳过", problem: true }
    }
    if (old && ((bill.refunded ?? 0) < (old.refunded ?? 0) || (old.refunded === null && bill.refunded === 0)
      || (bill.kind === "待复核" && old.kind !== "待复核")
      || (old.kind === "已关闭" && bill.kind !== "已关闭"))) {
      skipped++
      return { label: "状态倒退或不明，保留原记录", problem: true }
    }
    const entry: Bill = {
      ...bill,
      category: edits.get(bill.key) ?? old?.category ?? bill.category,
      merchantOrder: bill.merchantOrder || old?.merchantOrder || "",
      original: bill.original || old?.original || "",
    }
    if (old && JSON.stringify(old) === JSON.stringify(entry)) {
      duplicates++
      return { label: "重复" }
    }
    next.set(entry.key, entry)
    if (old) updated++
    else added++
    return { label: old ? "更新" : "新增" }
  })
  return { actions, added, updated, skipped, duplicates, bills: [...next.values()] }
}

// Export timestamps are Shanghai wall times. Anchor in UTC to avoid Windows time zone / DST.
function studyDay(time: string) {
  return new Date(Date.parse(time.replace(" ", "T") + "Z") - 3 * 3600000).toISOString().slice(0, 10)
}

export function summarize(bills: Bill[], day = "") {
  const purchases = new Map<string, Bill>()
  const orders = new Map<string, Bill | null>()
  const reviews = new Map<string, string>()
  for (const b of bills) {
    if (b.reason) reviews.set(b.key, b.reason)
    if (b.kind !== "消费") continue
    purchases.set(b.key, b)
    if (b.merchantOrder) orders.set(b.merchantOrder, orders.has(b.merchantOrder) ? null : b)
  }
  const refunds = new Map<string, Bill[]>()
  for (const b of bills) {
    if (b.kind !== "退款") continue
    const purchase = b.original ? purchases.get(b.original) : orders.get(b.merchantOrder)
    if (!purchase || b.time < purchase.time) {
      reviews.set(b.key, "退款缺少可唯一匹配的原单")
      continue
    }
    const group = refunds.get(purchase.key) ?? []
    group.push(b)
    refunds.set(purchase.key, group)
  }

  let gross = 0, returned = 0, count = 0
  const days = new Map<string, number>()
  const categories = new Map<Category, number>()
  for (const b of purchases.values()) {
    const linked = refunds.get(b.key) ?? []
    const sum = linked.reduce((n, row) => n + row.cents, 0)
    if (sum > b.cents) {
      for (const row of linked) reviews.set(row.key, "退款合计超出原额，暂不按明细冲减")
    }
    // Status carries a cumulative amount. A separate refund row can describe the same return.
    if (b.refunded === null) {
      if (!sum || sum > b.cents) {
        reviews.set(b.key, "原单未标退款金额，暂不计入")
        continue
      }
      reviews.set(b.key, "原单未标退款金额，仅按已关联退款冲减")
    }
    const refund = Math.max(b.refunded ?? 0, sum > b.cents ? 0 : sum)
    if (b.category === "不计入") continue
    const net = b.cents - refund
    const key = studyDay(b.time)
    days.set(key, (days.get(key) ?? 0) + net)
    if (day && day !== key) continue
    gross += b.cents
    returned += refund
    if (net) {
      count++
      categories.set(b.category, (categories.get(b.category) ?? 0) + net)
    }
  }
  return {
    gross, returned, total: gross - returned, count, reviews,
    days: [...days].sort(([a], [b]) => b.localeCompare(a)),
    categories: [...categories].sort((a, b) => b[1] - a[1]),
  }
}
