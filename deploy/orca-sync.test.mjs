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
