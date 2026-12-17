import assert from "node:assert/strict"
import test from "node:test"
import {
  buildOrcaSnapshot,
  buildPushRequestConfig,
  collectOrcaCliData,
  normalizeItemStatus,
  normalizeTimestamp,
  pushOrcaSnapshot,
  runOrcaSync,
  sanitizeTitle,
} from "./orca-sync.mjs"

test("strict allowlist strips forbidden fields, paths, and secrets from Orca CLI payloads", () => {
  const mockBots = {
    id: "req-bots-1",
    ok: true,
    result: {
      bots: [
        {
          id: "bot-uuid-1",
          name: "infra-bot",
          agent: "antigravity",
          paused: false,
          specialty: "Owns C:\\Users\\alice\\secrets\\infra-key.pem",
          chats: { default: "chat-secret-1", token: "sk-test-bot-chat-secret-123456" },
          linked: { repo: "C:\\Users\\alice\\orca\\private-repo" },
        },
        {
          id: "bot-uuid-2",
          name: "ops-bot",
          agent: "codex",
          paused: true,
          specialty: "Bearer super-secret-bot-token-999",
          chats: {},
          linked: {},
        },
      ],
      unreachable: [],
    },
    _meta: { runtimeId: "rt-123" },
  }

  const mockItemsInfra = {
    id: "req-items-1",
    ok: true,
    result: {
      botId: "bot-uuid-1",
      botName: "infra-bot",
      items: [
        {
          uid: "item-uid-1",
          number: 42,
          owner: { botId: "bot-uuid-1", name: "infra-bot" },
          assignee: { kind: "bot", botId: "bot-uuid-1", name: "infra-bot" },
          title: "Approve NAS compose rollout",
          description: "Full private description referencing C:\\Users\\alice\\notes\\prod.env and sk-test-desc-987654321",
          doneMeans: "Verify token Bearer abcdef1234567890 works on prod",
          status: "needs-you",
          question: {
            id: "q-1",
            text: "Should we rotate sk-test-question-secret-000 at C:\\Users\\alice\\keys\\id_ed25519?",
          },
          closeNote: null,
          wait: { text: "waiting for C:\\Users\\alice\\approval.txt", at: 1765979000000 },
          links: [{ url: "file:///C:/Users/alice/private.md" }],
          chat: { id: "chat-1", title: "Private conversation log" },
          conversationLogs: ["user: my token is Bearer top-secret-log-token"],
          updatedAt: 1765979600000,
        },
        {
          uid: "item-uid-2",
          number: 43,
          owner: { botId: "bot-uuid-1", name: "infra-bot" },
          title: "Background indexing with accidental path C:\\Users\\alice\\work\\secret.txt and sk-test-inline-12345678",
          description: "Private details",
          doneMeans: "Internal criteria",
          status: "in-progress",
          question: null,
          updatedAt: "2026-12-17T13:59:00.000Z",
        },
        {
          uid: "item-uid-closed",
          number: 44,
          owner: { botId: "bot-uuid-1", name: "infra-bot" },
          title: "Closed completed item must be excluded",
          status: "done",
          updatedAt: 1765980000000,
        },
        {
          uid: "item-uid-canceled",
          number: 45,
          owner: { botId: "bot-uuid-1", name: "infra-bot" },
          title: "Canceled item must be excluded",
          status: "canceled",
          updatedAt: 1765980100000,
        },
      ],
    },
  }

  const mockItemsOps = {
    ok: true,
    result: {
      botId: "bot-uuid-2",
      botName: "ops-bot",
      items: [
        {
          uid: "item-uid-3",
          number: 7,
          owner: { botId: "bot-uuid-2", name: "ops-bot" },
          title: "Wait for backup verification",
          description: "Contains Bearer another-secret-token-xyz",
          status: "waiting",
          updatedAt: 1765979500000,
        },
        {
          uid: "item-uid-4",
          number: 8,
          owner: { botId: "bot-uuid-2", name: "ops-bot" },
          title: "Plan quarterly audit",
          status: "planned",
          updatedAt: 1765979100000,
        },
      ],
    },
  }

  const mockWorkInfra = {
    ok: true,
    result: {
      botName: "infra-bot",
      items: [
        {
          id: "w-1",
          title: "Secret worker prompt C:\\Users\\alice\\repo",
          agent: "codex",
          state: "working",
          workspace: "C:\\Users\\alice\\orca\\workspaces\\blog",
        },
        {
          id: "w-2",
          title: "Old finished worker",
          agent: "codex",
          state: "completed",
        },
      ],
    },
  }

  const snapshot = buildOrcaSnapshot({
    botsPayload: mockBots,
    itemsPayloads: [
      { botName: "infra-bot", payload: mockItemsInfra },
      { botName: "ops-bot", payload: mockItemsOps },
    ],
    workPayloads: [{ botName: "infra-bot", payload: mockWorkInfra }],
    generatedAt: "2026-12-17T14:00:00.000Z",
    sourceHost: "dev-workstation",
  })

  // Exact schema key allowlist verification
  assert.deepEqual(Object.keys(snapshot), [
    "schemaVersion",
    "generatedAt",
    "sourceHost",
    "summary",
    "bots",
    "items",
  ])
  assert.equal(snapshot.schemaVersion, 1)
  assert.equal(snapshot.generatedAt, "2026-12-17T14:00:00.000Z")
  assert.equal(snapshot.sourceHost, "dev-workstation")

  assert.deepEqual(Object.keys(snapshot.summary), [
    "botsTotal",
    "itemsOpen",
    "needsYou",
    "inProgress",
    "waiting",
    "planned",
    "activeWorkers",
  ])
  assert.deepEqual(snapshot.summary, {
    botsTotal: 2,
    itemsOpen: 4,
    needsYou: 1,
    inProgress: 1,
    waiting: 1,
    planned: 1,
    activeWorkers: 1,
  })

  for (const bot of snapshot.bots) {
    assert.deepEqual(Object.keys(bot), [
      "name",
      "agent",
      "paused",
      "openItems",
      "needsYou",
      "activeWorkers",
    ])
  }
  assert.deepEqual(snapshot.bots, [
    {
      name: "infra-bot",
      agent: "antigravity",
      paused: false,
      openItems: 2,
      needsYou: 1,
      activeWorkers: 1,
    },
    {
      name: "ops-bot",
      agent: "codex",
      paused: true,
      openItems: 2,
      needsYou: 0,
      activeWorkers: 0,
    },
  ])

  for (const item of snapshot.items) {
    assert.deepEqual(Object.keys(item), [
      "number",
      "botName",
      "title",
      "status",
      "needsDecision",
      "updatedAt",
    ])
  }

  // Verify closed items filtered out and sorting: needs_you first, then updatedAt desc
  assert.deepEqual(
    snapshot.items.map((item) => ({ number: item.number, status: item.status, needsDecision: item.needsDecision })),
    [
      { number: 42, status: "needs_you", needsDecision: true },
      { number: 43, status: "in_progress", needsDecision: false },
      { number: 7, status: "waiting", needsDecision: false },
      { number: 8, status: "planned", needsDecision: false },
    ],
  )

  // Verify ZERO forbidden keys or sensitive substrings exist anywhere in serialized JSON
  const serialized = JSON.stringify(snapshot)
  const forbiddenSubstrings = [
    '"description"',
    '"doneMeans"',
    '"question"',
    '"closeNote"',
    '"conversationLogs"',
    '"specialty"',
    '"chats"',
    '"linked"',
    '"workspace"',
    '"links"',
    "C:\\\\Users",
    "C:\\Users",
    "sk-test-",
    "Bearer ",
    "abcdef1234567890",
    "super-secret-bot-token",
    "top-secret-log-token",
    "another-secret-token",
    "id_ed25519",
    "infra-key.pem",
    "Private conversation log",
    "Closed completed item",
    "Canceled item",
  ]
  for (const forbidden of forbiddenSubstrings) {
    assert.equal(
      serialized.includes(forbidden),
      false,
      `Serialized snapshot must not contain forbidden substring: ${forbidden}`,
    )
  }
})

