import "dotenv/config"

export type LlmProvider = "deepseek" | "hermes" | "mock"

export interface RuntimeConfig {
  telegramToken: string
  telegramAllowedChatIds: number[]
  telegramIngressMode: string
  openaiApiKey: string
  llmProvider: string
  llmModel: string
  hermesApiEndpoint: string
  hermesApiKey: string
  hermesModel: string
  companionEndpoint: string
  analysisEndpoint: string
  analysisFallbackKey?: string
  analysisApiKey: string
  analysisModel: string
  memoryContextMaxChars: number
  apiPort: number
  apiHost: string
  allowedOrigins: string[]
  orcaSyncToken: string
  orcaSnapshotStaleSeconds: number
  timeZone: string
  obsidianVaultPath: string
  dailyNoteDirectory: string
  obsidianSnapshotDirectory: string
  obsidianSnapshotEnabled: boolean | null
  obsidianSnapshotTime: string
  dailySummaryEnabled: boolean | null
  dailySummaryTime: string
}

export interface RuntimeConfigValidationOptions {
  requireLlm?: boolean
  requireTelegram?: boolean
  allowClearedLlm?: boolean
}

function optional(key: string): string {
  return process.env[key]?.trim() || ""
}

export function loadRuntimeConfig(env: NodeJS.ProcessEnv = process.env): RuntimeConfig {
  const obsidianVaultPath = env.OBSIDIAN_VAULT_PATH?.trim() || ""
  const llmProvider = env.LLM_PROVIDER?.trim() || "deepseek"
  const mock = llmProvider === "mock"
  const llmModel = env.LLM_MODEL?.trim() || "deepseek-chat"
  const hermesModel = env.HERMES_MODEL?.trim() || "hermes-agent"
  const analysisEndpoint = mock ? "" : env.PERSONA_ANALYSIS_ENDPOINT?.trim() || ""
  return {
    telegramToken: mock ? "" : env.TELEGRAM_TOKEN?.trim() || "",
    telegramAllowedChatIds: mock ? [] : parseNumberList(env.TELEGRAM_ALLOWED_CHAT_IDS),
    telegramIngressMode: env.TELEGRAM_INGRESS_MODE?.trim() || "persona",
    openaiApiKey: mock ? "" : env.OPENAI_API_KEY?.trim() || "",
    llmProvider,
    llmModel,
    hermesApiEndpoint: mock ? "" : env.HERMES_API_ENDPOINT?.trim() || "http://127.0.0.1:8642/v1/chat/completions",
    hermesApiKey: mock ? "" : env.HERMES_API_KEY?.trim() || "",
    hermesModel,
    companionEndpoint: llmProvider === "deepseek" ? env.PERSONA_COMPANION_ENDPOINT?.trim() || "" : "",
    analysisEndpoint,
    memoryContextMaxChars: /^\d{1,6}$/.test(env.PERSONA_MEMORY_CONTEXT_MAX_CHARS?.trim() ?? "")
      ? Number(env.PERSONA_MEMORY_CONTEXT_MAX_CHARS) : 6000,
    analysisApiKey: mock ? "" : env.PERSONA_ANALYSIS_API_KEY?.trim() || "",
    analysisModel: env.PERSONA_ANALYSIS_MODEL?.trim()
      || (llmProvider === "hermes" && !analysisEndpoint ? hermesModel : llmModel),
    apiPort: Number(env.API_PORT || 3001),
    apiHost: env.API_HOST?.trim() || "127.0.0.1",
    allowedOrigins: parseTextList(env.PERSONA_ALLOWED_ORIGINS, [
      "http://127.0.0.1:5173",
      "http://127.0.0.1:5174",
    ]),
    orcaSyncToken: parseOrcaSyncToken(env.ORCA_SYNC_TOKEN),
    orcaSnapshotStaleSeconds: parseOrcaStaleSeconds(env.ORCA_SNAPSHOT_STALE_SECONDS),
    timeZone: env.PERSONA_TIME_ZONE?.trim() || "Asia/Shanghai",
    obsidianVaultPath,
    dailyNoteDirectory: env.PERSONA_DAILY_NOTE_DIR?.trim() || "persona/daily-notes",
    obsidianSnapshotDirectory: env.PERSONA_OBSIDIAN_SNAPSHOT_DIR?.trim() || "persona/snapshots",
    obsidianSnapshotEnabled: parseBoolean(
      env.PERSONA_OBSIDIAN_SNAPSHOT_ENABLED,
      Boolean(obsidianVaultPath),
    ),
    obsidianSnapshotTime: env.PERSONA_OBSIDIAN_SNAPSHOT_TIME?.trim() || "00:15",
    dailySummaryEnabled: parseBoolean(env.PERSONA_DAILY_SUMMARY_ENABLED, true),
    dailySummaryTime: env.PERSONA_DAILY_SUMMARY_TIME?.trim() || "00:05",
  }
}

