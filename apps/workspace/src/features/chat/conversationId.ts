const STORAGE_KEY = "persona.workspace.conversationId"
let fallbackConversationId: string | undefined

export function getWorkspaceConversationId(): string {
  if (fallbackConversationId) return fallbackConversationId

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored && isUuid(stored)) {
      fallbackConversationId = stored
      return stored
    }
  } catch {
    // Private browsing settings may disable localStorage; keep the id in memory instead.
  }

  const created = createWorkspaceUuid()
  fallbackConversationId = created
  try {
    window.localStorage.setItem(STORAGE_KEY, created)
  } catch {
    // The in-memory id remains stable for this page lifetime.
  }
  return created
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

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}