test("enforces sorting (needs_you first then updatedAt desc), max 100 items cap, and title <= 160 chars", () => {
  const botsPayload = {
    ok: true,
    result: {
      bots: [{ name: "alpha-bot", agent: "codex", paused: false }],
    },
  }

  const rawItems = []
  // 110 in_progress items with newer timestamps than needs_you items
  for (let i = 1; i <= 110; i += 1) {
    rawItems.push({
      uid: `ip-${i}`,
      number: i,
      botName: "alpha-bot",
      title: i === 110 ? `Long title ${"X".repeat(220)}` : `Task #${i}`,
      status: "in_progress",
      updatedAt: 1765980000000 + i * 1000,
    })
  }
  // 3 needs_you items with older timestamps (must still appear at indices 0, 1, 2 in desc updatedAt order)
  rawItems.push(
    {
      uid: "ny-1",
      number: 201,
      botName: "alpha-bot",
      title: "Older decision",
      status: "needs_you",
      updatedAt: 1765970001000,
    },
    {
      uid: "ny-2",
      number: 202,
      botName: "alpha-bot",
      title: "Newest decision",
      status: "needs-you",
      updatedAt: 1765970003000,
    },
    {
      uid: "ny-3",
      number: 203,
      botName: "alpha-bot",
      title: "Middle decision",
      status: "needs_you",
      updatedAt: 1765970002000,
    },
  )

  const snapshot = buildOrcaSnapshot({
    botsPayload,
    itemsPayload: { ok: true, result: { items: rawItems } },
    workPayload: null,
  })

  assert.equal(snapshot.items.length, 100)
  assert.equal(snapshot.summary.itemsOpen, 113)
  assert.equal(snapshot.summary.needsYou, 3)
  assert.equal(snapshot.summary.inProgress, 110)
  assert.equal(snapshot.summary.activeWorkers, 0)

  // Top 3 must be needs_you in updatedAt desc order
  assert.deepEqual(
    snapshot.items.slice(0, 3).map((item) => item.number),
    [202, 203, 201],
  )
  // Next item must be the newest in_progress (#110) with truncated title <= 160 chars
  assert.equal(snapshot.items[3].number, 110)
  assert.ok(snapshot.items[3].title.length <= 160, `Expected title <= 160, got ${snapshot.items[3].title.length}`)
  assert.ok(snapshot.items[3].title.endsWith("…"))

  // Verify every item title is <= 160 chars
  for (const item of snapshot.items) {
    assert.ok(item.title.length <= 160)
  }
})

