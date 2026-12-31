import assert from "node:assert/strict"
import Database from "better-sqlite3"
import { once } from "node:events"
import { existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, symlinkSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import { request as clientRequest } from "node:http"
import type { RequestOptions } from "node:https"
import { Duplex } from "node:stream"
import { mock } from "node:test"
import { publicNetwork } from "../../application/knowledge/extract/public-http.js"
import type { KnowledgeTools } from "../../application/knowledge/index.js"
import type { Card, Category } from "../../application/knowledge/store.js"

const dir = process.env.PERSONA_DATA_DIR
assert(dir && !existsSync(join(dir, "persona-os.db")) && process.env.LLM_PROVIDER === "mock" &&
  process.env.DOTENV_CONFIG_PATH === join(dir, ".env"), "Run through npm.cmd run contract:knowledge")
const { initializeDb, query, queryOne, run } = await import("../../infra/db/pool.js")
const { createApiServer } = await import("./server.js")
const { createMobilePairingCode, pairMobileDevice, revokeMobileDevice } = await import("../../application/mobile-sessions.js")
const { syncKnowledgeArchive } = await import("../../application/knowledge/archive.js")
initializeDb()
const win = pairMobileDevice({ ...createMobilePairingCode(), platform: "windows" })!
const phone = pairMobileDevice(createMobilePairingCode())!
const text = "合成材料说明木星拥有卫星。仅用于合同测试。"
let calls = 0
let revoked = false
let unblock!: () => void
let started!: () => void
const slow = new Promise<void>(resolve => { unblock = resolve })
const waiting = new Promise<void>(resolve => { started = resolve })
const tools: KnowledgeTools = {
  async extractPublicSource(url) {
    calls++
    if (url.endsWith("/slow")) { started(); await slow }
    if (url.endsWith("/revoke")) { revokeMobileDevice(phone.deviceId); revoked = true }
    if (url.endsWith("/empty")) return { content: "", reason: "secret=not-for-output" }
    if (url.endsWith("/large")) return { content: "x".repeat(100001) }
    if (url.endsWith("/private")) return { content: "Bearer synthetic-secret" }
    return { title: "模拟采集", content: text }
  },
  async summarize({ content }) {
    return { summary: content.length > 8 ? "合成摘要" : "", points: ["要点"], tags: ["天文"] }
  },
  async rank(q, docs) {
    return ["unknown", ...docs.filter(row => row.content.includes(q) || row.note.includes(q)).map(row => row.id)]
  },
  async ask(q, docs) {
    const row = docs.find(row => row.content.includes("木星"))
    if (!row) return { answer: "", sources: [] }
    return { answer: "木星拥有卫星", sources: [{ ...row, title: "fake", url: "fake", quote: q === "伪造" ? "不存在" : "木星拥有卫星" }] }
  },
}

const server = createApiServer({ knowledgeTools: tools })
server.listen(0, "127.0.0.1")
await once(server, "listening")
const address = server.address()
assert(address && typeof address === "object")
let base = "http://127.0.0.1:" + address.port + "/api/mobile/v1"
const root = "/knowledge"
const archive = join(dir, "knowledge-private")
const file = (id: string) => join(archive, id + ".md")

async function request(path: string, body?: unknown, status = 200, method = body ? "POST" : "GET",
  token = win.accessToken, origin = "") {
  const response = await fetch(base + path, {
    method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(origin ? { Origin: origin } : {}) }, body: body ? JSON.stringify(body) : undefined,
  })
  const raw = await response.text()
  assert.equal(response.status, status, method + " " + path + ": " + raw.slice(0, 120))
  if (method !== "OPTIONS") assert.equal(response.headers.get("cache-control"), "no-store")
  assert(!raw.includes("not-for-output"))
  if (response.headers.get("content-type")?.startsWith("text/markdown")) {
    assert.equal(response.headers.get("x-content-type-options"), "nosniff")
    return raw
  }
  return raw ? JSON.parse(raw) : null
}
const create = async (body: unknown, status = 201): Promise<Card> => (await request(root + "/items", body, status)).item
const one = (id: string) => root + "/items/" + id
const edit = async (id: string, body: unknown, status = 200): Promise<Card> => (await request(one(id), body, status, "PATCH")).item
const list = async (query = ""): Promise<Card[]> => (await request(root + "/items" + query)).items
const group = async (name: string, parentId: string | null = null): Promise<Category> =>
  (await request(root + "/categories", { name, parentId })).category
