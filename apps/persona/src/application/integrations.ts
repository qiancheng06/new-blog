import { createHash } from "node:crypto"
import { z } from "zod"
import { config, isPlaceholderOrEmpty, parseOrcaSyncToken, validateHermesEndpoint, validateProviderEndpoint } from "../infra/config/index.js"
import { API_URL } from "../infra/llm/deepseek.js"
import { queryOne } from "../infra/db/pool.js"
import { unsafeDisplayText } from "../domain/event/visibility.js"
import { containsBotCredential } from "./bot-credentials.js"
import { maimemoSecrets, settings } from "../domain/study/maimemo.js"
import { patch, persist, saved, SettingsError, sources } from "./runtime-settings.js"
import { getTelegramRuntimeStatus, publicModel } from "./runtime-health.js"

const secret = z.string().trim().min(1).max(4096).refine(s => !/[*•…\s]/.test(s) && !isPlaceholderOrEmpty(s))
const orca = z.strictObject({
  enabled: z.boolean(), staleAfterSeconds: z.int().min(1).max(9007199254740),
  syncToken: secret.refine(s => !!parseOrcaSyncToken(s)).nullable(),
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

function applyMessaging() {
  const o = saved("orca", orca)
  config.orcaSyncToken = o.syncToken === undefined ? initial.orcaSyncToken : o.syncToken ?? ""
  config.orcaSnapshotStaleSeconds = o.staleAfterSeconds ?? initial.orcaSnapshotStaleSeconds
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

export function orcaConfig() {
  const values = saved("orca", orca)
  const configured = !!config.orcaSyncToken
  return { configured, enabled: values.enabled ?? configured, staleAfterSeconds: config.orcaSnapshotStaleSeconds,
    maskedToken: mask(config.orcaSyncToken), source: sources(orca.shape, values) }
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
    checkCredential(delta.syncToken, config.orcaSyncToken)
    persist(name, { ...saved(name, orca), ...delta })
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