test("collectOrcaCliData gracefully degrades to activeWorkers=0 when work list fails", async () => {
  const calls = []
  const runCliJson = async (args) => {
    calls.push(args)
    if (args[0] === "bot" && args[1] === "list") {
      return {
        ok: true,
        result: {
          bots: [{ name: "worker-bot", agent: "antigravity", paused: false }],
        },
      }
    }
    if (args[0] === "bot" && args[1] === "item" && args[2] === "list") {
      return {
        ok: true,
        result: {
          botName: "worker-bot",
          items: [
            {
              uid: "u-1",
              number: 1,
              owner: { name: "worker-bot" },
              title: "Keep syncing when work list is unavailable",
              status: "in_progress",
              updatedAt: 1765979600000,
            },
          ],
        },
      }
    }
    if (args[0] === "bot" && args[1] === "work" && args[2] === "list") {
      throw new Error("unknown subcommand: work")
    }
    throw new Error(`Unexpected CLI args: ${args.join(" ")}`)
  }

  const collected = await collectOrcaCliData({ runCliJson })
  const snapshot = buildOrcaSnapshot(collected)

  assert.equal(snapshot.summary.botsTotal, 1)
  assert.equal(snapshot.summary.itemsOpen, 1)
  assert.equal(snapshot.summary.activeWorkers, 0)
  assert.equal(snapshot.bots[0].activeWorkers, 0)
  assert.ok(calls.some((args) => args[0] === "bot" && args[1] === "work"))
})

