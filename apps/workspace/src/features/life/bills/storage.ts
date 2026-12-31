import { emptyLedger, type Ledger } from "./ledger"

const storeName = "ledgers"

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("today.local-bills", 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = request.onblocked = () => reject(new Error("本机账本不可用"))
  })
}

// One atomic compare-and-swap per confirmation, undo or clear. Never write while previewing.
export async function localLedger(deviceId: string, change?: { from: string; to: Ledger | null }): Promise<Ledger> {
  const db = await openDatabase()
  try {
    return await new Promise<Ledger>((resolve, reject) => {
      const tx = db.transaction(storeName, change ? "readwrite" : "readonly")
      const store = tx.objectStore(storeName)
      const request = store.get(deviceId)
      let result: Ledger
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => reject(new Error("本机账本操作未完成"))
      request.onsuccess = () => {
        result = request.result ?? emptyLedger()
        if (!change) return
        if (result.version !== change.from) return tx.abort()
        result = change.to ?? emptyLedger()
        if (change.to) store.put(result, deviceId)
        else store.delete(deviceId)
      }
    })
  } finally {
    db.close()
  }
}
