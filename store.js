// Everything is kept in this browser's own store on this device. The page and the search both use it.

let opening
const open = () => opening ??= new Promise((yes, no) => {
  const r = indexedDB.open('first-thought', 1)
  r.onupgradeneeded = () => { for (const s of ['main', 'rows', 'recordings']) r.result.createObjectStore(s) }
  // The browser may close it by itself, for example when website data is cleared. The next action opens it again.
  r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null }; r.result.onclose = () => { opening = null }; yes(r.result) }
  r.onerror = r.onblocked = () => { opening = null; no(r.error ?? new Error('blocked')) }
})

/** Runs one action and waits until it is on the disk. */
async function act(store, mode, work, again = true) {
  const db = await open()
  let x
  try { x = db.transaction(store, mode, { durability: 'strict' }) } catch (e) {
    // Closed without a word, for example after a long time in the background.
    if (!again || e.name !== 'InvalidStateError') throw e
    opening = null
    return act(store, mode, work, false)
  }
  return new Promise((yes, no) => {
    const r = work(x.objectStore(store))
    x.oncomplete = () => yes(r?.result); x.onerror = x.onabort = () => no(x.error ?? new Error('not saved'))
  })
}

export const get = (store, key) => act(store, 'readonly', s => s.get(key))
export const put = (store, key, value) => act(store, 'readwrite', s => s.put(value, key))
export const putAll = (store, pairs) => act(store, 'readwrite', s => { for (const [k, v] of pairs) s.put(v, k) })
export const drop = (store, key) => act(store, 'readwrite', s => s.delete(key))
export const keys = store => act(store, 'readonly', s => s.getAllKeys())
export async function all(store) { const [k, v] = await Promise.all([keys(store), act(store, 'readonly', s => s.getAll())]); return new Map(k.map((x, i) => [x, v[i]])) }
