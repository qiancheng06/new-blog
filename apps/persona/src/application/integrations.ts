import { createHash } from "node:crypto"
import { z } from "zod"
import { config, isPlaceholderOrEmpty, parseOrcaSyncToken, validateHermesEndpoint, validateOrcaSyncToken, validateProviderEndpoint } from "../infra/config/index.js"
import { API_URL } from "../infra/llm/deepseek.js"
import { queryOne, run } from "../infra/db/pool.js"
import { unsafeDisplayText } from "../domain/event/visibility.js"
import { containsBotCredential } from "./bot-credentials.js"
import { maimemoSecrets, settings } from "../domain/study/maimemo.js"
import { patch, persist, saved, SettingsError, sources } from "./runtime-settings.js"
import { getTelegramRuntimeStatus, publicModel } from "./runtime-health.js"

export { validateOrcaSyncToken }

const ORCA_SYNC_TOKEN_REQUIRED_MESSAGE = "启用 Orca 协同前请先配置至少 16 字节的 syncToken。"

const secret = z.string().trim().min(1).max(4096).refine(s => !/[*•…\s]/.test(s) && !isPlaceholderOrEmpty(s))
const orca = z.strictObject({
  enabled: z.boolean(), staleAfterSeconds: z.int().min(1).max(9007199254740),
  syncToken: secret.refine(validateOrcaSyncToken).nullable(),
}).partial()
const telegram = z.strictObject({
  enabled: z.boolean(), botToken: secret.regex(/^\d+:[A-Za-z0-9_-]+$/).nullable(),
  allowedChatIds: z.array(z.int().refine(n => n !== 0)).max(500).nullable(),
}).partial()
const llm = z.strictObject({
  model: z.string().regex(/^[a-z][a-z0-9_.-]{0,63}$/i).refine(s => !/^(sk-|bearer|token|api[_-]?key)/i.test(s)),
  baseUrl: z.string().url().max(2048),
  apiKey: secret.regex(/^[!-~]+$/).nullable(),
}).partial()
const mask = (value: string) => value ? "********" : null
const initial = { ...config }
const hermes = initial.llmProvider === "hermes"
const llmScope = "llm." + initial.llmProvider
const defaultUrl = hermes ? initial.hermesApiEndpoint : initial.companionEndpoint || API_URL
const defaultKey = hermes ? initial.hermesApiKey : initial.openaiApiKey
const endpoint = () => hermes ? config.hermesApiEndpoint : config.companionEndpoint || API_URL
const key = () => hermes ? config.hermesApiKey : config.openaiApiKey

export function privateText(s: string) {
  return unsafeDisplayText(s) || containsBotCredential(s) ||
    [...maimemoSecrets(), initial.telegramToken, initial.orcaSyncToken, defaultKey, ...config.telegramAllowedChatIds.map(String)]
      .some(value => value && s.includes(value))
}

export function checkCredential(value: string | null | undefined, current: string) {
  if (!value) return
  const hash = createHash("sha256").update(value).digest("hex")
  if (containsBotCredential(value) || queryOne("SELECT 1 FROM mobile_access_tokens WHERE token_hash=? UNION ALL SELECT 1 FROM mobile_refresh_tokens WHERE token_hash=?", [hash, hash]) ||
    (value !== current && [config.telegramToken, config.orcaSyncToken, config.analysisApiKey, config.hermesApiKey,
      config.openaiApiKey, ...maimemoSecrets(), initial.telegramToken, initial.orcaSyncToken, defaultKey].includes(value))) {
    throw new SettingsError()
  }
}