test("push config, Cloudflare Access headers, dry-run no-network, and safe HTTP error reporting", async () => {
  // 1. Optional Cloudflare Access headers attached only when both env vars are set
  const cfgNoCf = buildPushRequestConfig({
    ORCA_SYNC_TARGET_URL: "http://127.0.0.1:3001/api/orca/snapshot",
    ORCA_SYNC_TOKEN: "sync-token-abc",
  })
  assert.equal(cfgNoCf.headers.Authorization, "Bearer sync-token-abc")
  assert.equal("CF-Access-Client-Id" in cfgNoCf.headers, false)
  assert.equal("CF-Access-Client-Secret" in cfgNoCf.headers, false)

  const cfgWithCf = buildPushRequestConfig({
    ORCA_SYNC_TARGET_URL: "https://workbench.knotcloud.site/persona-api/api/orca/snapshot",
    ORCA_SYNC_TOKEN: "sync-token-abc",
    CF_ACCESS_CLIENT_ID: "cf-id-123",
    CF_ACCESS_CLIENT_SECRET: "cf-secret-456",
  })
  assert.equal(cfgWithCf.headers["CF-Access-Client-Id"], "cf-id-123")
  assert.equal(cfgWithCf.headers["CF-Access-Client-Secret"], "cf-secret-456")

  assert.throws(
    () =>
      buildPushRequestConfig({
        ORCA_SYNC_TARGET_URL: "https://workbench.knotcloud.site/persona-api/api/orca/snapshot",
        ORCA_SYNC_TOKEN: "sync-token-abc",
        CF_ACCESS_CLIENT_ID: "cf-id-only",
      }),
    /CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET/,
  )

  // 2. Dry-run makes zero HTTP calls even without ORCA_SYNC_TOKEN or target URL
  let fetchCalled = false
  const dryResult = await runOrcaSync({
    dryRun: true,
    env: {},
    runCliJson: async (args) => {
      if (args[1] === "list") return { ok: true, result: { bots: [] } }
      return { ok: true, result: { items: [] } }
    },
    fetchImpl: async () => {
      fetchCalled = true
      return new Response(null, { status: 200 })
    },
  })
  assert.equal(dryResult.dryRun, true)
  assert.equal(fetchCalled, false)

  // 3. HTTP error never leaks auth token or Cloudflare secrets
  const sampleSnapshot = buildOrcaSnapshot({ botsPayload: { ok: true, result: { bots: [] } } })
  await assert.rejects(
    () =>
      pushOrcaSnapshot(sampleSnapshot, {
        env: {
          ORCA_SYNC_TARGET_URL: "https://workbench.knotcloud.site/persona-api/api/orca/snapshot",
          ORCA_SYNC_TOKEN: "super-secret-sync-token-777",
          CF_ACCESS_CLIENT_ID: "cf-secret-id-888",
          CF_ACCESS_CLIENT_SECRET: "cf-secret-val-999",
        },
        fetchImpl: async () => new Response("Unauthorized", { status: 401, statusText: "Unauthorized" }),
      }),
    (err) => {
      assert.match(err.message, /HTTP 401 Unauthorized/)
      assert.equal(err.message.includes("super-secret-sync-token-777"), false)
      assert.equal(err.message.includes("cf-secret-id-888"), false)
      assert.equal(err.message.includes("cf-secret-val-999"), false)
      return true
    },
  )
})

test("status, timestamp, and title helper edge cases", () => {
  assert.equal(normalizeItemStatus("needs-you"), "needs_you")
  assert.equal(normalizeItemStatus("NEEDS_YOU"), "needs_you")
  assert.equal(normalizeItemStatus("in-progress"), "in_progress")
  assert.equal(normalizeItemStatus("in_progress"), "in_progress")
  assert.equal(normalizeItemStatus("waiting"), "waiting")
  assert.equal(normalizeItemStatus("planned"), "planned")
  assert.equal(normalizeItemStatus("done"), null)
  assert.equal(normalizeItemStatus("canceled"), null)
  assert.equal(normalizeItemStatus("closed"), null)

  assert.equal(normalizeTimestamp(1765979600).iso, "2025-12-17T13:53:20.000Z")
  assert.equal(normalizeTimestamp(1765979600000).iso, "2025-12-17T13:53:20.000Z")
  assert.equal(normalizeTimestamp("2026-12-17T10:00:00Z").iso, "2026-12-17T10:00:00.000Z")
  assert.equal(normalizeTimestamp(null).iso, "")

  assert.equal(sanitizeTitle("line1\n\tline2"), "line1 line2")
  assert.equal(sanitizeTitle("x".repeat(200)).length, 160)
})

const STRICT_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const FORBIDDEN_CTRL_RE = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u