const ask = (question: string) => request(root + "/ask", { question })

try {
  const items = root + "/items"
  const groups = root + "/categories/"
  const url = "https://example.org/post"
  await request(items, undefined, 401, "GET", "")
  await request(items, undefined, 401, "GET", "invalid")
  await request(items, undefined, 403, "GET", win.accessToken, "https://untrusted.invalid")
  await request(items, undefined, 204, "OPTIONS", "", "http://tauri.localhost")
  await request(items, undefined, 200, "GET", win.accessToken, "http://tauri.localhost")
  for (const invalid of ["file:///tmp/a", "https://127.0.0.1", "http://localhost", "http://[::1]",
    "https://user@example.org", "https://x.internal", url + "?access_token=bad", url + "?%61pi_key=bad",
    url + "?X-Amz-Signature=bad", url + "/%2e%2e/", url + "%0A", url + ":\n", "https://b23.tv/a/../b",
    "https://www.bilibili.com/video/BV1aA2345678?p=0", "https://www.douyin.com/video/abc"]) {
    await create({ url: invalid, extract: true }, 400)
  }
  for (const body of [{}, { url, extract: "true" }, { url, title: "sk-abcdefghijk" }, { url, content: win.accessToken },
    { url, tags: ["secret=bad"] }, { url, content: "x".repeat(100001) }]) await create(body, 400)
  await create({ url, content: "x".repeat(524289) }, 413)
  assert.equal(calls, 0)
  const parent = await group("理科")
  const child = await group("行星", parent.id)
  const nested = await group("卫星", child.id)
  await request(groups + parent.id, { parentId: nested.id }, 400, "PATCH")
  const web = await create({ url: url + "?page=2&id=1&utm_source=feed#section", title: "示例",
    categoryId: child.id, workspaceId: "untrusted", status: "ready", path: "../escape.md" })
  assert.equal(web.status, "link")
  assert.equal(web.url, url + "?page=2&id=1")
  assert.equal((await create({ url: url + "?id=1&page=2", extract: true }, 200)).id, web.id)
  assert.equal(calls, 0)
  assert.deepEqual((await ask("木星")).sources, [])
  assert.equal((await list("?categoryId=" + parent.id))[0].id, web.id)
  const ready = await edit(web.id, { revision: 1, extract: true, note: "私人批注", tags: ["示例", "示例"] })
  assert.equal(ready.status, "ready")
  assert.equal(ready.title, "示例")
  assert.deepEqual(ready.tags, ["示例"])
  assert.equal((await list("?q=木星拥有&tag=示例"))[0].id, web.id)
  assert.equal((await list("?q=私人批注"))[0].id, web.id)
  assert.deepEqual(await list("?q=missing"), [])
  assert.deepEqual((await ask("木星")).sources, [{ id: web.id, title: web.title, url: web.url, quote: "木星拥有卫星" }])
  assert.deepEqual((await ask("伪造")).sources, [])
  assert.deepEqual((await request(one(web.id), undefined, 200, "GET", phone.accessToken)).item, ready)
  const md = await request(one(web.id) + "/markdown")
  assert.equal(readFileSync(file(web.id), "utf8"), md)
  for (const field of ["理科 / 行星", "私人批注", "合成摘要", "示例", web.url, ready.createdAt]) assert(md.includes(field))
  await request(groups + child.id, { name: "新名称", parentId: null }, 200, "PATCH")
  assert(readFileSync(file(web.id), "utf8").includes("新名称"))
  await request(groups + child.id, undefined, 204, "DELETE")
  const current = (await list("?categoryId=null"))[0]
  assert.equal(current.revision, 3)
  assert.equal(current.content, text)
  assert.equal((await request(items)).categories.find((g: Category) => g.id === nested.id).parentId, null)
  await edit(web.id, { revision: 2, note: "旧值" }, 409)
  await request(one(web.id) + "?revision=2", undefined, 409, "DELETE")
  run("UPDATE knowledge_items SET created_at=? WHERE id=?", ["2026-12-31T18:59:59.999Z", web.id])
  assert.equal((await list("?date=2026-12-31")).length, 1)
  run("UPDATE knowledge_items SET created_at=? WHERE id=?", ["2026-12-31T19:00:00.000Z", web.id])
  assert.equal((await list("?date=2026-12-31")).length, 0)
  assert.equal((await list("?date=2027-01-01")).length, 1)
  await request(items + "?date=2027-02-29", undefined, 400)
  for (const suffix of ["empty", "large", "private"]) {
    const failed = await create({ url: url + "/" + suffix, extract: true })
    assert.equal(failed.status, "failed")
    assert.equal(failed.content, "")
  }
  const videoUrl = "https://www.bilibili.com/video/BV1aA2345678"
  const video = (await request("/life/videos", { platform: "bilibili", url: videoUrl + "?p=2&t=30",
    title: "演示待看", purpose: "study", remindAt: null }, 201)).item
  const desktop = "http://tauri.localhost"
  await request("/life/videos", undefined, 204, "OPTIONS", "", desktop)
  assert.deepEqual((await request("/life/videos", undefined, 200, "GET", win.accessToken, desktop)).items, [video])
  await request("/life/videos", {}, 403, "POST", win.accessToken, desktop)
  const linked = await create({ videoId: video.id })
  assert.equal(linked.videoId, video.id)
  assert.equal(linked.url, video.url)
  assert.equal((await create({ url: videoUrl + "?p=2&t=99", title: "改名" }, 200)).title, video.title)
  assert.equal((await create({ url: videoUrl.replace("www.", "m.") + "?p=02&t=0" }, 200)).id, linked.id)
  const modal = await create({ url: "https://www.douyin.com/discover?modal_id=12345" })
  assert.equal(modal.url, "https://www.douyin.com/video/12345")
  assert.equal((await create({ url: "https://www.iesdouyin.com/share/video/12345/" }, 200)).id, modal.id)
  await create({ videoId: video.id, url: videoUrl }, 400)
  assert.notEqual((await create({ url: videoUrl })).id, linked.id)
  const short = await create({ url: "https://v.douyin.com/Abc/?share=old", title: "相同" })
  assert.notEqual((await create({ url: "https://v.douyin.com/abc", title: "相同" })).id, short.id)
  const late = (await request("/life/videos", { platform: "douyin", url: short.url,
    title: "短片", purpose: "leisure", remindAt: null }, 201)).item
  assert.equal((await request(one(short.id))).item.videoId, late.id)
  await request(one(linked.id) + "?revision=1", undefined, 204, "DELETE")
  assert(!existsSync(file(linked.id)))
  assert.deepEqual((await request("/life/videos")).items.find((v: {id: string}) => v.id === video.id), video)
  await request(one(linked.id), undefined, 404)
  assert.notEqual((await create({ videoId: video.id })).id, linked.id)

  const race = (method: string, path: string, body: unknown) => Promise.all([win, phone].map(async client => {
    const response = await fetch(base + path, { method, headers: { Authorization: "Bearer " + client.accessToken,
      "Content-Type": "application/json" }, body: JSON.stringify(body) })
    await response.text()
    return response.status
  })).then(results => results.sort())
  assert.deepEqual(await race("POST", items, { url, content: text }), [200, 201])
  const manual = await create({ url: url + "/manual", content: "本人修改过的文章正文", tags: ["个人"] })
  const before = calls
  const retry = await edit(manual.id, { revision: 1, extract: true })
  assert.equal(calls, before)
  assert.equal(retry.content, manual.content)
  assert.deepEqual(retry.tags, manual.tags)
  const stale = await create({ url: url + "/slow" })
  const pending = edit(stale.id, { revision: 1, extract: true }, 409)
  await waiting
  await edit(stale.id, { revision: 1, note: "保留编辑" })
  unblock()
  await pending
  assert.equal((await request(one(stale.id))).item.note, "保留编辑")
  assert.deepEqual(await race("PATCH", one(web.id), { revision: 3, title: "![[embed]]",
    note: "~~~\n![[embed]]\n<script>bad()</script>" }), [200, 409])
  const literal = await request(one(web.id) + "/markdown")
  assert(literal.includes("~~~~text\n~~~\n![[embed]]") && !literal.startsWith("# ![["))
  const other = join(dir, "outside")
  mkdirSync(other)
  renameSync(archive, archive + "-old")
  symlinkSync(other, archive, "junction")
  const deferred = await edit(web.id, { revision: 4, content: "新的单独正文供合同检查使用" })
  assert.equal(deferred.revision, 5)
  assert.deepEqual(readdirSync(other), [])
  assert.equal(queryOne("SELECT archive_pending FROM knowledge_items WHERE id=?", [web.id]).archive_pending, 1)
  unlinkSync(archive)
  renameSync(archive + "-old", archive)
  assert(syncKnowledgeArchive())
  assert(readFileSync(file(web.id), "utf8").includes(deferred.content))
  const outsideFile = join(other, "outside.md")
  linkSync(file(web.id), outsideFile)
  assert.equal(syncKnowledgeArchive(true), false)
  assert.equal(readFileSync(outsideFile, "utf8"), readFileSync(file(web.id), "utf8"))
  unlinkSync(file(web.id))
  initializeDb()
  assert(syncKnowledgeArchive(true))
  assert.equal(readFileSync(file(web.id), "utf8"), await request(one(web.id) + "/markdown"))
  assert(queryOne("SELECT id FROM knowledge_search WHERE knowledge_search MATCH '单独正文'"))
  const copy = join(dir, "backup.db")
  const live = new Database(join(dir, "persona-os.db"), { readonly: true })
  try { await live.backup(copy) } finally { live.close() }
  const backup = new Database(copy, { readonly: true })
  try {
    assert.equal(backup.pragma("integrity_check", { simple: true }), "ok")
    assert.deepEqual(backup.pragma("foreign_key_check"), [])
    assert.deepEqual(backup.prepare("SELECT id FROM knowledge_search WHERE knowledge_search MATCH '单独正文'").get(),
      { id: web.id })
    assert.deepEqual(backup.prepare("SELECT content FROM knowledge_items WHERE id=?").get(web.id), { content: deferred.content })
  } finally { backup.close() }
  await request(one(web.id) + "?revision=5", undefined, 204, "DELETE")
  assert(!queryOne("SELECT id FROM knowledge_search WHERE knowledge_search MATCH '单独正文'"))
  assert(queryOne("SELECT id FROM knowledge_items WHERE deleted_at IS NOT NULL AND id=?", [web.id]))
  assert(!queryOne("SELECT 1 FROM events WHERE payload LIKE '%单独正文%' OR payload LIKE '%私人批注%'"))
  assert(!queryOne("SELECT 1 FROM memory_search WHERE memory_search MATCH '单独正文'"))
  assert.deepEqual(query("PRAGMA foreign_key_check"), [])
  assert.equal(queryOne("PRAGMA integrity_check").integrity_check, "ok")
  await request(items, { url: url + "/revoke", extract: true }, 401, "POST", phone.accessToken)
  assert(revoked)
  await request(items, undefined, 401, "GET", phone.accessToken)
  assert(!(await list()).some(row => row.url.endsWith("/revoke")))
} finally {
  server.close()
  await once(server, "close")
}