function permitted(url: string) {
  if (hermes ? validateHermesEndpoint(url) : validateProviderEndpoint(url)) return false
  if (url === defaultUrl) return true
  const allow = process.env.PERSONA_LLM_ALLOWED_ENDPOINTS?.split(",").map(v => v.trim()) ?? []
  return allow.includes(url) && !/[?#\\]/.test(url)
}

function applyLlm(values: z.infer<typeof llm>) {
  const url = values.baseUrl ?? defaultUrl
  const apiKey = values.apiKey === undefined && url === defaultUrl ? defaultKey : values.apiKey ?? ""
  // Never send saved credentials after the operator withdraws endpoint authorization.
  const activeKey = permitted(url) ? apiKey : ""
  if (hermes) {
    config.hermesApiEndpoint = permitted(url) ? url : defaultUrl
    config.hermesApiKey = activeKey
    config.hermesModel = values.model ?? initial.hermesModel
  } else {
    config.companionEndpoint = permitted(url) ? url : initial.companionEndpoint
    config.analysisFallbackKey = url === API_URL && !config.analysisEndpoint ? activeKey : initial.openaiApiKey
    config.openaiApiKey = activeKey
    config.llmModel = values.model ?? initial.llmModel
  }
}

type StoredOrca = {
  enabled?: boolean
  staleAfterSeconds?: number
  syncToken?: string | null
}

type EffectiveOrcaState = {
  token: string
  configured: boolean
  enabled: boolean
  staleAfterSeconds: number
  source: {
    enabled: "db" | "env"
    staleAfterSeconds: "db" | "env"
    syncToken: "db" | "env" | "none"
  }
  hasRow: boolean
  hasDbTokenKey: boolean
  hasDbEnabledKey: boolean
  hasDbStaleKey: boolean
  rawEnabled?: boolean
  needsLegacyCleanup: boolean
}

function readRawOrca(): { raw: Record<string, unknown>; hasRow: boolean; invalidJson: boolean } {
  const row = queryOne<{ overrides: string }>("SELECT overrides FROM runtime_settings WHERE scope='orca'")
  if (!row) return { raw: {}, hasRow: false, invalidJson: false }
  try {
    const parsed = JSON.parse(row.overrides)
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { raw: parsed as Record<string, unknown>, hasRow: true, invalidJson: false }
    }
  } catch { /* Treat corrupted legacy rows safely without crashing reads. */ }
  return { raw: {}, hasRow: true, invalidJson: true }
}

function isValidStaleSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 9007199254740
}

function resolveEffectiveOrca(envFallback = config.orcaSyncToken, staleFallback = config.orcaSnapshotStaleSeconds): EffectiveOrcaState {
  const { raw, hasRow, invalidJson } = readRawOrca()
  const hasDbTokenKey = Object.hasOwn(raw, "syncToken")
  let token = ""
  let tokenSource: "db" | "env" | "none" = "none"
  let invalidDbToken = false
  if (hasDbTokenKey) {
    if (typeof raw.syncToken === "string") {
      const trimmed = raw.syncToken.trim()
      const parsed = trimmed ? parseOrcaSyncToken(trimmed) : ""
      if (parsed) {
        token = parsed
        tokenSource = "db"
      } else {
        invalidDbToken = true
      }
    } else if (raw.syncToken !== null) {
      invalidDbToken = true
    }
  } else {
    const envToken = parseOrcaSyncToken(envFallback)
    if (envToken) {
      token = envToken
      tokenSource = "env"
    }
  }

  const hasDbStaleKey = Object.hasOwn(raw, "staleAfterSeconds") && isValidStaleSeconds(raw.staleAfterSeconds)
  const invalidDbStale = Object.hasOwn(raw, "staleAfterSeconds") && !hasDbStaleKey
  const staleAfterSeconds = hasDbStaleKey ? (raw.staleAfterSeconds as number) : staleFallback
  const staleSource: "db" | "env" = hasDbStaleKey ? "db" : "env"

  const configured = token.length > 0
  const hasDbEnabledKey = Object.hasOwn(raw, "enabled") && typeof raw.enabled === "boolean"
  const invalidDbEnabled = Object.hasOwn(raw, "enabled") && !hasDbEnabledKey
  const rawEnabled = hasDbEnabledKey ? (raw.enabled as boolean) : undefined
  const orphanEnabled = !configured && rawEnabled === true

  let enabled: boolean
  let enabledSource: "db" | "env"
  if (!configured) {
    enabled = false
    enabledSource = hasDbEnabledKey && rawEnabled === false ? "db" : "env"
  } else if (hasDbEnabledKey) {
    enabled = rawEnabled as boolean
    enabledSource = "db"
  } else {
    enabled = true
    enabledSource = "env"
  }

  return {
    token,
    configured,
    enabled,
    staleAfterSeconds,
    source: {
      enabled: enabledSource,
      staleAfterSeconds: staleSource,
      syncToken: tokenSource,
    },
    hasRow,
    hasDbTokenKey,
    hasDbEnabledKey,
    hasDbStaleKey,
    rawEnabled,
    needsLegacyCleanup: hasRow && (invalidJson || invalidDbToken || invalidDbStale || invalidDbEnabled || orphanEnabled),
  }
}

