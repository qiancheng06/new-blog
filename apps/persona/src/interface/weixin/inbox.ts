import { createHash, randomBytes } from "node:crypto"
import { z } from "zod"
import { captureTodoEvent, validateTodoCreation } from "../../application/todos.js"
import { insertEvent } from "../../domain/event/store.js"
import { createWebTodoEvent } from "../../domain/event/types.js"
import { minute, studyDay, timestamp } from "../../domain/study/time.js"
import { queryOne, run, withImmediateTransaction } from "../../infra/db/pool.js"
import { candidate } from "./candidate.js"

export const identity = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.@-]{0,127}$/)
export const delivery = z.strictObject({
  account: identity, sender: identity, chat: identity, message: identity,
  sentAt: z.int().positive(), kind: z.enum(["text", "voice", "image"]),
  text: z.string().max(2048),
})
type Delivery = z.infer<typeof delivery>
interface Draft {
  code: string
  kind: Delivery["kind"]
  title: string
  fire_at: number
  state: "pending" | "cancelled" | "confirmed"
  sent_at: number
}

const help = "请发一件事和明确的上海时间，例如「明天 14:30 交报告」。语音和图片只能生成候选，请用文字核对。"
const expired = "核对码无效或已过期，请重新发送事项。"
const labels = { text: "文字", voice: "语音转写", image: "截图识别" }
const digest = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex")

// Only short-lived adapter state. The immutable confirmed Event and Today own the result.
export function initializeInbox() {
  run(`CREATE TABLE IF NOT EXISTS weixin_drafts (
    code TEXT PRIMARY KEY, scope TEXT NOT NULL, fingerprint TEXT NOT NULL,
    title TEXT NOT NULL, kind TEXT NOT NULL, fire_at INTEGER NOT NULL,
    sent_at INTEGER NOT NULL, state TEXT NOT NULL, expires INTEGER NOT NULL
  )`)
  run(`CREATE TABLE IF NOT EXISTS weixin_receipts (
    id TEXT PRIMARY KEY, fingerprint TEXT, code TEXT, expires INTEGER NOT NULL
  )`)
}

export function purge(now: number) {
  run("DELETE FROM weixin_receipts WHERE expires <= ?", [now])
  run("DELETE FROM weixin_drafts WHERE expires <= ?", [now])
}

function preview(draft: Draft) {
  if (draft.state === "confirmed") return "已加入 Today，请在 Today 查看或修改，不重复添加。"
  if (draft.state === "cancelled") return "已取消，未添加待办。"
  const when = timestamp(draft.fire_at).slice(0, 16).replace("T", " ")
  const day = studyDay(draft.fire_at)
  const note = day === when.slice(0, 10) ? "" : "（学习日 " + day + "）"
  return [
    labels[draft.kind] + "待核对 · " + draft.title,
    "上海时间 " + when + note,
    "15 分钟内且到点前回复「确认 " + draft.code + "」或「取消 " + draft.code + "」。",
  ].join("\n")
}

function resolve(draft: Draft, action: string, now: number) {
  if (draft.state !== "pending") return preview(draft)
  if (action === "取消") {
    run("UPDATE weixin_drafts SET state='cancelled', title='' WHERE code=?", [draft.code])
    return "已取消，未添加待办。"
  }

  const local = timestamp(draft.fire_at)
  const date = local.slice(0, 10)
  const time = local.slice(11, 16)
  const { title } = validateTodoCreation({ title: draft.title, dueDate: date })
  const event = createWebTodoEvent({ text: title, due_date: date })
  event.timestamp = new Date(now).toISOString()
  Object.assign(event.metadata, {
    origin: "weixin", life_kind: "message", input_kind: draft.kind, reminder_time: time, study_date: studyDay(draft.fire_at),
  })
  if (!captureTodoEvent(insertEvent(event))) throw new Error("todo projection missing")
  run("UPDATE weixin_drafts SET state='confirmed', title='', expires=? WHERE code=?",
    [draft.fire_at + 5 * minute, draft.code])
  return "已加入 Today · " + title + "\n上海时间 " + date + " " + time + "，提醒遵循 Today 开关和免打扰。"
}

// Reject a copied signed envelope. A fresh, authenticated transport retry of the
// same iLink ID can recover its current result, never run the action again.
export function receive(input: Delivery, signature: string, now: number): string | null {
  return withImmediateTransaction(() => {
    purge(now)
    if (!run("INSERT OR IGNORE INTO weixin_receipts(id, expires) VALUES (?, ?)",
      ["sig:" + signature, now + 2 * minute]).changes) return null

    const scope = digest("persona", input.account, input.sender, input.chat)
    const key = digest(scope, input.message)
    const fingerprint = digest(input)
    const receipt = queryOne<{ fingerprint: string; code: string | null }>(
      "SELECT fingerprint, code FROM weixin_receipts WHERE id=?", [key])
    const find = (code: string) => queryOne<Draft>(
      "SELECT * FROM weixin_drafts WHERE code=? AND scope=?", [code, scope])

    if (receipt) {
      if (receipt.fingerprint !== fingerprint) return null
      if (!receipt.code) return help
      const draft = find(receipt.code)
      return draft ? preview(draft) : expired
    }
    const remember = (code: string | null) => run(
      "INSERT INTO weixin_receipts VALUES (?,?,?,?)", [key, fingerprint, code, now + 20 * minute])

    const command = input.kind === "text" && /^(确认|取消)\s+([a-f0-9]{8})$/i.exec(input.text.trim())
    if (command) {
      const draft = find(command[2].toLowerCase())
      if (!draft || input.sentAt < draft.sent_at || draft.fire_at <= now) {
        remember(null)
        return expired
      }
      remember(draft.code)
      return resolve(draft, command[1], now)
    }

    const parsed = candidate(input.text, input.sentAt, now)
    if (!parsed) {
      remember(null)
      return help
    }
    const { title, fireAt } = parsed
    const item = digest(scope, title, fireAt)
    let draft = queryOne<Draft>(
      "SELECT * FROM weixin_drafts WHERE fingerprint=? AND state!='cancelled'", [item])
    if (!draft) {
      const code = randomBytes(4).toString("hex")
      run(`INSERT INTO weixin_drafts VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
        [code, scope, item, title, input.kind, fireAt, input.sentAt, Math.min(now + 15 * minute, fireAt)])
      draft = find(code)!
    }
    remember(draft.code)
    return preview(draft)
  })
}
