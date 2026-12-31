import { emptyLedger, type Ledger } from "./ledger"

const storeName = "ledgers"

// Mirror the native Session::identity pair. Array keys cannot match legacy device-only strings.
export type Owner = [apiBaseUrl: string, deviceId: string]

export function ledgerOwner(base?: string | null, device?: string | null): Owner | null {
  if (typeof device !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(device) ||
    typeof base !== "string" || !base.endsWith("/") || base.length > 2048) return null
  try {
    const url = new URL(base)
    if (!["https:", "http:"].includes(url.protocol) || url.href !== base ||
      url.username || url.password || url.search || url.hash) return null
    return [base, device]
  } catch {
    return null
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("today.local-bills", 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = request.onblocked = () => reject(new Error("本机账本不可用"))
  })
}

// One atomic compare-and-swap per confirmation, undo or clear. Never write while previewing.
export async function localLedger(owner: Owner, signal: AbortSignal, change?: { from: string; to: Ledger | null }): Promise<Ledger> {
  signal.throwIfAborted()
  const db = await openDatabase()
  try {
    signal.throwIfAborted()
    return await new Promise<Ledger>((resolve, reject) => {
      const tx = db.transaction(storeName, change ? "readwrite" : "readonly")
      const store = tx.objectStore(storeName)
      const request = store.get(owner)
      let result: Ledger
      const cancel = () => {
        try { tx.abort() } catch { /* Already committed to the original owner. */ }
      }
      signal.addEventListener("abort", cancel, { once: true })
      tx.oncomplete = () => {
        signal.removeEventListener("abort", cancel)
        resolve(result)
      }
      tx.onabort = () => {
        signal.removeEventListener("abort", cancel)
        reject(new Error("本机账本操作未完成"))
      }
      request.onsuccess = () => {
        result = request.result ?? emptyLedger()
        if (!change) return
        if (result.version !== change.from) return tx.abort()
        result = change.to ?? emptyLedger()
        if (change.to) store.put(result, owner)
        else store.delete(owner)
      }
    })
  } finally {
    db.close()
  }
}