// Use the production extractor and analysis. Replace only the outbound network.
const paths: string[] = []
const resolveMock = mock.method(publicNetwork, "resolve", async () => ["93.184.216.34"])
mock.method(publicNetwork, "localAddresses", () => [])
mock.method(publicNetwork, "request", (options: RequestOptions) => {
  const path = String(options.path)
  paths.push(path)
  const vtt = path === "/captions.vtt"
  const body = vtt ? "WEBVTT\n\n00:01.000 --> 00:03.000\n光合作用将光能转化为化学能。"
    : path === "/article" ? "<title>天文笔记</title><article><p>月球围绕地球公转。</p></article>"
    : path.startsWith("/video/") ? "<p>视频简介</p><video><track kind='captions' src='/captions.vtt'></video>"
    : "<title>只有标题</title><p>视频简介</p><video></video>"
  return clientRequest({
    ...options, protocol: "http:", agent: undefined,
    createConnection() {
      const socket = Object.assign(new Duplex({
        read() {},
        write(_chunk, _encoding, done) {
          this.push(Buffer.from("HTTP/1.1 200 OK\r\nContent-Type: " + (vtt ? "text/vtt" : "text/html") +
            "\r\nContent-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body))
          done()
        },
      }), { remoteAddress: options.hostname, remotePort: options.port })
      setImmediate(() => socket.emit("secureConnect"))
      return socket
    },
  })
})
const offline = createApiServer()
offline.listen(0, "127.0.0.1")
await once(offline, "listening")
try {
  const endpoint = offline.address()
  assert(endpoint && typeof endpoint === "object")
  base = "http://127.0.0.1:" + endpoint.port + "/api/mobile/v1"
  const link = await create({ url: "https://example.org/title", title: "索引查询", note: "合成批注" })
  const article = "https://example.org/article"
  await request(root + "/items", { url: article, extract: true }, 401, "POST", "")
  await create({ url: article, extract: true, videoId: link.id }, 404)
  await edit(link.id, { revision: 2, extract: true }, 409)
  assert.equal(resolveMock.mock.callCount(), 0)
  assert.equal(link.summary, "")
  assert.deepEqual((await ask("合成批注")).sources, [])
  const content = "SQLite 索引能加速查询。写入时需要维护索引。使用查询计划验证效果。"
  const result = await edit(link.id, { revision: 1, content })
  assert.equal(result.status, "ready")
  assert.match(result.summary, /索引/)
  assert.equal((await list("?q=查询计划"))[0].id, link.id)
  const answer = await ask("SQLite 索引")
  assert.equal(answer.sources[0].id, link.id)
  assert(content.includes(answer.sources[0].quote))
  const page = await create({ url: article, extract: true })
  assert.equal(page.summary, "月球围绕地球公转。")
  assert.equal((await ask("月球")).sources[0].id, page.id)
  const video = await create({ url: "https://www.douyin.com/video/98765", extract: true })
  assert.equal(video.summary, "光合作用将光能转化为化学能。")
  const quote = (await ask("光合作用")).sources[0].quote
  assert.equal(quote, video.content)
  assert(readFileSync(file(video.id), "utf8").includes(quote))
  const url = "https://example.org/no-track"
  const missing = await request(root + "/items", { url, extract: true, note: "保留批注" }, 201)
  assert.match(missing.reason, /字幕/)
  assert.equal(missing.item.url, url)
  assert.equal(missing.item.note, "保留批注")
  assert.equal(missing.item.content, "")
  assert.equal(missing.item.summary, "")
  assert.deepEqual((await ask("视频简介")).sources, [])
  const filled = await edit(missing.item.id, { revision: 1, content })
  assert.equal((await edit(filled.id, { revision: 2, extract: true })).content, content)
  assert.deepEqual(paths, ["/article", "/video/98765", "/captions.vtt", "/no-track"])
  console.log("knowledge mobile contract ok")
} finally {
  mock.restoreAll()
  offline.close()
  await once(offline, "close")
}
