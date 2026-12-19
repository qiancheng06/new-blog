export const PERSONAL_CONVERSATION_ID = "personal:main"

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
  // Persona checks the original page as well as the text when resuming a request.
  if (retry?.conversationId === conversationId && retry.text === text) return retry
  return { text, page, conversationId, requestId: createChatRequestId() }
}