function buildSanitizedStoredOrca(state: EffectiveOrcaState): StoredOrca {
  const cleaned: StoredOrca = {}
  if (state.hasDbStaleKey) cleaned.staleAfterSeconds = state.staleAfterSeconds
  if (state.hasDbTokenKey) cleaned.syncToken = state.source.syncToken === "db" ? state.token : null
  if (state.hasDbEnabledKey) cleaned.enabled = state.configured ? Boolean(state.rawEnabled) : false
  return cleaned
}

function applyMessaging() {
  const effective = resolveEffectiveOrca(initial.orcaSyncToken, initial.orcaSnapshotStaleSeconds)
  config.orcaSyncToken = effective.token
  config.orcaSnapshotStaleSeconds = effective.staleAfterSeconds
  if (effective.needsLegacyCleanup) {
    run("UPDATE runtime_settings SET overrides=? WHERE scope='orca'", [JSON.stringify(buildSanitizedStoredOrca(effective))])
  }
  const t = saved("telegram", telegram)
  config.telegramToken = t.botToken === undefined ? initial.telegramToken : t.botToken ?? ""
  config.telegramAllowedChatIds = t.allowedChatIds === undefined ? initial.telegramAllowedChatIds : t.allowedChatIds ?? []
}

export function loadIntegrations() {
  applyMessaging()
  const values = saved(llmScope, llm)
  applyLlm(values)
  return { clearedLlm: values.apiKey === null || (!!values.baseUrl && !permitted(values.baseUrl)) }
}

export function effectiveOrcaSyncToken(): string {
  return resolveEffectiveOrca().token
}

export function orcaConfig() {
  const state = resolveEffectiveOrca()
  return {
    configured: state.configured,
    enabled: state.enabled,
    staleAfterSeconds: state.staleAfterSeconds,
    maskedToken: mask(state.token),
    source: state.source,
  }
}

let reconnect: (() => Promise<void>) | undefined
export function setTelegramReconnect(handler?: () => Promise<void>) { reconnect = handler }

export function telegramConfig() {
  const values = saved("telegram", telegram)
  const configured = !!config.telegramToken && !!config.telegramAllowedChatIds.length
  const enabled = values.enabled ?? !!config.telegramToken
  const status = getTelegramRuntimeStatus()
  const requiresRestart = enabled && configured && !reconnect && config.llmProvider !== "mock"
  return { enabled, configured, status, maskedToken: mask(config.telegramToken),
    maskedChatIds: config.telegramAllowedChatIds.map(() => "********"), requiresRestart,
    note: !enabled ? "disabled" : !configured ? "credentials_required" : config.llmProvider === "mock" ? "mock"
      : requiresRestart ? "start_persona_runtime" : status,
    source: sources(telegram.shape, values) }
}

export function llmConfig() {
  const values = saved(llmScope, llm)
  const model = publicModel(config.llmProvider)
  const url = endpoint()
  const visible = /^https?:\/\/[a-z\d.:\[\]-]+(?:\/v1)?(?:\/chat\/completions)?\/?$/i.test(url) && !privateText(url)
  return { provider: config.llmProvider, model: model && !privateText(model) ? model : null,
    baseUrl: config.llmProvider === "mock" || !visible ? null : url,
    configured: !!key(), maskedApiKey: mask(key()), source: sources(llm.shape, values) }
}