export function validateRuntimeConfig(
  runtimeConfig: RuntimeConfig,
  options: RuntimeConfigValidationOptions = {},
): string[] {
  const errors: string[] = []

  if (!isSupportedProvider(runtimeConfig.llmProvider)) {
    errors.push(`LLM_PROVIDER must be one of: deepseek, hermes, mock. Current: ${runtimeConfig.llmProvider || "(empty)"}`)
  }

  if (runtimeConfig.telegramIngressMode !== "persona") {
    errors.push("TELEGRAM_INGRESS_MODE must be persona; Hermes Gateway admission hooks fail open and cannot preserve Persona Event provenance.")
  }

  if (!Number.isInteger(runtimeConfig.apiPort) || runtimeConfig.apiPort < 1 || runtimeConfig.apiPort > 65535) {
    errors.push(`API_PORT must be an integer between 1 and 65535. Current: ${String(runtimeConfig.apiPort)}`)
  }

  if (!/^[A-Za-z0-9.:[\]-]+$/.test(runtimeConfig.apiHost)) {
    errors.push(`API_HOST must be a hostname or IP address. Current: ${runtimeConfig.apiHost || "(empty)"}`)
  }

  const invalidOrigin = runtimeConfig.allowedOrigins.find((origin) => !isHttpOrigin(origin))
  if (invalidOrigin) {
    errors.push(`PERSONA_ALLOWED_ORIGINS contains an invalid HTTP(S) origin: ${invalidOrigin}`)
  }

  if (runtimeConfig.companionEndpoint) {
    const error = validateProviderEndpoint(runtimeConfig.companionEndpoint)
    if (error) errors.push(`PERSONA_COMPANION_ENDPOINT ${error}`)
  }

  if (runtimeConfig.analysisEndpoint) {
    const endpointError = validateProviderEndpoint(runtimeConfig.analysisEndpoint)
    if (endpointError) errors.push(`PERSONA_ANALYSIS_ENDPOINT ${endpointError}`)
    if (!isLocalHttpEndpoint(runtimeConfig.analysisEndpoint)
      && isPlaceholderOrEmpty(runtimeConfig.analysisApiKey)
      && isPlaceholderOrEmpty(runtimeConfig.analysisFallbackKey ?? runtimeConfig.openaiApiKey)) {
      errors.push("PERSONA_ANALYSIS_API_KEY or OPENAI_API_KEY is required for a remote analysis endpoint.")
    }
  }

  if (runtimeConfig.llmProvider === "hermes") {
    const endpointError = validateHermesEndpoint(runtimeConfig.hermesApiEndpoint)
    if (endpointError) errors.push(`HERMES_API_ENDPOINT ${endpointError}`)
    if (!options.allowClearedLlm || runtimeConfig.hermesApiKey) {
      if (isPlaceholderOrEmpty(runtimeConfig.hermesApiKey) || /replace|placeholder|change-?me/i.test(runtimeConfig.hermesApiKey)) {
        errors.push("HERMES_API_KEY is required when LLM_PROVIDER=hermes.")
      } else if (!/^[\x21-\x7E]{16,}$/.test(runtimeConfig.hermesApiKey)) {
        errors.push("HERMES_API_KEY must have at least 16 printable ASCII characters without whitespace.")
      }
    }
    if (!runtimeConfig.hermesModel) errors.push("HERMES_MODEL must not be empty.")
  }

  if (!isValidTimeZone(runtimeConfig.timeZone)) {
    errors.push(`PERSONA_TIME_ZONE must be a valid IANA time zone. Current: ${runtimeConfig.timeZone || "(empty)"}`)
  }

  if (!isSafeRelativeDirectory(runtimeConfig.dailyNoteDirectory)) {
    errors.push("PERSONA_DAILY_NOTE_DIR must be a relative directory without '.' or '..' segments.")
  }

  if (!isSafeRelativeDirectory(runtimeConfig.obsidianSnapshotDirectory)) {
    errors.push("PERSONA_OBSIDIAN_SNAPSHOT_DIR must be a relative directory without '.' or '..' segments.")
  }

  if (runtimeConfig.obsidianSnapshotEnabled === null) {
    errors.push("PERSONA_OBSIDIAN_SNAPSHOT_ENABLED must be true or false.")
  }

  if (runtimeConfig.obsidianSnapshotEnabled === true && !runtimeConfig.obsidianVaultPath) {
    errors.push("OBSIDIAN_VAULT_PATH is required when PERSONA_OBSIDIAN_SNAPSHOT_ENABLED is true.")
  }

  if (!isLocalTime(runtimeConfig.obsidianSnapshotTime)) {
    errors.push("PERSONA_OBSIDIAN_SNAPSHOT_TIME must use 24-hour HH:mm format.")
  }

  if (!isLocalTime(runtimeConfig.dailySummaryTime)) {
    errors.push("PERSONA_DAILY_SUMMARY_TIME must use 24-hour HH:mm format.")
  }

  if (runtimeConfig.dailySummaryEnabled === null) {
    errors.push("PERSONA_DAILY_SUMMARY_ENABLED must be true or false.")
  }

  if (options.requireLlm && runtimeConfig.llmProvider === "deepseek" && isPlaceholderOrEmpty(runtimeConfig.openaiApiKey)) {
    errors.push("OPENAI_API_KEY is required for real DeepSeek mode. Use LLM_PROVIDER=mock for no-network local demos.")
  }

  if (options.requireTelegram && isPlaceholderOrEmpty(runtimeConfig.telegramToken)) {
    errors.push("TELEGRAM_TOKEN is required when Telegram startup is enabled.")
  }

  if (runtimeConfig.telegramAllowedChatIds.some((id) => !Number.isSafeInteger(id) || id === 0)) {
    errors.push("TELEGRAM_ALLOWED_CHAT_IDS must contain non-zero safe integers separated by commas.")
  }

  if (options.requireTelegram && runtimeConfig.telegramAllowedChatIds.length === 0) {
    errors.push("TELEGRAM_ALLOWED_CHAT_IDS must contain at least one trusted chat when Telegram startup is enabled.")
  }

  return errors
}

