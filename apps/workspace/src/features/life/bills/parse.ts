import { readCsv } from "./csv"
import { readXlsx } from "./xlsx"

export const categories = ["餐饮", "交通", "购物", "居家", "学习", "娱乐", "医疗", "其他", "不计入"] as const
export type Category = typeof categories[number]
type Platform = "微信" | "支付宝"
type Kind = "消费" | "收入" | "转账" | "退款" | "已关闭" | "待复核"

// Only these normalized fields can reach the local ledger.
export interface Bill {
  platform: Platform
  account: string
  key: string
  merchantOrder: string
  original: string
  tail: string
  time: string
  cents: number
  kind: Kind
  refunded: number | null // null means refund reported without a cumulative amount
  category: Category
  reason: string
}

export interface PreviewRow {
  line: number
  id: string
  status: string
  label: string
  issue: string
  bill?: Bill
}

export interface Preview {
  platform: Platform
  account: string
  header: number
  encoding: string
  rows: PreviewRow[]
}

function cents(value: string): number | null {
  const parts = /^(?:[¥￥]\s*)?(\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/.exec(value)
  if (!parts) return null
  return Number(parts[1].replaceAll(",", "")) * 100 + Number((parts[2] || "").padEnd(2, "0"))
}

function timestamp(value: string) {
  const m = /^(20\d\d)[/-](\d\d?)[/-](\d\d?)\s+(\d\d?):(\d\d)(?::(\d\d))?$/.exec(value)
  if (!m) return ""
  const [, y, mo, d, h, min, sec = "00"] = m
  const iso = new Date(Date.UTC(+y, +mo - 1, +d, +h, +min, +sec)).toISOString()
  const formatted = [y, mo.padStart(2, "0"), d.padStart(2, "0")].join("-") + "T" + h.padStart(2, "0") + ":" + min + ":" + sec
  return iso.startsWith(formatted) ? formatted.replace("T", " ") : ""
}

function category(text: string): Category {
  if (/餐饮|食堂|外卖|咖啡|奶茶|面馆|早餐|美食|饭店/.test(text)) return "餐饮"
  if (/出行|交通|地铁|公交|打车|出租车|铁路|骑行/.test(text)) return "交通"
  if (/教育|学习|培训|书店|教材|考试/.test(text)) return "学习"
  if (/健康|医疗|医院|药房|药店/.test(text)) return "医疗"
  if (/水费|电费|燃气|缴费|住房|居家|通讯|话费|物业/.test(text)) return "居家"
  if (/娱乐|休闲|电影|游戏|音乐/.test(text)) return "娱乐"
  if (/购物|百货|商超|超市|服饰|数码|便利店/.test(text)) return "购物"
  return "其他"
}

function classify(type: string, product: string, direction: string, status: string, amount: number):
  Pick<Bill, "kind" | "refunded" | "reason"> {
  function result(kind: Kind, refunded: number | null = 0, reason = "") {
    return { kind, refunded, reason }
  }
  if (/^(交易关闭|已关闭|已取消|支付失败|交易失败|已撤销|退款失败)$/.test(status)) return result("已关闭")
  if (/转账|转帐|红包|提现|还款|理财|余额宝|零钱通|亲属卡赠送|资金往来|转入|转出|储蓄|^(零钱|余额)?充值$/.test(type)
    || /^(转账|转帐|微信红包|提现|零钱充值|余额充值|信用卡还款|花呗还款|余额宝转[入出])/.test(product)) {
    return result("转账")
  }
  const refund = /退款|退费|冲正/.test(type) || /^(退款|退费|冲正)/.test(product)
  if (direction !== "支出" || refund) {
    if ((refund || /退款|冲正/.test(status)) && /^(收入|不计收支|不计收入支出|中性|\/)$/.test(direction)
      && /^(退款成功|已退款|已全额退款|已到账|退还成功|交易成功|支付成功|已退还|冲正成功|已冲正)$/.test(status)) {
      return result("退款")
    }
    if (!refund && direction === "收入" && /^(已收款|交易成功|已到账|支付成功|收款成功)$/.test(status)) return result("收入")
    return result("待复核", 0, "收支方向或退款状态不明")
  }
  if (/^(已全额退款|全额退款|已冲正|冲正成功)$/.test(status)) return result("消费", amount)
  if (/^(已退款|退款成功|已部分退款|部分退款)$/.test(status)) return result("消费", null)
  const partial = /^(?:已|已部分|部分)?退款\s*(?:[（(]([^()（）]+)[）)]|([^()（）]+))$/.exec(status)
  if (partial) {
    const returned = cents((partial[1] ?? partial[2]).trim())
    if (returned && returned <= amount) return result("消费", returned)
    return result("待复核", 0, "无法确认退款金额")
  }
  if (!type || /^(未知|不明|待确认|\/|-)/.test(type) || !/^(交易成功|支付成功|已支付|支付完成|已完成|交易完成|扣款成功|已付款)$/.test(status)) {
    return result("待复核", 0, "交易类型或状态不明")
  }
  return result("消费")
}

function cleanId(value: string) {
  const id = value.replace(/^['\x60]/, "").trim()
  return /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(id) && !/^(?:0+|null|none|undefined|\d+(\.\d+)?e[+-]?\d+)$/i.test(id)
    && !/^\d+\.0+$/.test(id) ? id : ""
}

async function hash(platform: Platform, account: string, value: string) {
  if (!value) return ""
  const key = new TextEncoder().encode(JSON.stringify([platform, account, value]))
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", key))
  return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("")
}

export async function parseBill(file: File, alias: string): Promise<Preview> {
  const account = alias.normalize("NFKC").trim()
  if (!/^[\p{L}\p{N}_-]{1,24}$/u.test(account)) throw new Error("请填写本机账户别名，限 1–24 个字母、汉字、数字或横线。")
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error("请选择已解压的 CSV 或 XLSX 文件。")
  if (file.size > 8 * 1024 * 1024 || !file.size) throw new Error("文件为空或超过 8 MiB，请缩短导出时间范围。")
  const bytes = new Uint8Array(await file.arrayBuffer().catch(() => { throw new Error("读取失败，请重新选择文件。") }))
  const xlsx = /\.xlsx$/i.test(file.name)
  const { rows, encoding } = xlsx ? { rows: await readXlsx(bytes), encoding: "XLSX · UTF-8" } : readCsv(bytes)
  const title = (s: string) => s.replace(/\s/g, "").replaceAll("（", "(").replaceAll("）", ")")
  const index = rows.slice(0, 100).findIndex(({ cells }) => {
    const names = cells.map(title)
    return names.includes("交易时间") && names.includes("收/支") && names.includes("交易对方")
  })
  if (index < 0) throw new Error("前 100 行未找到个人对账表头，请选择微信或支付宝 App 导出文件。")
  const header = rows[index].line
  const names = rows[index].cells.map(title)
  if (names.includes("交易分类") && names.includes("交易类型")) throw new Error("表头平台不明确，请使用原始导出文件。")
  const platform = names.includes("交易分类") ? "支付宝" : "微信"
  const col = (options: string[], optional = false) => {
    const matches = names.flatMap((name, i) => options.includes(name) ? [i] : [])
    if (matches.length > 1 || (!optional && !matches.length)) {
      throw new Error("第 " + header + " 行缺少或重复列「" + options[0] + "」。")
    }
    return matches[0] ?? -1
  }
  const columns = {
    time: col(["交易时间"]), party: col(["交易对方"]), direction: col(["收/支"]),
    type: col(platform === "支付宝" ? ["交易分类"] : ["交易类型"]),
    product: col(["商品说明", "商品", "商品名称"]), amount: col(["金额", "金额(元)"]),
    status: col(["交易状态", "当前状态"]), id: col(["交易订单号", "交易单号", "交易号"]),
    merchant: col(["商家订单号", "商户单号", "商户订单号"], true),
    original: col(["原交易订单号", "原交易单号", "原交易号"], true),
  }
  async function parseRow({ line, cells }: { line: number; cells: string[] }): Promise<PreviewRow> {
    const get = (i: number) => cells[i]?.trim() || ""
    const id = cleanId(get(columns.id))
    const type = get(columns.type)
    const product = get(columns.product)
    const status = get(columns.status)
    const party = get(columns.party)
    const label = [type, party, product].filter(s => s && s !== "/").join(" · ").slice(0, 128)
    const row = { line, id, status: status.slice(0, 48), label, issue: "" }
    const time = timestamp(get(columns.time))
    const amount = cents(get(columns.amount))
    if (cells.slice(names.length).some(s => s.trim())) return { ...row, issue: "列数超出表头" }
    if (!id) return { ...row, issue: "交易号缺失或失真" }
    if (!time) return { ...row, issue: "交易时间无效" }
    if (!amount) return { ...row, issue: "金额无效，需正数且最多两位小数" }
    const classification = classify(type, product, get(columns.direction), status, amount)
    const original = cleanId(get(columns.original))
    // Merchant order IDs are local to a counterparty. Never join on one alone.
    const order = cleanId(get(columns.merchant))
    const scopedOrder = order && party && !/^(\/|-|未知)$/.test(party) ? JSON.stringify([party, order]) : ""
    const [key, merchantOrder, originalKey] = await Promise.all(
      [id, scopedOrder, original].map(value => hash(platform, account, value))
    )
    const bill: Bill = {
      key, platform, account, merchantOrder, original: originalKey, tail: id.slice(-4),
      time, cents: amount, ...classification, category: category(label),
    }
    return { ...row, bill }
  }
  const body = rows.slice(index + 1).filter(({ cells }) => cells.some(s => s.trim()))
  if (!body.length) throw new Error("表头下没有交易记录。")
  const parsed: PreviewRow[] = []
  for (let i = 0; i < body.length; i += 128) parsed.push(...await Promise.all(body.slice(i, i + 128).map(parseRow)))
  return { platform, account, header, encoding, rows: parsed }
}
