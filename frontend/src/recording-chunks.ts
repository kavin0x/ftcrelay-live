export function assembleChunks(parts: Blob[]): Blob {
  return new Blob(parts, {type: 'video/webm'})
}

/** Best-effort local copy of each recorder slice so a reload can still be recovered by hand. */
export async function persistChunk(meetingId: string, index: number, blob: Blob): Promise<void> {
  if (!meetingId || typeof indexedDB === 'undefined') return
  await new Promise<void>((resolve) => {
    const open = indexedDB.open('ftcrelay-rec', 1)
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains('chunks')) open.result.createObjectStore('chunks')
    }
    open.onerror = () => resolve()
    open.onsuccess = () => {
      try {
        const tx = open.result.transaction('chunks', 'readwrite')
        tx.objectStore('chunks').put(blob, `${meetingId}:${index}`)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      } catch {
        resolve()
      }
    }
  })
}
