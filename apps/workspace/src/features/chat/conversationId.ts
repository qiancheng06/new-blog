const STORAGE_KEY = "persona.workspace.conversationId"
let fallbackConversationId: string | undefined

export function getWorkspaceConversationId(storage?: Pick<Storage, "getItem" | "setItem">): string {
  if (fallbackConversationId) return fallbackConversationId

  try {
    const browser = storage ?? window.localStorage
    const stored = browser.getItem(STORAGE_KEY)
    if (stored && isUuid(stored)) return stored.toLowerCase()
    const created = createWorkspaceUuid()
    browser.setItem(STORAGE_KEY, created)
    return created
  } catch {
    // Only cache in memory when browser storage is blocked. Clearing storage starts a new chat.
    fallbackConversationId = createWorkspaceUuid()
    return fallbackConversationId
  }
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

export interface WorkspaceChatRequest {
  conversationId: string
  requestId: string
  text: string
  page: string
}

export function createChatRequest(text: string, page: string, conversationId: string, retry: WorkspaceChatRequest | null): WorkspaceChatRequest {
  // Persona checks the original page as well as the text when resuming a request.
  if (retry?.conversationId === conversationId && retry.text === text) return retry
  return { text, page, conversationId, requestId: createWorkspaceUuid() }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}
