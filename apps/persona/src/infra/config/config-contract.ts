import {
  assertRuntimeConfig,
  loadRuntimeConfig,
  validateRuntimeConfig,
} from "./index.js"

const mockConfig = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  API_PORT: "3100",
  TELEGRAM_TOKEN: "",
  OPENAI_API_KEY: "",
})

assert(mockConfig.llmProvider === "mock", "mock provider should be preserved")
assert(mockConfig.apiPort === 3100, "API_PORT should parse as a number")
assert(mockConfig.apiHost === "127.0.0.1", "API_HOST should default to loopback")
assert(mockConfig.allowedOrigins.includes("http://127.0.0.1:5173"), "Workspace origin should be allowed by default")
assert(mockConfig.timeZone === "Asia/Shanghai", "PERSONA_TIME_ZONE should default to Asia/Shanghai")
assert(mockConfig.dailyNoteDirectory === "persona/daily-notes", "Daily Note directory default mismatch")
assert(mockConfig.analysisModel === "deepseek-chat", "analysis model should fall back to the server model")
assert(mockConfig.obsidianSnapshotDirectory === "persona/snapshots", "Obsidian Snapshot directory default mismatch")
assert(mockConfig.obsidianSnapshotEnabled === false, "Snapshot scheduler should default off without a vault")
assert(mockConfig.obsidianSnapshotTime === "00:15", "Snapshot schedule default mismatch")
assert(mockConfig.dailySummaryEnabled, "Daily Summary scheduler should be enabled by default")
assert(mockConfig.dailySummaryTime === "00:05", "Daily Summary schedule default mismatch")
assert(validateRuntimeConfig(mockConfig).length === 0, "mock config should pass without real keys")
assertRuntimeConfig(mockConfig, { requireLlm: false, requireTelegram: false })

const offline = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  TELEGRAM_TOKEN: "123456:fixture",
  TELEGRAM_ALLOWED_CHAT_IDS: "123456",
  PERSONA_ANALYSIS_ENDPOINT: "https://provider.example/v1/chat/completions",
  PERSONA_ANALYSIS_API_KEY: "fixture-analysis-key",
  OPENAI_API_KEY: "fixture-model-key",
  HERMES_API_ENDPOINT: "http://invalid.example",
  HERMES_API_KEY: "fixture-hermes-api-key",
})
assert(!offline.hermesApiEndpoint && !offline.hermesApiKey, "mock must ignore the Hermes connection")
assert(!offline.analysisEndpoint && !offline.analysisApiKey && !offline.openaiApiKey, "mock must ignore server model connections")
assert(!offline.telegramToken && offline.telegramAllowedChatIds.length === 0, "mock must disable Telegram")
assertRuntimeConfig(offline)

const defaultConfig = loadRuntimeConfig({})
assert(defaultConfig.llmProvider === "deepseek", "missing LLM_PROVIDER should default to deepseek")
assert(defaultConfig.apiPort === 3001, "missing API_PORT should default to 3001")
assert(defaultConfig.telegramAllowedChatIds.length === 0, "Telegram allowlist should default to empty")
assert(defaultConfig.telegramIngressMode === "persona", "Telegram ingress should preserve Grammy mode by default")

const badProvider = loadRuntimeConfig({ LLM_PROVIDER: "unknown", API_PORT: "3001" })
assert(
  validateRuntimeConfig(badProvider).some((error) => error.includes("LLM_PROVIDER")),
  "unknown provider should fail validation",
)

const badPort = loadRuntimeConfig({ LLM_PROVIDER: "mock", API_PORT: "abc" })
assert(
  validateRuntimeConfig(badPort).some((error) => error.includes("API_PORT")),
  "invalid API_PORT should fail validation",
)

const missingDeepseekKey = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  OPENAI_API_KEY: "sk-your_deepseek_key_here",
})
assert(
  validateRuntimeConfig(missingDeepseekKey, { requireLlm: true }).some((error) => error.includes("OPENAI_API_KEY")),
  "real DeepSeek mode should reject empty or placeholder API key",
)

const legacyPlaceholderDeepseekKey = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  OPENAI_API_KEY: "sk-your_key_here",
})
assert(
  validateRuntimeConfig(legacyPlaceholderDeepseekKey, { requireLlm: true }).some((error) => error.includes("OPENAI_API_KEY")),
  "real DeepSeek mode should reject legacy placeholder API key",
)

const missingTelegramToken = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  TELEGRAM_TOKEN: "your_bot_token_here",
})
assert(
  validateRuntimeConfig(missingTelegramToken, { requireTelegram: true }).some((error) => error.includes("TELEGRAM_TOKEN")),
  "Telegram startup should reject empty or placeholder token",
)