test("boundary 1: caps name, agent, botName, and sourceHost to <= 64 UTF-16 chars while keeping aggregation consistent", () => {
  const longBotName = "名".repeat(65)
  const longAgent = "a".repeat(65)
  const longHost = "机".repeat(65)
  const emojiAgent = "🚀".repeat(33) // 66 UTF-16 code units, 33 codepoints

  const snapshot = buildOrcaSnapshot({
    botsPayload: {
      ok: true,
      result: {
        bots: [
          { name: longBotName, agent: longAgent, paused: false },
          { name: "emoji-bot", agent: emojiAgent, paused: false },
          { name: "fallback-bot", agent: "   ", paused: false },
        ],
      },
    },
    itemsPayload: {
      ok: true,
      result: {
        items: [
          {
            uid: "long-bot-item",
            number: 1,
            botName: longBotName,
            title: "Verify truncated botName matches bot entry",
            status: "needs_you",
            updatedAt: "2026-12-17T14:00:00.000Z",
          },
        ],
      },
    },
    workPayload: {
      ok: true,
      result: {
        items: [{ id: "w-long", botName: longBotName, state: "working" }],
      },
    },
    generatedAt: "2026-12-17T14:05:00.000Z",
    sourceHost: longHost,
  })

  assert.equal(snapshot.sourceHost.length, 64)
  assert.ok(snapshot.sourceHost.endsWith("…"))
  assert.equal(FORBIDDEN_CTRL_RE.test(snapshot.sourceHost), false)

  const truncatedBot = snapshot.bots[0]
  assert.equal(truncatedBot.name.length, 64)
  assert.ok(truncatedBot.name.endsWith("…"))
  assert.equal(truncatedBot.agent.length, 64)
  assert.ok(truncatedBot.agent.endsWith("…"))
  assert.equal(truncatedBot.openItems, 1)
  assert.equal(truncatedBot.needsYou, 1)
  assert.equal(truncatedBot.activeWorkers, 1)

  assert.equal(snapshot.items[0].botName, truncatedBot.name)
  assert.equal(snapshot.items[0].botName.length, 64)

  const emojiBot = snapshot.bots.find((b) => b.name === "emoji-bot")
  assert.ok(emojiBot)
  assert.ok(emojiBot.agent.length <= 64, `Expected emoji agent UTF-16 length <= 64, got ${emojiBot.agent.length}`)
  assert.ok([...emojiBot.agent].length <= 64)
  assert.equal(FORBIDDEN_CTRL_RE.test(emojiBot.agent), false, "Emoji truncation must not split surrogate pairs")

  const fallbackBot = snapshot.bots.find((b) => b.name === "fallback-bot")
  assert.equal(fallbackBot.agent, "unknown")

  const fallbackHostSnapshot = buildOrcaSnapshot({
    botsPayload: { ok: true, result: { bots: [] } },
    sourceHost: "   \t\n  ",
  })
  assert.equal(fallbackHostSnapshot.sourceHost, "localhost")
  assert.ok(fallbackHostSnapshot.sourceHost.length <= 64)
})

test("boundary 2: caps bots array to <= 50 entries sorted by importance with original-order tie-breaker", () => {
  const rawBots = Array.from({ length: 51 }, (_, idx) => ({
    name: `bot-${String(idx + 1).padStart(2, "0")}`,
    agent: "codex",
    paused: false,
  }))

  const snapshot = buildOrcaSnapshot({
    botsPayload: { ok: true, result: { bots: rawBots } },
    itemsPayload: {
      ok: true,
      result: {
        items: [
          // bot-51 gets needs_you -> must rank #1
          { uid: "i-51", number: 51, botName: "bot-51", title: "Needs decision", status: "needs_you", updatedAt: 1765980000000 },
          // bot-50 gets 2 openItems -> must rank #2
          { uid: "i-50a", number: 501, botName: "bot-50", title: "Open A", status: "in_progress", updatedAt: 1765980000000 },
          { uid: "i-50b", number: 502, botName: "bot-50", title: "Open B", status: "waiting", updatedAt: 1765980000000 },
        ],
      },
    },
    workPayload: {
      ok: true,
      result: {
        items: [
          // bot-49 gets activeWorkers=1 -> must rank #3
          { id: "w-49", botName: "bot-49", state: "running" },
        ],
      },
    },
    generatedAt: "2026-12-17T14:10:00.000Z",
    sourceHost: "workstation",
  })

  assert.equal(snapshot.bots.length, 50)
  assert.equal(snapshot.summary.botsTotal, 51)
  assert.equal(snapshot.bots[0].name, "bot-51")
  assert.equal(snapshot.bots[1].name, "bot-50")
  assert.equal(snapshot.bots[2].name, "bot-49")
  // Remaining 47 slots preserve original order: bot-01 .. bot-47 kept, bot-48 dropped
  assert.equal(snapshot.bots[3].name, "bot-01")
  assert.equal(snapshot.bots[49].name, "bot-47")
  assert.equal(snapshot.bots.some((b) => b.name === "bot-48"), false)
})

