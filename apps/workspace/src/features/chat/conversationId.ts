export const PERSONAL_CONVERSATION_ID = "personal:main"

const PERSONAL_CONVERSATION_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Strictly validates that a conversationId is `personal:main` or `personal:<uuid>`.
 * Rejects bare UUIDs, `workspace:*`, `mobile:*`, empty strings, and other non-personal scopes.
 */
export function isValidPersonalConversationId(value: unknown): value is string {
  if (typeof value !== "string") return false
  const trimmed = value.trim()
  if (trimmed === PERSONAL_CONVERSATION_ID) return true
  if (!trimmed.startsWith("personal:")) return false
  return PERSONAL_CONVERSATION_UUID_RE.test(trimmed.slice("personal:".length))
}

export function normalizePersonalConversationId(
  value: unknown,
  fallback: string = PERSONAL_CONVERSATION_ID,
): string {
  const safeFallback = isValidPersonalConversationId(fallback)
    ? fallback.trim().toLowerCase()
    : PERSONAL_CONVERSATION_ID
  if (!isValidPersonalConversationId(value)) return safeFallback
  return value.trim().toLowerCase()
}

export function getWorkspaceConversationId(): string {
  return PERSONAL_CONVERSATION_ID
}

export function createWorkspaceUuid(): string {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === "function") return cryptoApi.randomUUID()

  const bytes = new Uint8Array(16)
  if (typeof cryptoApi?.getRandomValues === "function") cryptoApi.getRandomValues(bytes)
  else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256) })
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createChatRequestId(): string {
  return createWorkspaceUuid()
}

export interface WorkspaceChatRequest {
  conversationId: string
  requestId: string
  text: string
  page: string
}

export function createChatRequest(
  text: string,
  page: string,
  conversationId: string = PERSONAL_CONVERSATION_ID,
  retry: WorkspaceChatRequest | null = null,
): WorkspaceChatRequest {
  const valid = isValidPersonalConversationId(conversationId)
  const resolvedConversationId = valid
    ? conversationId.trim().toLowerCase()
    : PERSONAL_CONVERSATION_ID
  // Persona checks the original page as well as the text when resuming a request.
  if (valid && retry?.conversationId === resolvedConversationId && retry.text === text) return retry
  return { text, page, conversationId: resolvedConversationId, requestId: createChatRequestId() }
}