const missingTelegramAllowlist = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  TELEGRAM_TOKEN: "123456:realistic-test-token",
})
assert(
  validateRuntimeConfig(missingTelegramAllowlist, { requireTelegram: true })
    .some((error) => error.includes("TELEGRAM_ALLOWED_CHAT_IDS")),
  "Telegram startup should reject an empty chat allowlist",
)

const telegramConfig = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  TELEGRAM_TOKEN: "123456:realistic-test-token",
  TELEGRAM_ALLOWED_CHAT_IDS: "12345, -98765,12345",
})
assert(telegramConfig.telegramAllowedChatIds.length === 2, "Telegram allowlist should parse and deduplicate IDs")
assert(
  validateRuntimeConfig(telegramConfig, { requireTelegram: true }).length === 0,
  "Telegram startup should accept a valid token and chat allowlist",
)

const hermes = loadRuntimeConfig({ LLM_PROVIDER: "hermes", HERMES_API_KEY: "fixture-hermes-api-key", HERMES_MODEL: "test-hermes" })
assertRuntimeConfig(hermes, { requireLlm: true })
assert(hermes.analysisModel === "test-hermes", "server analysis must follow the active Hermes model")
for (const hermesApiEndpoint of ["https://provider.example/v1/chat/completions", "http://hermes-agent:8642/v1/chat/completions"]) {
  assertRuntimeConfig({ ...hermes, hermesApiEndpoint })
}
for (const hermesApiEndpoint of [
  "invalid", "http://external.example", "ftp://hermes-agent", "https://u:p@example.org", "https://example.org/?key=bad", "https://example.org/#bad",
]) {
  assert(validateRuntimeConfig({ ...hermes, hermesApiEndpoint }).some(error => error.includes("HERMES_API_ENDPOINT")),
    "invalid Hermes endpoint should fail validation")
}
for (const hermesApiKey of ["", "too-short", "replace-with-a-random-secret", "invalid key with spaces"]) {
  assert(validateRuntimeConfig({ ...hermes, hermesApiKey }).some(error => error.includes("HERMES_API_KEY")),
    "unsafe Hermes keys should fail validation")
}

const hermesGatewayConfig = loadRuntimeConfig({
  LLM_PROVIDER: "hermes",
  TELEGRAM_INGRESS_MODE: "hermes_gateway",
  TELEGRAM_ALLOWED_CHAT_IDS: "12345,-98765",
  HERMES_API_KEY: "a-random-hermes-api-key-with-32-characters",
})
assert(
  validateRuntimeConfig(hermesGatewayConfig).some((error) => error.includes("Hermes Gateway admission hooks fail open")),
  "Hermes Gateway mode must be rejected while its admission hook can bypass Persona Event provenance",
)

const invalidTelegramAllowlist = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  TELEGRAM_ALLOWED_CHAT_IDS: "not-a-chat-id",
})
assert(
  validateRuntimeConfig(invalidTelegramAllowlist).some((error) => error.includes("TELEGRAM_ALLOWED_CHAT_IDS")),
  "invalid Telegram chat IDs should fail validation",
)

const invalidOrigin = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  API_PORT: "3001",
  PERSONA_ALLOWED_ORIGINS: "https://trusted.example/path",
})
assert(
  validateRuntimeConfig(invalidOrigin).some((error) => error.includes("PERSONA_ALLOWED_ORIGINS")),
  "allowed origins should reject paths",
)

const genericAnalysis = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  PERSONA_ANALYSIS_ENDPOINT: "https://provider.example/v1/chat/completions",
  PERSONA_ANALYSIS_MODEL: "portable-model",
  PERSONA_ANALYSIS_API_KEY: "server-analysis-key",
})
assert(genericAnalysis.analysisModel === "portable-model", "dedicated analysis model should be configurable")
assert(validateRuntimeConfig(genericAnalysis).length === 0, "generic HTTPS analysis provider should be accepted")

const insecureAnalysis = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  PERSONA_ANALYSIS_ENDPOINT: "http://provider.example/v1/chat/completions",
  PERSONA_ANALYSIS_API_KEY: "server-analysis-key",
})
assert(
  validateRuntimeConfig(insecureAnalysis).some((error) => error.includes("PERSONA_ANALYSIS_ENDPOINT")),
  "remote analysis endpoint must require HTTPS",
)

const missingAnalysisKey = loadRuntimeConfig({
  LLM_PROVIDER: "deepseek",
  API_PORT: "3001",
  OPENAI_API_KEY: "",
  PERSONA_ANALYSIS_ENDPOINT: "https://provider.example/v1/chat/completions",
})
assert(
  validateRuntimeConfig(missingAnalysisKey).some((error) => error.includes("PERSONA_ANALYSIS_API_KEY")),
  "remote analysis endpoint must require a server-side key",
)