test("boundary 3: missing, empty, or invalid updatedAt falls back to generatedAt", () => {
  const generatedAt = "2026-12-17T14:30:00.000Z"
  const snapshot = buildOrcaSnapshot({
    botsPayload: { ok: true, result: { bots: [{ name: "ts-bot", agent: "codex", paused: false }] } },
    itemsPayload: {
      ok: true,
      result: {
        items: [
          { uid: "t-1", number: 1, botName: "ts-bot", title: "Missing updatedAt", status: "in_progress" },
          { uid: "t-2", number: 2, botName: "ts-bot", title: "Empty updatedAt", status: "in_progress", updatedAt: "   " },
          { uid: "t-3", number: 3, botName: "ts-bot", title: "Invalid updatedAt", status: "in_progress", updatedAt: "not-a-date" },
          { uid: "t-4", number: 4, botName: "ts-bot", title: "Overflow timestamp", status: "in_progress", updatedAt: 9999999999999999 },
          {
            uid: "t-5",
            number: 5,
            botName: "ts-bot",
            title: "Invalid updatedAt with valid createdAt",
            status: "in_progress",
            updatedAt: "invalid-iso",
            createdAt: "2026-12-17T14:15:00.000Z",
          },
        ],
      },
    },
    generatedAt,
    sourceHost: "workstation",
  })

  const byNum = new Map(snapshot.items.map((item) => [item.number, item]))
  assert.equal(byNum.get(1).updatedAt, generatedAt)
  assert.equal(byNum.get(2).updatedAt, generatedAt)
  assert.equal(byNum.get(3).updatedAt, generatedAt)
  assert.equal(byNum.get(4).updatedAt, generatedAt)
  assert.equal(byNum.get(5).updatedAt, "2026-12-17T14:15:00.000Z")

  for (const item of snapshot.items) {
    assert.match(item.updatedAt, STRICT_ISO_RE)
  }

  // Invalid generatedAt itself still produces a valid ISO8601 fallback
  const badGenSnapshot = buildOrcaSnapshot({
    botsPayload: { ok: true, result: { bots: [] } },
    generatedAt: "not-a-timestamp",
  })
  assert.match(badGenSnapshot.generatedAt, STRICT_ISO_RE)
})

test("boundary 4: whitespace-only, control-only, missing, or secret-only titles never emit empty or unsafe title", () => {
  const snapshot = buildOrcaSnapshot({
    botsPayload: { ok: true, result: { bots: [{ name: "title-bot", agent: "codex", paused: false }] } },
    itemsPayload: {
      ok: true,
      result: {
        items: [
          { uid: "e-1", number: 11, botName: "title-bot", title: "   \t\r\n  ", status: "in_progress", updatedAt: 1765980005000 },
          { uid: "e-2", number: 12, botName: "title-bot", title: "\u0000\u0007\u2028\u2029\uD800", status: "in_progress", updatedAt: 1765980004000 },
          { uid: "e-3", number: 13, botName: "title-bot", title: "", status: "in_progress", updatedAt: 1765980003000 },
          { uid: "e-4", number: 0, botName: "title-bot", title: null, status: "in_progress", updatedAt: 1765980002000 },
          { uid: "e-5", number: 14, botName: "title-bot", title: "Bearer secret-token-999999", status: "in_progress", updatedAt: 1765980001000 },
          { uid: "e-6", number: 15, botName: "title-bot", title: "密钥：super-secret-value", status: "in_progress", updatedAt: 1765980000000 },
        ],
      },
    },
    generatedAt: "2026-12-17T14:40:00.000Z",
    sourceHost: "workstation",
  })

  const byNum = new Map(snapshot.items.map((item) => [item.number, item]))
  assert.equal(byNum.get(11).title, "未命名事项 #11")
  assert.equal(byNum.get(12).title, "未命名事项 #12")
  assert.equal(byNum.get(13).title, "未命名事项 #13")
  assert.equal(byNum.get(0).title, "未命名事项")
  assert.equal(byNum.get(14).title, "[redacted-token]")
  assert.equal(byNum.get(15).title, "[redacted-secret]")

  const serialized = JSON.stringify(snapshot)
  assert.equal(serialized.includes("secret-token-999999"), false)
  assert.equal(serialized.includes("super-secret-value"), false)
  for (const item of snapshot.items) {
    assert.ok(item.title.trim().length > 0)
    assert.ok(item.title.length <= 160)
    assert.equal(FORBIDDEN_CTRL_RE.test(item.title), false)
  }
})

