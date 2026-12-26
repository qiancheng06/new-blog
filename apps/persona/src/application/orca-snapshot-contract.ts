import assert from "node:assert/strict"
import { config, loadRuntimeConfig } from "../infra/config/index.js"
import { initializeDb, queryOne, run } from "../infra/db/pool.js"
import { getOrcaSnapshot } from "./orca-snapshot.js"

const sample = {
  schemaVersion: 1,
  generatedAt: "2026-12-17T21:50:00.000Z",
  sourceHost: "local-pc",
  summary: { botsTotal: 8, itemsOpen: 2, needsYou: 1, inProgress: 0, waiting: 1, planned: 1, activeWorkers: 1 },
  bots: [{ name: "架构师", agent: "antigravity", paused: false, openItems: 2, needsYou: 1, activeWorkers: 0 }],
  items: [{
    number: 6, botName: "架构师", title: "Sprint 1 统筹：...", status: "needs_you",
    needsDecision: true, updatedAt: "2026-12-17T21:28:39.000Z",
  }],
}

export async function verifyOrcaSnapshot(port: number, marker: string) {
  const url = "http://127.0.0.1:" + port + "/api/orca/snapshot"
  const trusted = "http://127.0.0.1:5173"
  const untrusted = "https://untrusted.example"
  const token = marker + "-orca"
  const auth = { Authorization: "Bearer " + token }
  const forwarded = {
    Forwarded: "for=192.0.2.10;proto=https",
    "X-Forwarded-For": "192.0.2.10, 198.51.100.20",
    "X-Forwarded-Proto": "https",
    "X-Forwarded-Host": "workspace.example",
  }
  const access = { "CF-Access-Client-Id": marker + "-id", "CF-Access-Client-Secret": marker + "-secret" }
  const proxy = { ...forwarded, ...access }
  const saved = { ...config }

  function configure(syncToken?: string, staleSeconds?: string) {
    const loaded = loadRuntimeConfig({ ORCA_SYNC_TOKEN: syncToken, ORCA_SNAPSHOT_STALE_SECONDS: staleSeconds })
    config.orcaSyncToken = loaded.orcaSyncToken
    config.orcaSnapshotStaleSeconds = loaded.orcaSnapshotStaleSeconds
  }

  async function request(status: number, init: RequestInit = {}) {
    const response = await fetch(url, init)
    const text = await response.text()
    assert(!text.includes(marker), "Orca response leaked a private value")
    assert.equal(response.status, status, "unexpected Orca " + (init.method ?? "GET") + " status")
    assert.equal(response.headers.get("cache-control"), "no-store")
    const origin = new Headers(init.headers).get("origin")
    assert.equal(response.headers.get("access-control-allow-origin"), origin === trusted ? trusted : null)
    return JSON.parse(text)
  }

  function post(status: number, payload: unknown, headers: Record<string, string> = auth) {
    return request(status, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof payload === "string" ? payload : JSON.stringify(payload),
    })
  }

  function businessRows() {
    return queryOne(`SELECT (SELECT count(*) FROM events) AS events,
      (SELECT count(*) FROM profile) AS profile, (SELECT count(*) FROM topics) AS topics,
      (SELECT count(*) FROM timeline_events) AS timeline, (SELECT count(*) FROM memory_proposals) AS proposals,
      (SELECT count(*) FROM background_jobs) AS jobs`)
  }

  const empty = { configured: false, stale: false, staleAfterSeconds: 900, receivedAt: null, snapshot: null }
  const topology = async () => {
    const response = await fetch("http://127.0.0.1:" + port + "/api/status")
    return (await response.json() as any).topology.orca
  }
  assert.equal((await topology()).status, "unconfigured")
  const before = businessRows()
  assert.deepEqual(await request(200), empty)
  try {
    assert.deepEqual(await post(503, "{"), { error: "orca_sync_disabled" })
    for (const invalid of ["", " ".repeat(16), "你".repeat(5), "a".repeat(15), "a".repeat(16) + " b", "your_orca_sync_token_here",
      "replace-with-a-random-token", "change-me-in-production", "orca-placeholder-token"]) {
      configure(invalid)
      assert.deepEqual(await post(503, sample), { error: "orca_sync_disabled" })
      assert.deepEqual(await request(200), empty)
    }
    for (const invalid of ["0", "-1", "2.5", "1e3", "5s", "9999999999999999"]) {
      configure("a".repeat(16), invalid)
      assert.deepEqual(await request(200), { ...empty, configured: true })
    }

    // 16 UTF-8 bytes, including a continuation byte that looks like a Latin-1 space.
    const multibyte = "你".repeat(5) + "x"
    configure(multibyte)
    assert.equal((await topology()).status, "unsynced")
    await post(200, sample, { Authorization: "Bearer " + Buffer.from(multibyte).toString("latin1") })
    configure(token, "60")
    const start = Date.now()
    const result = await post(200, sample)
    const receivedAt = result.receivedAt
    const received = Date.parse(receivedAt)
    assert(received >= start && received <= Date.now(), "receipt must use server time")
    assert.deepEqual(result, { ok: true, receivedAt, summary: sample.summary })
    initializeDb()
    const current = { configured: true, stale: false, staleAfterSeconds: 60, receivedAt, snapshot: sample }
    assert.deepEqual(await request(200, { headers: { Origin: trusted } }), current)
    assert.deepEqual(await topology(), { status: "fresh", enabled: true, configured: true, lastSyncAt: receivedAt,
      staleAfterSeconds: 60, needsYou: 1, inProgress: 0, activeWorkers: 1, errorMessage: null })
    assert.deepEqual(getOrcaSnapshot(received + 59_999), current)
    assert.deepEqual(getOrcaSnapshot(received + 60_000), { ...current, stale: true })
    assert.deepEqual(queryOne("SELECT * FROM orca_snapshot"), {
      id: 1, payload_json: JSON.stringify(sample), generated_at: sample.generatedAt, received_at: receivedAt,
      source_host: sample.sourceHost,
    })

    await request(403, { headers: { Origin: untrusted } })
    await post(403, sample, { ...auth, Origin: untrusted })
    await post(403, sample, { ...auth, Origin: trusted })
    await request(403, { headers: { ...proxy, Origin: untrusted } })
    await post(403, sample, { ...proxy, ...auth, Origin: trusted })
    await post(401, "{", {})
    for (const Authorization of ["Basic " + token, "Bearer short", "Bearer " + token + "x", "Bearer " + "x".repeat(token.length)]) {
      assert.deepEqual(await post(401, sample, { Authorization }), { error: "unauthorized" })
    }
    await post(415, sample, { ...auth, "Content-Type": "text/plain" })
    await post(400, "{")

    const bot = sample.bots[0]
    const item = sample.items[0]
    const tooLong = "名".repeat(65)
    const invalidFields = [
      { schemaVersion: 2 }, { description: marker }, { receivedAt },
      { generatedAt: "2026-02-29T12:00:00Z" }, { sourceHost: " " }, { sourceHost: tooLong },
      { sourceHost: "C:\\Users\\private" }, { sourceHost: "host-" + token },
      { summary: { ...sample.summary, messages: [marker] } },
      { summary: { ...sample.summary, waiting: 0.1 } }, { summary: { ...sample.summary, itemsOpen: -1 } },
      { summary: { ...sample.summary, activeWorkers: "1" } }, { bots: Array(51).fill(bot) },
      { items: Array(101).fill(item) },
    ]
    const invalidBots = [
      { description: marker }, { name: tooLong }, { agent: tooLong }, { paused: 0 }, { needsYou: -1 },
      { name: "/Users/private/file" }, { agent: "Bearer " + marker }, { name: token },
    ]
    const invalidItems = [
      { conversation: { content: marker } }, { description: marker }, { status: "done" }, { needsDecision: "true" },
      { number: -1 }, { updatedAt: "not-a-date" }, { botName: tooLong }, { title: "标".repeat(161) },
      { botName: "sk-private-fixture" }, { title: "目录 /home/user/file" }, { title: "密钥：" + marker },
      { title: "正文\n" + marker }, { title: "ORCA_SYNC_TOKEN=" + marker }, { title: "展示 " + token },
    ]
    for (const change of [
      ...invalidFields,
      ...invalidBots.map(patch => ({ bots: [{ ...bot, ...patch }] })),
      ...invalidItems.map(patch => ({ items: [{ ...item, ...patch }] })),
    ]) {
      assert.deepEqual(await post(400, { ...sample, ...change }), { error: "invalid_orca_snapshot" })
    }

    const name = "名".repeat(64)
    const next = {
      ...sample, generatedAt: "2001-01-01T00:00:00+08:00", sourceHost: name,
      summary: { ...sample.summary, itemsOpen: 160 },
      bots: [{ ...bot, name, agent: name }, ...Array(49).fill(bot)],
      items: Array.from({ length: 100 }, (_, index) => ({
        ...item, number: index + 1, botName: name, title: "标".repeat(index === 0 ? 160 : 1),
        status: ["needs_you", "in_progress", "waiting", "planned"][index % 4],
      })),
    }
    const body = JSON.stringify(next)
    const atLimit = body + " ".repeat(64 * 1024 - Buffer.byteLength(body))
    await post(413, atLimit + " ")
    for (const headers of [forwarded, access, proxy, { ...proxy, Authorization: "Bearer wrong" }]) {
      assert.deepEqual(await post(401, next, headers), { error: "unauthorized" })
      assert.deepEqual(await request(200), current)
    }
    configure(undefined, "60")
    await post(503, next)
    assert.deepEqual(await post(503, next, { ...proxy, ...auth }), { error: "orca_sync_disabled" })
    assert.deepEqual(await request(200), { ...current, configured: false })
    configure(token, "60")

    run(`CREATE TEMP TRIGGER reject_orca BEFORE UPDATE ON orca_snapshot
         BEGIN SELECT RAISE(ABORT, 'private database detail'); END`)
    try {
      assert.deepEqual(await post(500, next), { error: "internal error" })
    } finally {
      run("DROP TRIGGER reject_orca")
    }
    assert.deepEqual(await request(200), current)

    await post(200, sample, { ...forwarded, ...auth })
    const updated = await post(200, atLimit, { ...proxy, ...auth })
    assert.deepEqual(updated, { ok: true, receivedAt: updated.receivedAt, summary: next.summary })
    assert(Date.parse(updated.receivedAt) >= received)
    assert.deepEqual(await request(200), { ...current, receivedAt: updated.receivedAt, snapshot: next })
    assert.deepEqual(queryOne("SELECT count(*) AS n, generated_at, received_at, source_host FROM orca_snapshot"),
      { n: 1, generated_at: next.generatedAt, received_at: updated.receivedAt, source_host: next.sourceHost })
    const aged = new Date(Date.now() - 61_000).toISOString()
    run("UPDATE orca_snapshot SET received_at = ?", [aged])
    assert.deepEqual(await request(200), { ...current, receivedAt: aged, stale: true, snapshot: next })

    assert.equal((await topology()).status, "stale")
    // A damaged or untrusted stored row must never bypass the public projection.
    for (const bad of [{ ...sample, raw: marker }, { ...sample, sourceHost: token }]) {
      run("UPDATE orca_snapshot SET payload_json = ?", [JSON.stringify(bad)])
      assert.deepEqual(await request(500), { error: "internal error" })
    }
    run("UPDATE orca_snapshot SET payload_json = ?, received_at = ?", [JSON.stringify(sample), marker])
    assert.deepEqual(await request(500), { error: "internal error" })
    assert.equal((await topology()).status, "error")
    assert.deepEqual(businessRows(), before)
  } finally {
    Object.assign(config, saved)
    run("DELETE FROM orca_snapshot")
  }
}