const invalidTimeZone = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  API_PORT: "3001",
  PERSONA_TIME_ZONE: "Mars/Olympus_Mons",
})
assert(
  validateRuntimeConfig(invalidTimeZone).some((error) => error.includes("PERSONA_TIME_ZONE")),
  "invalid IANA time zones should fail validation",
)

for (const invalidDirectory of ["../outside", "/absolute", "C:\\absolute", "persona/./daily-notes", "persona/bad:name"]) {
  const invalidDailyNoteDirectory = loadRuntimeConfig({
    LLM_PROVIDER: "mock",
    API_PORT: "3001",
    PERSONA_DAILY_NOTE_DIR: invalidDirectory,
  })
  assert(
    validateRuntimeConfig(invalidDailyNoteDirectory).some((error) => error.includes("PERSONA_DAILY_NOTE_DIR")),
    `invalid Daily Note directory should fail validation: ${invalidDirectory}`,
  )
}

for (const invalidDirectory of ["../outside", "/absolute", "C:\\absolute", "persona/./snapshots", "persona/bad:name"]) {
  const invalidSnapshotDirectory = loadRuntimeConfig({
    LLM_PROVIDER: "mock",
    API_PORT: "3001",
    PERSONA_OBSIDIAN_SNAPSHOT_DIR: invalidDirectory,
  })
  assert(
    validateRuntimeConfig(invalidSnapshotDirectory)
      .some((error) => error.includes("PERSONA_OBSIDIAN_SNAPSHOT_DIR")),
    `invalid Obsidian Snapshot directory should fail validation: ${invalidDirectory}`,
  )
}

const configuredSnapshot = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  OBSIDIAN_VAULT_PATH: "C:\\example-vault",
  PERSONA_OBSIDIAN_SNAPSHOT_TIME: "23:50",
})
assert(configuredSnapshot.obsidianSnapshotEnabled === true, "configured vault should enable Snapshot scheduling")
assert(configuredSnapshot.obsidianSnapshotTime === "23:50", "Snapshot schedule should preserve valid time")

const disabledSnapshot = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  OBSIDIAN_VAULT_PATH: "C:\\example-vault",
  PERSONA_OBSIDIAN_SNAPSHOT_ENABLED: "false",
})
assert(disabledSnapshot.obsidianSnapshotEnabled === false, "Snapshot scheduler should accept explicit false")

const invalidSnapshotEnabled = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  PERSONA_OBSIDIAN_SNAPSHOT_ENABLED: "sometimes",
})
assert(
  validateRuntimeConfig(invalidSnapshotEnabled)
    .some((error) => error.includes("PERSONA_OBSIDIAN_SNAPSHOT_ENABLED")),
  "invalid Snapshot enabled flag should fail validation",
)

const missingSnapshotVault = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  PERSONA_OBSIDIAN_SNAPSHOT_ENABLED: "true",
})
assert(
  validateRuntimeConfig(missingSnapshotVault).some((error) => error.includes("OBSIDIAN_VAULT_PATH")),
  "enabled Snapshot scheduler should require an Obsidian vault",
)

for (const invalidTime of ["24:00", "9:30", "12:60", "noon"]) {
  const invalidSnapshotTime = loadRuntimeConfig({
    LLM_PROVIDER: "mock",
    PERSONA_OBSIDIAN_SNAPSHOT_TIME: invalidTime,
  })
  assert(
    validateRuntimeConfig(invalidSnapshotTime).some((error) => error.includes("PERSONA_OBSIDIAN_SNAPSHOT_TIME")),
    `invalid Snapshot time should fail validation: ${invalidTime}`,
  )
}

const disabledDailySummary = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  PERSONA_DAILY_SUMMARY_ENABLED: "false",
  PERSONA_DAILY_SUMMARY_TIME: "23:45",
})
assert(!disabledDailySummary.dailySummaryEnabled, "Daily Summary scheduler should accept false")
assert(disabledDailySummary.dailySummaryTime === "23:45", "Daily Summary schedule should preserve valid time")

for (const invalidTime of ["24:00", "9:30", "12:60", "noon"]) {
  const invalidDailySummaryTime = loadRuntimeConfig({
    LLM_PROVIDER: "mock",
    PERSONA_DAILY_SUMMARY_TIME: invalidTime,
  })
  assert(
    validateRuntimeConfig(invalidDailySummaryTime).some((error) => error.includes("PERSONA_DAILY_SUMMARY_TIME")),
    `invalid Daily Summary time should fail validation: ${invalidTime}`,
  )
}

const invalidDailySummaryEnabled = loadRuntimeConfig({
  LLM_PROVIDER: "mock",
  PERSONA_DAILY_SUMMARY_ENABLED: "sometimes",
})
assert(
  validateRuntimeConfig(invalidDailySummaryEnabled).some((error) => error.includes("PERSONA_DAILY_SUMMARY_ENABLED")),
  "invalid Daily Summary enabled flag should fail validation",
)

console.log("infra config contract ok")

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