export function assertRuntimeConfig(
  runtimeConfig: RuntimeConfig,
  options: RuntimeConfigValidationOptions = {},
): void {
  const errors = validateRuntimeConfig(runtimeConfig, options)
  if (errors.length > 0) {
    throw new Error(`Invalid Persona runtime configuration:\n- ${errors.join("\n- ")}`)
  }
}

export function isSupportedProvider(provider: string): provider is LlmProvider {
  return provider === "deepseek" || provider === "hermes" || provider === "mock"
}

export function isPlaceholderOrEmpty(value: string): boolean {
  const normalized = value.trim().toLowerCase()
  return (
    !normalized ||
    normalized === "your_bot_token_here" ||
    normalized === "sk-your_key_here" ||
    normalized === "sk-your_deepseek_key_here" ||
    normalized === "your_key_here"
  )
}

export function parseOrcaSyncToken(value = ""): string {
  if (Buffer.byteLength(value, "utf8") < 16 || /[\s\p{Cc}]/u.test(value)) return ""
  const placeholder = /placeholder|change[-_]?me|replace[-_]|(?:^|[-_])(?:your|example)[-_]|token[-_]here$|^<.*>$/i
  return isPlaceholderOrEmpty(value) || placeholder.test(value) ? "" : value
}

export function validateOrcaSyncToken(value: string): boolean {
  return Boolean(parseOrcaSyncToken(value))
}

function parseOrcaStaleSeconds(value = ""): number {
  const seconds = Number(value)
  return /^[1-9]\d*$/.test(value) && Number.isSafeInteger(seconds * 1000) ? seconds : 900
}

function parseNumberList(value: string | undefined): number[] {
  return parseTextList(value).map((item) => Number(item))
}

function parseTextList(value: string | undefined, fallback: string[] = []): string[] {
  if (value === undefined || value.trim() === "") return [...fallback]
  return [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))]
}

function isHttpOrigin(value: string): boolean {
  try {
    const parsed = new URL(value)
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin === value
  } catch {
    return false
  }
}

export function validateProviderEndpoint(value: string): string | undefined {
  try {
    const parsed = new URL(value)
    if (parsed.username || parsed.password) return "must not include credentials."
    if (parsed.protocol === "https:" || isLocalHttpEndpoint(value)) return undefined
    return "must use HTTPS, except for localhost."
  } catch {
    return "must be a valid URL."
  }
}

export function validateHermesEndpoint(value: string): string | undefined {
  try {
    const parsed = new URL(value)
    if (parsed.username || parsed.password) return "must not include credentials."
    if (parsed.search || parsed.hash) return "must not include a query string or fragment."
    if (parsed.protocol === "https:" || isLocalHttpEndpoint(value) || (parsed.protocol === "http:" && parsed.hostname === "hermes-agent")) return undefined
    return "must use HTTPS, except for localhost or the private Hermes Compose service."
  } catch {
    return "must be a valid URL."
  }
}

function isLocalHttpEndpoint(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === "http:"
      && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]")
  } catch {
    return false
  }
}

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format()
    return true
  } catch {
    return false
  }
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean | null {
  if (value === undefined || value.trim() === "") return fallback
  const normalized = value.trim().toLowerCase()
  if (["true", "1", "yes", "on"].includes(normalized)) return true
  if (["false", "0", "no", "off"].includes(normalized)) return false
  return null
}

function isSafeRelativeDirectory(value: string): boolean {
  if (!value || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("/") || value.startsWith("\\")) return false
  const segments = value.split(/[\\/]+/)
  return segments.length > 0 && segments.every((segment) => (
    segment.length > 0 &&
    segment !== "." &&
    segment !== ".." &&
    !/[<>:"|?*\0]/.test(segment)
  ))
}

function isLocalTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  return Boolean(match && Number(match[1]) <= 23 && Number(match[2]) <= 59)
}

export const config = loadRuntimeConfig()