export async function updateIntegration(name: string, input: unknown) {
  if (name === "orca") {
    const delta = patch(orca, input)
    const current = resolveEffectiveOrca()
    checkCredential(delta.syncToken, current.token)
    const next: StoredOrca = { ...buildSanitizedStoredOrca(current), ...delta }
    const nextToken = Object.hasOwn(next, "syncToken")
      ? (typeof next.syncToken === "string" ? parseOrcaSyncToken(next.syncToken) : "")
      : current.token
    const nextConfigured = nextToken.length > 0
    if (delta.enabled === true && !nextConfigured) {
      throw new SettingsError("sync_token_required", 400, ORCA_SYNC_TOKEN_REQUIRED_MESSAGE)
    }
    if (delta.syncToken === null || (!nextConfigured && next.enabled === true)) {
      next.enabled = false
    }
    persist(name, next)
    applyMessaging()
    return orcaConfig()
  }
  if (name === "telegram") {
    const delta = patch(telegram, input)
    checkCredential(delta.botToken, config.telegramToken)
    const oldToken = config.telegramToken
    persist(name, { ...saved(name, telegram), ...delta })
    applyMessaging()
    const { enabled, configured, status } = telegramConfig()
    if (!enabled || !configured || oldToken !== config.telegramToken || status !== "running") await reconnect?.()
    return telegramConfig()
  }
  const delta = patch(llm, input)
  checkCredential(delta.apiKey, key())
  const next = { ...saved(llmScope, llm), ...delta }
  const url = next.baseUrl ?? defaultUrl
  if (!permitted(url) || (url !== endpoint() && (!delta.apiKey || delta.apiKey === key() || delta.apiKey === defaultKey)) ||
      (url !== defaultUrl && next.apiKey === defaultKey) ||
      (next.model && (privateText(next.model) || (next.apiKey && next.model.includes(next.apiKey)))) ||
      (hermes && next.apiKey && (next.apiKey.length < 16 || /replace|placeholder|change-?me/i.test(next.apiKey)))) {
    throw new SettingsError()
  }
  // Pin a DB key to its exact endpoint, even when the startup environment changes.
  if (next.apiKey !== undefined) next.baseUrl = url
  else delete next.baseUrl
  persist(llmScope, next)
  applyLlm(next)
  return llmConfig()
}

export async function testTelegram() {
  const token = config.telegramToken
  if (!token) throw new SettingsError("unconfigured")
  if (config.llmProvider === "mock") return { ok: false, username: null, errorMessage: "mock" }
  try {
    const response = await fetch("https://api.telegram.org/bot" + token + "/getMe",
      { redirect: "error", signal: AbortSignal.timeout(5000) })
    const data = await response.json() as { ok?: boolean; result?: { username?: string } }
    const username = data.result?.username
    if (response.ok && data.ok === true && typeof username === "string" && /^[a-z0-9_]{1,64}$/i.test(username)
      && !privateText(username)) return { ok: true, username, errorMessage: null }
  } catch { /* Transport errors can contain the bot token. */ }
  return { ok: false, username: null, errorMessage: "telegram_test_failed" }
}

export async function testLlm() {
  const { model } = llmConfig()
  const start = Date.now()
  const result = (ok: boolean, status: string) => ({ ok, status, latencyMs: Date.now() - start,
    model, errorMessage: ok ? null : status })
  if (config.llmProvider === "mock") return result(false, "mock")
  if (!key() || !model || !permitted(endpoint())) return result(false, "unconfigured")
  try {
    const response = await fetch(endpoint(), { method: "POST", redirect: "error", signal: AbortSignal.timeout(7000),
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key() },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply OK" }], max_tokens: 4 }) })
    const data = await response.json() as { choices?: { message?: { content?: string } }[] }
    if (response.ok && data.choices?.[0]?.message?.content?.trim()) return result(true, "ok")
  } catch { /* Never echo upstream errors. */ }
  return result(false, "llm_test_failed")
}
