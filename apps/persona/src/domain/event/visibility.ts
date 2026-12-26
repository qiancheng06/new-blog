import { isUserReadable, parseObject } from "./feed.js"
import { getEventById, isPersonalChat, isWebConversationId, type EventRow } from "./store.js"
import { config } from "../../infra/config/index.js"

const localPath = /\\|file:\/|[a-z]:\/(?!\/)|(?:~|\.\.?)\/|(?:^|\s)\/\/|\/(?:users|home|root|tmp|var|etc|opt|mnt|usr|volumes|private|workspaces?|srv|data)\//i
const assignment = /(?:token|secret|password|(?:api|secret|private)[-_ ]?key|authorization|密钥|密码|令牌)["']?\s*[:=]\s*\S/i
const credential = /bearer\s+\S|-----BEGIN .*PRIVATE KEY|:\/\/[^/\s]+@/i
const keyPrefix = /(?:^|[^a-z0-9])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|eyJ[\w-]+\.)[\w-]{6,}|\d{6,}:[\w-]{20,}/i

export function containsSecret(value: string): boolean {
  return [process.env.PROJECT_PROGRESS_BOT_TOKEN, config.orcaSyncToken, config.openaiApiKey, config.hermesApiKey,
    config.analysisApiKey, config.analysisFallbackKey, config.telegramToken]
    .some(secret => secret && value.includes(secret))
}

export function unsafeDisplayText(value: string): boolean {
  const normalized = value.normalize("NFKC")
  return containsSecret(value) || [localPath, assignment, credential, keyPrefix].some(pattern => pattern.test(normalized))
}

const privateFields = /(?:telegram|chat|user|message|device)[_ -]?id\b|reply_to\b|memory_patch|hidden_assumptions|(?:^|\W)(?:critic|research(?:er)?|archivist|payload|metadata|authorization|api[_ -]?key|password|secret|token)\b|密码|密钥|令牌|验证码|身份证|银行卡/i
const personalData = /\d{11,}|[\w.+-]{1,64}@[\w.-]{1,253}\.\w+/

export function isReviewableText(value: string): boolean {
  const normalized = value.normalize("NFKC")
  return Boolean(value.trim()) && !unsafeDisplayText(value) && !privateFields.test(normalized) && !personalData.test(normalized)
}

// Devices may inspect personal sources, never raw feeds, hidden parents,
// independent Workspace conversations or Telegram identifiers/messages.
export function deviceEventVisible(event: EventRow | null, depth = 0, stateTarget?: string): boolean {
  if (!event || depth > 8) return false
  const metadata = parseObject(event.metadata)
  const payload = parseObject(event.payload)
  if (!metadata || !isUserReadable(metadata) || !payload) return false
  // Legacy governance events are evidence for this projection only, never feed items.
  const stateAudit = stateTarget !== undefined && metadata.purpose === "memory_governance" &&
    payload.target_id === stateTarget && /^memory_(profile|topic|timeline)_(suppression|restore|state)$/.test(event.type)
  if (event.source !== "web" && !(event.source === "system" &&
      (stateAudit || event.type === "companion_reply" || event.type === "summary_ready"))) return false
  if ("chat_scope" in metadata && !isPersonalChat(metadata.chat_scope)) return false
  const id = metadata.conversation_id
  if (id !== undefined && !isPersonalChat(id) && !(typeof id === "string" && isWebConversationId(id))) return false
  if ([payload.text, payload.reason, payload.summary, metadata.purpose].some(
    value => typeof value === "string" && unsafeDisplayText(value))) return false
  const parent = event.type === "companion_reply" ? payload.in_reply_to : payload.source_event_id
  if (parent == null) return event.type !== "companion_reply"
  return typeof parent === "string" && deviceEventVisible(getEventById(parent), depth + 1)
}

export function deviceSourceVisible(id: string): boolean {
  return deviceEventVisible(getEventById(id))
}


export function contextSourcesVisible(...ids: (string | null)[]): boolean {
  return ids.every(id => id === null || deviceSourceVisible(id))
}
