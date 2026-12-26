// Local foreground process. Only the installed Orca CLI inherits caller identity.
import { execFileSync } from "node:child_process"
import { setTimeout as delay } from "node:timers/promises"
import { isDeepStrictEqual } from "node:util"

function requireSafe(ok) {
  if (!ok) throw new Error("invalid bridge input")
}
const env = process.env
const childEnv = Object.fromEntries(Object.entries(env).filter(([key]) =>
  /^(PATH|PATHEXT|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|SystemRoot|TEMP|TMP|ORCA_USER_DATA_PATH|ORCA_TERMINAL_HANDLE|ORCA_AGENT_SESSION_ID|ORCA_AGENT_SESSION_SPAWN_TOKEN|ORCA_STRUCTURED_SESSION)$/i.test(key)))
function orca(args, input) {
  const raw = execFileSync("orca", [...args, "--json"], {
    input, env: childEnv, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"],
    shell: false, windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024,
  })
  const response = JSON.parse(raw)
  requireSafe(response.ok === true)
  return response.result
}

const secrets = [env.ORCA_SYNC_TOKEN, env.CF_ACCESS_CLIENT_SECRET, env.CF_ACCESS_CLIENT_ID, env.ORCA_AGENT_SESSION_SPAWN_TOKEN]
function safe(v, max) {
  if (typeof v !== "string" || !v.trim() || [...v].length > max || secrets.some(s => s && v.includes(s))) return false
  return !/[\p{C}\p{Zl}\p{Zp}/\\]|(?:^|\s)--|[a-z0-9_-]{43,}|bearer\s|sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|eyJ\w+\.|PRIVATE KEY|\d{6,}:[\w-]{20,}|(?:token|secret|password|key|authorization|密钥|密码|令牌)["']?\s*[:=]/iu.test(v.normalize("NFKC"))
}
function name(v) {
  return safe(v, 64) && v.trim() === v && /^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(v) && !v.includes("..")
}
function exactKeys(obj, keys) {
  return obj && typeof obj === "object" && !Array.isArray(obj) && Object.keys(obj).every(k => keys.includes(k))
}
function unique(list) { return new Set(list).size === list.length }
function localBots() {
  const { bots } = orca(["bot", "list"])
  return bots.filter(b => !b.server && !b.client && !b.on && !b.onClient && name(b.name) && b.id && b.chats)
}
function lookup(bots, n) {
  const matches = bots.filter(b => b.name === n)
  requireSafe(matches.length === 1)
  return matches[0]
}
function chat(bot, group) {
  const { chats } = orca(["bot", "chats", "--bot", bot])
  const matches = chats.filter(c => c.title === group && !c.closed && /^bot-group-member-[\w-]+$/.test(c.id))
  requireSafe(matches.length === 1)
  return matches[0].id
}

function message(value, max) {
  return safe(value, max) && !/\$\(|[;|]|&&|%2f|%5c|%0[ad]/i.test(value.normalize("NFKC"))
}
function itemSummary(i, bot, groups, resolveChat = chat) {
  if (i.owner?.botId !== bot.id || i.owner?.name !== bot.name || !Number.isSafeInteger(i.number) || i.number < 1 ||
      !["needs_you", "waiting", "in_progress", "planned"].includes(i.status)) return null
  const group = groups.find(g => g.name === i.chat?.title && g.botNames.includes(bot.name))
  const chatTitle = group && i.chat.id === resolveChat(bot.name, group.name) ? group.name : null
  const q = i.question
  const question = typeof q === "string" ? q : q?.text ?? q?.prompt ?? q?.question
  const options = q?.options?.map(o => typeof o === "string" ? o : o.label) ?? []
  return {
    number: i.number, botName: bot.name, title: safe(i.title, 160) ? i.title : "[redacted]", status: i.status,
    needsDecision: i.status === "needs_you" && (!q || (safe(question, 500) && options.length <= 12 && options.every(o => safe(o, 160)))),
    chatTitle, waitsOn: safe(i.wait?.text, 200) ? i.wait.text : null,
    askQuestion: safe(question, 500) ? question : null, askOptions: options.filter(o => safe(o, 160)).slice(0, 12),
    updatedAt: new Date(i.updatedAt).toISOString(),
  }
}

function snapshot(config) {
  const roster = localBots()
  const chatIds = new Map()
  const groups = config.groups.map(({ name, botNames, controller }) => {
    for (const n of botNames) {
      lookup(roster, n)
      chatIds.set(n + ":" + name, chat(n, name))
    }
    return { name, botNames, controller }
  })
  const items = []
  const bots = config.bots.map(n => {
    const bot = lookup(roster, n)
    const list = orca(["bot", "item", "list", "--bot", n, "--limit", "100"])
    requireSafe(list.botId === bot.id && list.botName === n)
    const open = list.items.map(i => itemSummary(i, bot, groups, (n, g) => chatIds.get(n + ":" + g))).filter(Boolean)
    items.push(...open)
    const work = orca(["bot", "work", "list", "--bot", n])
    const activeWorkers = work.items.filter(w => ["running","active","working","in_progress","starting","busy","pending","queued","in-progress"].includes(w.state)).length
    const agent = safe(bot.agent, 64) ? bot.agent : "unknown"
    return { name: n, agent, paused: !!bot.paused, openItems: open.length,
      needsYou: open.filter(i => i.status === "needs_you").length, activeWorkers, role: agent }
  })
  const count = status => items.filter(i => i.status === status).length
  items.sort((a,b) => Number(b.status === "needs_you") - Number(a.status === "needs_you") || b.updatedAt.localeCompare(a.updatedAt))
  const data = { schemaVersion: 1, generatedAt: new Date().toISOString(), sourceHost: config.sourceHost,
    summary: { botsTotal: bots.length, itemsOpen: items.length, needsYou: count("needs_you"),
      inProgress: count("in_progress"), waiting: count("waiting"), planned: count("planned"),
      activeWorkers: bots.reduce((sum,b) => sum + b.activeWorkers, 0) },
    groups, bots, items: items.slice(0, 100) }
  while (data.items.length && Buffer.byteLength(JSON.stringify(data)) > 64000) data.items.pop()
  return data
}

async function execute(c, config, http) {
  const p = c.payload
  requireSafe(name(c.targetName) && ["bot", "group"].includes(c.targetType))
  const group = c.targetType === "group" && config.groups.find(g => g.name === c.targetName)
  requireSafe(c.targetType === "group" ? group : config.bots.includes(c.targetName))
  if (c.action === "request_sync") {
    requireSafe(exactKeys(p, []))
    await http("/snapshot", snapshot(config))
    return "已重新同步 Orca 摘要"
  }
  requireSafe(c.context.sourceHost === config.sourceHost)
  const n = c.context.botName ?? (group && c.action === "dispatch_task" && !p.botName &&
    c.context.allowed?.includes(group.controller) && group.controller)
  requireSafe(name(n) && (group ? group.botNames.includes(n) : n === c.targetName))
  const bot = lookup(localBots(), n)
  requireSafe(!bot.paused)
  let subject, body, route
  if (c.action === "answer_needs_you") {
    requireSafe(exactKeys(p, ["itemNumber", "answerText"]) && Number.isSafeInteger(p.itemNumber) && p.itemNumber > 0 && message(p.answerText, 1000))
    const id = String(p.itemNumber)
    const current = itemSummary(orca(["bot", "item", "show", id]).item, bot, config.groups)
    requireSafe(current?.number === p.itemNumber && current.needsDecision && (!group || current.chatTitle === group.name) &&
      isDeepStrictEqual(c.context.item, current))
    route = ["--item", id]
    subject = "Today 事项决定 #" + id
    body = "Today 转达用户决定，请核对事项后处理：" + p.answerText
  } else {
    requireSafe(c.action === "dispatch_task" && exactKeys(p, ["botName", "subject", "body"]) &&
      message(p.subject, 120) && message(p.body, 2000) && (p.botName === undefined ? (group ? group.controller : c.targetName) : p.botName) === n)
    route = group ? ["--chat", chat(n, group.name)] : []
    subject = "Today · " + p.subject
    body = p.body
  }
  requireSafe((await http("/commands/pending?check=" + c.id, undefined, c.lease)).ok === true)
  orca(["orchestration", "send", "--to", "bot:" + n, "--type", "handoff", ...route,
    "--subject", subject, "--body-file", "-"], body)
  return c.action === "dispatch_task" ? "已投递任务，等待 Bot 处理" : "已转达决定，等待 Bot 处理"
}

async function main() {
  const [mode, seconds, ...extra] = process.argv.slice(2)
  requireSafe(!extra.length && ((mode === "--once" && seconds === undefined) ||
    (mode === "--poll" && /^[1-9]\d*$/.test(seconds) && +seconds <= 86400)))
  const root = new URL(env.ORCA_BRIDGE_ROOT)
  requireSafe(root.href === root.origin + "/" && (root.protocol === "https:" ||
    (root.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(root.hostname))))
  requireSafe(/^[!-~]{16,4096}$/.test(env.ORCA_SYNC_TOKEN ?? "") && (env.ORCA_TERMINAL_HANDLE || env.ORCA_AGENT_SESSION_ID))
  const config = JSON.parse(env.ORCA_BRIDGE_CONFIG)
  requireSafe(name(config.sourceHost) && Array.isArray(config.bots) && config.bots.length && config.bots.length <= 50 &&
    unique(config.bots) && config.bots.every(name) && Array.isArray(config.groups) && unique(config.groups.map(g => g.name)))
  for (const g of config.groups) requireSafe(name(g.name) && Array.isArray(g.botNames) && unique(g.botNames) &&
    g.botNames.every(n => config.bots.includes(n)) && g.botNames.includes(g.controller))
  async function http(path, body, lease) {
    const headers = { Authorization: "Bearer " + env.ORCA_SYNC_TOKEN, "Content-Type": "application/json" }
    if (lease) headers["X-Orca-Lease"] = lease
    if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
      headers["CF-Access-Client-Id"] = env.CF_ACCESS_CLIENT_ID
      headers["CF-Access-Client-Secret"] = env.CF_ACCESS_CLIENT_SECRET
    }
    const response = await fetch(root.origin + "/api/orca" + path, { headers, redirect: "error", cache: "no-store",
      method: body ? "POST" : "GET", body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
    requireSafe(response.ok)
    return response.json()
  }
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
  async function cycle() {
    await http("/snapshot", snapshot(config))
    const { commands } = await http("/commands/pending?limit=10")
    requireSafe(Array.isArray(commands) && commands.length <= 10 && unique(commands.map(c => c.id)))
    for (const c of commands) {
      requireSafe(typeof c.id === "string" && typeof c.lease === "string" && uuid.test(c.id) && uuid.test(c.lease) && c.status === "claimed")
      let ack
      try {
        const resultSummary = await execute(c, config, http)
        ack = { status: "succeeded", resultSummary }
        if (config.autoProgress === true && c.action !== "request_sync") ack.autoProgress = { summary: resultSummary, sourceRef: c.id }
      } catch {
        ack = { status: "failed", errorMessage: "本机校验或执行未确认，请核对 Orca 后再操作" }
      }
      // Never retry the CLI. Only retry the identical receipt, under the same lease.
      const deliver = () => http("/commands/" + c.id + "/ack", ack, c.lease)
      try { await deliver() } catch { await deliver() }
    }
  }
  do {
    try { await cycle() } catch {
      console.error("Orca bridge cycle unconfirmed. Check local permissions and command history.")
      if (mode === "--once") process.exitCode = 1
    }
    if (mode === "--poll") await delay(+seconds * 1000)
  } while (mode === "--poll")
}
main().catch(() => { console.error("Invalid Orca bridge configuration."); process.exitCode = 1 })
