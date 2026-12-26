import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && dirname(dir) === tmpdir() && basename(dir).startsWith("persona-contract-") && process.env.LLM_PROVIDER === "mock")
process.env.OBSIDIAN_VAULT_PATH = join(dir, "vault")
mkdirSync(process.env.OBSIDIAN_VAULT_PATH)
let token = process.env.ORCA_SYNC_TOKEN = randomUUID()
const { initializeDb, run, queryOne } = await import("../infra/db/pool.js")
const { startApiServer } = await import("../interface/api/server.js")
initializeDb()
run("INSERT INTO projects(id,name) VALUES ('legacy','Legacy')")
run("ALTER TABLE projects DROP COLUMN orca_binding_json")
initializeDb()
initializeDb()
assert.equal(queryOne("SELECT orca_binding_json FROM projects WHERE id='legacy'").orca_binding_json, null)
const server = startApiServer({ port: 0, hostname: "127.0.0.1" })
await once(server, "listening")
const addr = server.address()
assert(addr && typeof addr !== "string")
const root = "http://127.0.0.1:" + addr.port
const desktop = "http://tauri.localhost"
const m = "/mobile/v1"
const pending = "/orca/commands/pending"
const snapshotPath = "/orca/snapshot"
const group = { name: "person agent", botNames: ["成员", "主控"], controller: "主控" }
const config = { sourceHost: "fixture", groups: [group], bots: [...group.botNames, "单机"], autoProgress: true }
const fixture = join(dir, "mock.mjs")
writeFileSync(fixture, `
import cp from "node:child_process"
import { syncBuiltinESMExports } from "node:module"
import assert from "node:assert/strict"
const original = fetch
let lost = false
globalThis.fetch = async (url, init) => {
  assert.equal(init.redirect, "error")
  assert.equal(new URL(url).origin, process.env.ORCA_BRIDGE_ROOT)
  const res = await original(url, init)
  if (process.env.TAMPER && url.endsWith("pending?limit=10")) {
    const data = await res.json()
    data.commands[0].payload.body = "--file"
    return Response.json(data)
  }
  if (url.endsWith("/ack") && !lost) { lost = true; throw Error("lost ack") }
  return res
}
const ok = result => JSON.stringify({ok:true, result})
const item = { number: 7, title: "决定", owner: { botId: "成员", name: "成员" }, status: "needs_you",
  chat: { id: "bot-group-member-test", title: "person agent" }, updatedAt: 1700000000000,
  question: { text: "继续吗？", options: [{ label: "是" }, "否"] }, description: "private raw chat" }
cp.execFileSync = (exe, args, opt) => {
  assert.equal(exe, "orca")
  assert.equal(opt.shell, false)
  assert(!opt.env.ORCA_SYNC_TOKEN && !opt.env.CF_ACCESS_CLIENT_SECRET && opt.timeout > 0)
  assert.equal(args.at(-1), "--json")
  const n = args[args.indexOf("--bot")+1]
  if (args[0] === "orchestration") {
    console.log(JSON.stringify({args,input:opt.input}))
    return ok({})
  }
  if (args[1] === "list") return ok({ bots: JSON.parse(process.env.ORCA_BRIDGE_CONFIG).bots.map(name => ({
    id:name, name, agent:"mock", chats:{}, specialty:"private raw chat" })) })
  if (args[1] === "chats") return ok({chats:[item.chat]})
  if (args[1] === "work") return ok({items:[{state:"working"}]})
  if (args[2] === "show") return ok({item})
  if (args[2] === "list") return ok({botName:n,botId:n,items:n === "成员" ? [item,
    {...item,number:8,chat:{id:"private",title:"person agent"},title:"/home/private/a"},
    {...item,number:9,chat:{id:"bot-group-member-other",title:"别群"},title:"Bearer secret"}] : []})
  throw Error()
}
syncBuiltinESMExports()
`)
async function onceBridge(tamper = false) {
  const child = spawn(process.execPath, ["--import", pathToFileURL(fixture).href, "apps/persona/scripts/orca-bridge.mjs", "--once"], {
    env: { TAMPER: tamper ? "1" : "", PATH: dir, SystemRoot: process.env.SystemRoot, ORCA_TERMINAL_HANDLE: "fake",
      ORCA_SYNC_TOKEN: token, ORCA_BRIDGE_ROOT: root, ORCA_BRIDGE_CONFIG: JSON.stringify(config) }, windowsHide: true,
  })
  let out = "", err = ""
  child.stdout.on("data", chunk => out += chunk)
  child.stderr.on("data", chunk => err += chunk)
  assert.equal((await once(child, "close"))[0], 0, err)
  return out.trim() ? out.trim().split("\n").map(line => JSON.parse(line)) : []
}
async function call(path: string, method = "GET", body?: unknown, auth?: string, expected = 200, origin?: string, lease?: string) {
  const res = await fetch(root + "/api" + path, { method, body: JSON.stringify(body), headers: {
    "Content-Type": "application/json", "X-Platform": "windows", ...(auth && { Authorization: "Bearer " + auth }),
    ...(origin && { Origin: origin }), ...(lease && { "X-Orca-Lease": lease }),
  } })
  const text = await res.text()
  assert.equal(res.status, expected, method + " " + path + " got " + res.status + " " + text.slice(0, 140))
  if (path.startsWith(pending)) assert.equal(res.headers.get("cache-control"), "no-store")
  if (origin === desktop && res.ok) assert.equal(res.headers.get("access-control-allow-origin"), desktop)
  if (method === "OPTIONS" && res.ok) assert.match(res.headers.get("access-control-allow-headers")!, /Authorization/)
  assert(!text.includes(token))
  return text && JSON.parse(text)
}
async function pair(platform: string) {
  const { code } = await call("/mobile/pairing-code", "POST", {}, undefined, 201)
  return call(m + "/pair", "POST", { code, platform }, undefined, 201, desktop)
}
try {
  const win = (await pair("windows")).accessToken
  const { accessToken: android, deviceId } = await pair("android")
  const { project } = await call("/projects", "POST", { name: "测试项目" }, undefined, 201)
  const path = "/projects/" + project.id, overview = path + "/orca", commands = overview + "/commands"
  assert.equal(project.orcaBinding, null)
  const binding = { targetType: "group", targetName: group.name, autoWriteProgress: true }
  const bind = (orcaBinding: unknown, expected = 200) => call(path, "PATCH", { orcaBinding }, undefined, expected)
  const sync = { action: "request_sync", payload: {} }
  const dispatch = { action: "dispatch_task", payload: { subject: "交接", body: "中文 '引用' & (1)" } }
  const answer = { action: "answer_needs_you", payload: { itemNumber: 7, answerText: "继续" } }
  const claim = async () => (await call(pending, "GET", undefined, token)).commands
  const submit = (body: unknown, status = 201) => call(commands, "POST", body, undefined, status)
  const ack = (c: any, body: unknown, status = 200) => call("/orca/commands/" + c.id + "/ack", "POST", body, token, status, undefined, c.lease)
  const success = { status: "succeeded", autoProgress: { summary: "投递已确认", stage: "跟踪", progressPercent: 20 } }
  const total = () => queryOne("SELECT count(*) n FROM project_progress_entries").n
  for (const route of [path, overview, commands]) {
    await call(m + route, "GET", undefined, undefined, 401, desktop)
    await call(m + route, "GET", undefined, "bad", 401, "https://bad.invalid")
    await call(route, "GET", undefined, android, 403)
    await call(m + route, "OPTIONS", undefined, undefined, 204, desktop)
  }
  await call(m + "/status/other", "OPTIONS", undefined, undefined, 403, desktop)
  await call(m + pending, "GET", undefined, win, 404)
  for (const cred of [undefined, android, win, "bad"]) {
    await call(pending, "GET", undefined, cred, 401)
    await call("/orca/commands/abc/ack", "POST", {}, cred, 401)
  }
  await call(pending, "GET", undefined, token, 403, "http://127.0.0.1:5173")
  await call("/orca/commands/abc/ack", "POST", {}, token, 403, desktop)
  const settings = "/integrations/orca/config"
  await call(settings, "PUT", { enabled: false })
  await call(pending, "GET", undefined, token, 503)
  await call(settings, "PUT", { enabled: true, syncToken: randomUUID() })
  await call(pending, "GET", undefined, token, 401)
  await call(settings, "PUT", { syncToken: token = randomUUID() })
  assert.deepEqual(await onceBridge(), [])
  const { snapshot } = await call(snapshotPath)
  assert.equal(snapshot.summary.activeWorkers, 3)
  assert(!/private|Bearer/.test(JSON.stringify(snapshot)))
  assert.deepEqual((await call(overview)).matchedItems, [])
  for (const bad of [{ botNames: ["单机"] }, { targetName: "--bad" }, { targetType: "other" }, { botNames: ["成员","成员"] }]) {
    await bind({ ...binding, ...bad }, 400)
  }
  await call(m + path, "PATCH", { orcaBinding: binding }, win, 200, desktop)
  await call(m + "/projects", "POST", { name: "forbidden", orcaBinding: binding }, android, 403)
  await call(m + path, "PATCH", { orcaBinding: null, stage: "错误", platform: "windows" }, android, 403)
  assert.equal((await call(path)).project.stage, null)
  assert.deepEqual((await call(m + "/projects", "GET", undefined, android)).items.find((p: any) => p.id === project.id).orcaBinding, binding)
  const items = (await call(m + overview, "GET", undefined, android)).matchedItems
  assert.deepEqual(items.map((i: any) => i.number), [7])
  assert.deepEqual(items[0].askOptions, ["是","否"])
  for (const bad of [{ action:"other", payload:{} }, { ...sync, targetName:"单机" }, { ...sync, payload:{ extra:true } },
    ...["--flag","a\nb","a && cmd","a;exit","$(bad)","/etc/passwd","x".repeat(2001),token,android,"sk-secret1234"].map(body => ({ ...dispatch, payload:{ ...dispatch.payload, body } })),
    { ...dispatch, payload:{ ...dispatch.payload, botName:"单机" } }, { ...answer, payload:{itemNumber:0,answerText:"a"} }]) await submit(bad,400)
  await submit({ ...answer, payload:{...answer.payload,itemNumber:8} },409)
  await submit(dispatch)
  await call(m + commands, "POST", answer, android, 201)
  await call(m + commands, "POST", sync, win, 201, desktop)
  const sends = await onceBridge()
  assert.equal(sends.length, 2)
  assert.deepEqual(sends[0], { args:["orchestration","send","--to","bot:主控","--type","handoff","--chat","bot-group-member-test",
    "--subject","Today · 交接","--body-file","-","--json"], input: dispatch.payload.body })
  assert.deepEqual(sends[1].args.slice(2,8), ["--to","bot:成员","--type","handoff","--item","7"])
  assert.equal(total(), 2)
  const history = (await call(m + commands, "GET", undefined, win, 200, desktop)).items
  assert.deepEqual(history.map((c:any) => c.requestedBy), ["windows","android","web"])
  assert(history.every((c:any) => c.status === "succeeded" && !c.lease && !c.leaseHash))
  assert.deepEqual(await onceBridge(), [])
  await submit(answer,409)
  await submit(dispatch)
  const batches = await Promise.all([claim(), claim()])
  assert.equal(batches.flat().length, 1)
  const [leased] = batches.flat()
  await ack({ ...leased, lease:randomUUID() },success,409)
  await ack(leased,{...success,errorMessage:"Bearer secret"},400)
  await ack(leased,success)
  await ack(leased,success)
  await ack(leased,{status:"failed"},409)
  assert.equal(total(),3)
  const entry = (await call(path + "/progress")).items[0]
  assert.equal(entry.authorName,"Orca")
  assert.equal(entry.authorType,"bot")
  await call(path + "/progress/" + entry.id + "/revert","POST",{})
  assert.equal((await call(path)).project.stage,null)
  await submit(sync)
  await ack((await claim())[0],{...success,status:"failed"})
  await submit(sync)
  await call(path,"PATCH",{allowBotAutoProgress:false})
  await ack((await claim())[0],success)
  await call(path,"PATCH",{allowBotAutoProgress:true})
  await submit(dispatch)
  const [old] = await claim()
  await bind(null)
  await ack(old,success,409)
  await bind(binding)
  await submit(dispatch)
  const revoked = structuredClone(snapshot)
  revoked.groups[0].botNames = ["成员"]
  revoked.groups[0].controller = "成员"
  await call(snapshotPath,"POST",revoked,token)
  assert.deepEqual(await claim(),[])
  snapshot.items[0].askQuestion = "再次确认？"
  await call(snapshotPath,"POST",snapshot,token)
  await submit(answer)
  snapshot.items[0].askQuestion = "已经变更？"
  await call(snapshotPath,"POST",snapshot,token)
  assert.deepEqual(await claim(),[])
  await bind({ targetType:"bot",targetName:"单机" })
  assert.deepEqual((await call(overview)).matchedItems,[])
  await submit({ ...dispatch,payload:{...dispatch.payload,botName:"成员"} },400)
  await submit(dispatch)
  assert.equal((await onceBridge())[0].args[3],"bot:单机")
  assert.equal(total(),3)
  await submit(dispatch)
  assert.deepEqual(await onceBridge(true), [])
  assert.equal((await call(commands)).items[0].status, "failed")
  const { command } = await submit(sync)
  await ack(command,success,409)
  const [late] = await claim()
  run("UPDATE orca_commands SET expires_at='2000' WHERE id=?", [late.id])
  await ack(late,success,409)
  assert.deepEqual(await claim(),[])
  assert.equal((await call(commands + "?limit=1")).items[0].status,"expired")
  run("UPDATE mobile_access_tokens SET expires_at='2000' WHERE device_id=?", [deviceId])
  await call(m + commands,"POST",sync,android,401)
  await call(m + "/session/revoke","POST",{},win)
  await call(m + overview,"GET",undefined,win,401)
  console.log("Orca bridge contract ok")
} finally {
  server.close()
}