test("boundary 5: enforces UTF-8 serialized payload < 64 KiB even with 100 max-length CJK items and 50 max-length CJK bots", async () => {
  const cjkBotName = "名".repeat(64)
  const cjkTitle = "标".repeat(160)

  // Case A: 1 bot + 100 worst-case CJK items (untrimmed would be ~79 KiB)
  const rawItems = []
  for (let i = 1; i <= 95; i += 1) {
    rawItems.push({
      uid: `cjk-ip-${i}`,
      number: i,
      botName: cjkBotName,
      title: cjkTitle,
      status: "in_progress",
      updatedAt: 1765980000000 + i * 1000,
    })
  }
  for (let i = 1; i <= 5; i += 1) {
    rawItems.push({
      uid: `cjk-ny-${i}`,
      number: 1000 + i,
      botName: cjkBotName,
      title: cjkTitle,
      status: "needs_you",
      updatedAt: 1765970000000 + i * 1000,
    })
  }

  const snapshot = buildOrcaSnapshot({
    botsPayload: {
      ok: true,
      result: {
        bots: [{ name: cjkBotName, agent: "代".repeat(64), paused: false }],
      },
    },
    itemsPayload: { ok: true, result: { items: rawItems } },
    generatedAt: "2026-12-17T14:50:00.000Z",
    sourceHost: "主".repeat(64),
  })

  const byteLength = Buffer.byteLength(JSON.stringify(snapshot), "utf8")
  assert.ok(byteLength <= 60_000, `Expected payload <= 60000 UTF-8 bytes, got ${byteLength}`)
  assert.ok(byteLength < 65_536, `Expected payload < 65536 UTF-8 bytes, got ${byteLength}`)
  assert.ok(snapshot.items.length > 0 && snapshot.items.length < 100, `Expected tail trimming, got ${snapshot.items.length} items`)
  assert.equal(snapshot.summary.itemsOpen, 100)
  assert.equal(snapshot.summary.needsYou, 5)
  assert.equal(snapshot.summary.inProgress, 95)

  // All 5 highest-priority needs_you items must be retained at the front (updatedAt desc)
  assert.deepEqual(
    snapshot.items.slice(0, 5).map((item) => item.number),
    [1005, 1004, 1003, 1002, 1001],
  )
  // Next item must be the newest in_progress (#95); oldest tail item (#1) was trimmed
  assert.equal(snapshot.items[5].number, 95)
  assert.equal(snapshot.items.some((item) => item.number === 1), false)

  // Case B: 50 worst-case CJK bots + 100 worst-case CJK items (~102 KiB untrimmed)
  const heavyBots = Array.from({ length: 50 }, (_, idx) => ({
    name: `${String(idx + 1).padStart(2, "0")}${"名".repeat(62)}`,
    agent: "代".repeat(64),
    paused: false,
  }))
  const heavySnapshot = buildOrcaSnapshot({
    botsPayload: { ok: true, result: { bots: heavyBots } },
    itemsPayload: { ok: true, result: { items: rawItems } },
    generatedAt: "2026-12-17T14:50:00.000Z",
    sourceHost: "主".repeat(64),
  })
  const heavyBytes = Buffer.byteLength(JSON.stringify(heavySnapshot), "utf8")
  assert.equal(heavySnapshot.bots.length, 50)
  assert.ok(heavyBytes <= 60_000, `Expected 50-bot + 100-item CJK payload <= 60000 bytes, got ${heavyBytes}`)
  assert.ok(heavyBytes < 65_536, `Expected 50-bot + 100-item CJK payload < 65536 bytes, got ${heavyBytes}`)

  // Case C: pushOrcaSnapshot also guarantees serialized request body < 64 KiB
  let pushedBody = ""
  await pushOrcaSnapshot(heavySnapshot, {
    env: {
      ORCA_SYNC_TARGET_URL: "http://127.0.0.1:3001/api/orca/snapshot",
      ORCA_SYNC_TOKEN: "test-token-1234567890",
    },
    fetchImpl: async (_url, init) => {
      pushedBody = String(init.body ?? "")
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    },
  })
  assert.ok(Buffer.byteLength(pushedBody, "utf8") < 65_536)
})
