import Database from "better-sqlite3"
import assert from "node:assert/strict"
import { join } from "node:path"
import { initializeDb, queryOne } from "../infra/db/pool.js"

const empty = { hasAvatar: false, contentType: null, updatedAt: null, dataUrl: null }
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")
const jpeg = Buffer.from("ffd8ffffd9", "hex")
const webp = Buffer.from("RIFF\x04\0\0\0WEBP")

function dataUrl(type: string, bytes: Buffer) {
  return `data:${type};base64,${bytes.toString("base64")}`
}

export async function verifyProfileAvatar(port: number, marker: string) {
  const base = `http://127.0.0.1:${port}/api`
  const url = base + "/profile/avatar"
  const origin = "http://127.0.0.1:5173"
  const untrusted = "https://untrusted.example"
  const headers = { Origin: origin, "Content-Type": "application/json" }
  const pngBody = JSON.stringify({ dataUrl: dataUrl("image/png", png) })
  const counts = () => queryOne(`SELECT (SELECT count(*) FROM events) AS events,
    (SELECT count(*) FROM profile) AS profile, (SELECT count(*) FROM memory_search) AS memory,
    (SELECT count(*) FROM background_jobs) AS jobs`)
  const before = counts()

  async function json(status: number, init: RequestInit = {}) {
    const response = await fetch(url, init)
    assert.equal(response.status, status, `avatar ${init.method ?? "GET"} status`)
    assert.equal(response.headers.get("cache-control"), "no-store")
    const requestedOrigin = new Headers(init.headers).get("origin")
    assert.equal(response.headers.get("access-control-allow-origin"), requestedOrigin === origin ? origin : null)
    return response.json()
  }

  async function upload(contentType: string, bytes: Buffer) {
    const image = dataUrl(contentType, bytes)
    const result = await json(200, { method: "PUT", headers, body: JSON.stringify({ dataUrl: image }) })
    const { updatedAt } = result as { updatedAt: string }
    assert.equal(new Date(updatedAt).toISOString(), updatedAt)
    const expected = { hasAvatar: true, contentType, updatedAt, dataUrl: image }
    assert.deepEqual(result, expected)
    assert.deepEqual(await json(200), result)
    return expected
  }

  async function raw(contentType: string, bytes: Buffer) {
    const response = await fetch(url + "?raw=1", { headers: { Origin: origin } })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("access-control-allow-origin"), origin)
    assert.equal(response.headers.get("content-type"), contentType)
    assert.equal(response.headers.get("cache-control"), "no-cache")
    assert.equal(response.headers.get("x-content-type-options"), "nosniff")
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
    const etag = response.headers.get("etag")
    assert(etag && /^"[^"]+"$/.test(etag))
    return etag
  }

  for (const method of ["PUT", "DELETE"]) {
    const options = await fetch(url, {
      method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": method },
    })
    assert.equal(options.status, 204)
    assert.equal(options.headers.get("access-control-allow-origin"), origin)
    assert(options.headers.get("access-control-allow-methods")?.split(/,\s*/).includes(method))
  }
  const chatOptions = await fetch(base + "/chat", { method: "OPTIONS", headers: { Origin: origin } })
  assert(!chatOptions.headers.get("access-control-allow-methods")?.includes("PUT"))
  assert.deepEqual(await json(200), empty)
  assert.equal((await fetch(url + "?raw=1")).status, 404)
  const first = await upload("image/png", png)
  const firstTag = await raw("image/png", png)
  initializeDb()
  assert.deepEqual(await json(200, { headers: { Origin: origin } }), first)
  await verifyBackup(first.updatedAt)

  const deniedHeaders: Record<string, string>[] = [{ Origin: untrusted }, { Authorization: "Bearer " + marker }]
  for (const denied of deniedHeaders) {
    await json(403, { method: "OPTIONS", headers: denied })
    await json(403, { headers: denied })
    assert.equal((await fetch(url + "?raw=1", { headers: denied })).status, 403)
    await json(403, { method: "PUT", headers: { ...headers, ...denied }, body: pngBody })
    await json(403, { method: "DELETE", headers: denied })
  }
  assert.deepEqual(await json(200), first)

  const invalid = { error: "invalid_avatar_image" }
  const urlPng = dataUrl("image/png", png)
  for (const image of [
    null, 42, "", "data:image/png;base64,", "data:image/png," + png.toString("base64"),
    dataUrl("image/svg+xml", Buffer.from("<svg/>")), dataUrl("text/plain", png), dataUrl("image/jpg", jpeg),
    dataUrl("image/png", Buffer.from("<svg/>")), dataUrl("image/jpeg", png), dataUrl("image/webp", jpeg),
    dataUrl("image/png", png.subarray(0, 7)), dataUrl("image/jpeg", Buffer.from("ffd800", "hex")),
    dataUrl("image/webp", Buffer.from("RIFF1234WAVE")), dataUrl("image/webp", Buffer.from("XXXX1234WEBP")),
    urlPng + "!", urlPng + "\n", urlPng.slice(0, -1), urlPng.slice(0, -2) + "J=",
  ]) {
    assert.deepEqual(await json(400, { method: "PUT", headers, body: JSON.stringify({ dataUrl: image }) }), invalid)
  }
  const oversized = pngBody.padEnd(350 * 1024 + 1)
  for (const body of ["{", "null", "[]", "{}", JSON.stringify({ dataUrl: urlPng, extra: marker }), oversized]) {
    assert.deepEqual(await json(400, { method: "PUT", headers, body }), invalid)
  }
  assert.deepEqual(await json(400, { method: "PUT", body: pngBody }), invalid)
  // A stream omits Content-Length. The JSON would be valid if the byte limit were bypassed.
  const chunked = {
    method: "PUT", headers, duplex: "half", body: new Blob([oversized.slice(0, -1), " "]).stream(),
  }
  assert.deepEqual(await json(400, chunked), invalid)
  assert.deepEqual(await json(200), first)
  assert.equal(await raw("image/png", png), firstTag)

  await upload("image/jpeg", jpeg)
  assert.notEqual(await raw("image/jpeg", jpeg), firstTag)
  await upload("image/webp", webp)
  await raw("image/webp", webp)
  await upload("image/png", png)
  assert.equal(await raw("image/png", png), firstTag)

  const max = Buffer.alloc(262144)
  png.copy(max)
  const saved = await upload("image/png", max)
  const maxTag = await raw("image/png", max)
  assert.notEqual(maxTag, firstTag)
  const tooLarge = dataUrl("image/png", Buffer.concat([max, Buffer.alloc(1)]))
  assert.deepEqual(await json(400, { method: "PUT", headers, body: JSON.stringify({ dataUrl: tooLarge }) }), invalid)
  assert.deepEqual(await json(200), saved)
  assert.equal(await raw("image/png", max), maxTag)

  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await json(200, { method: "DELETE", headers }), empty)
    assert.deepEqual(await json(200), empty)
    assert.equal((await fetch(url + "?raw=1")).status, 404)
  }
  assert.deepEqual(counts(), before)
  const chat = await fetch(base + "/chat", { method: "POST", headers, body: "{}".padEnd(65537) })
  assert.equal(chat.status, 413)
  assert.deepEqual(await chat.json(), { error: "request body too large" })
}

async function verifyBackup(updatedAt: string) {
  const directory = process.env.PERSONA_DATA_DIR
  assert(directory && process.env.LLM_PROVIDER === "mock", "use contract:api")
  const path = join(directory, "avatar-backup.sqlite")
  const source = new Database(join(directory, "persona-os.db"), { readonly: true })
  try {
    await source.backup(path)
  } finally {
    source.close()
  }
  const restored = new Database(path, { readonly: true })
  try {
    assert.deepEqual(restored.prepare("SELECT * FROM user_avatar").all(), [
      { id: 1, content_type: "image/png", bytes: png, updated_at: updatedAt },
    ])
  } finally {
    restored.close()
  }
}
