export type DownloadQuality = 480 | 720
export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'downloaded' | 'failed'

export type DownloadRecord = {
  id: string
  animeId: string
  animeTitle: string
  posterUrl: string
  seasonId: string
  seasonTitle: string
  seasonNumber: number
  episodeId: string
  episodeNumber: number
  episodeTitle: string
  quality: DownloadQuality
  url: string
  status: DownloadStatus
  updatedAt: number
  bytesDownloaded?: number
  totalBytes?: number
  transferSpeed?: number
  watchProgress?: number
  savedAt?: number
  media?: Blob
  error?: string
}

export type DownloadProgress = { bytesDownloaded: number; totalBytes: number; transferSpeed: number }

const databaseName = 'hyperol-downloads'
const storeName = 'episodes'
const coverStoreName = 'covers'

type CachedCover = { animeId: string; blob: Blob; sourceUrl: string; cachedAt: number }

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser does not support offline downloads.'))
      return
    }
    const request = indexedDB.open(databaseName, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(storeName)) request.result.createObjectStore(storeName, { keyPath: 'id' })
      if (!request.result.objectStoreNames.contains(coverStoreName)) request.result.createObjectStore(coverStoreName, { keyPath: 'animeId' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open downloads storage.'))
  })
}

export async function cacheOfflineCover(animeId: string, sourceUrl: string): Promise<void> {
  const url = sourceUrl.trim()
  if (!animeId || !url || typeof indexedDB === 'undefined') return
  const response = await fetch(url, { mode: 'cors', credentials: 'omit' })
  if (!response.ok) throw new Error(`Cover server returned ${response.status}.`)
  const blob = await response.blob()
  if (!blob.type.startsWith('image/') || !blob.size) throw new Error('The cover URL did not return an image.')
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(coverStoreName, 'readwrite')
    transaction.objectStore(coverStoreName).put({ animeId, blob, sourceUrl: url, cachedAt: Date.now() } satisfies CachedCover)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not cache the cover.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not cache the cover.'))
  }).finally(() => database.close())
}

export async function getOfflineCoverBlob(animeId: string): Promise<Blob | undefined> {
  if (!animeId || typeof indexedDB === 'undefined') return undefined
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(coverStoreName, 'readonly')
    const request = transaction.objectStore(coverStoreName).get(animeId)
    request.onsuccess = () => resolve((request.result as CachedCover | undefined)?.blob)
    request.onerror = () => reject(request.error ?? new Error('Could not read the cached cover.'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => database.close()
  })
}

export async function getDownloadRecords(): Promise<DownloadRecord[]> {
  if (typeof indexedDB === 'undefined') return []
  const database = await openDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readonly')
    const request = transaction.objectStore(storeName).getAll()
    request.onsuccess = () => resolve((request.result as DownloadRecord[]).sort((a, b) => a.updatedAt - b.updatedAt))
    request.onerror = () => reject(request.error ?? new Error('Could not read downloads.'))
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => database.close()
  })
}

export async function putDownloadRecord(record: DownloadRecord): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite')
    transaction.objectStore(storeName).put(record)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not save download.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not save download.'))
  }).finally(() => database.close())
}

export async function deleteDownloadRecords(ids: string[]): Promise<void> {
  if (!ids.length || typeof indexedDB === 'undefined') return
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(storeName, 'readwrite')
    const store = transaction.objectStore(storeName)
    ids.forEach((id) => store.delete(id))
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not remove saved downloads.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Could not remove saved downloads.'))
  }).finally(() => database.close())
}

export async function fetchAndSaveDownload(
  record: DownloadRecord,
  options: { signal: AbortSignal; waitIfPaused: () => Promise<void>; onProgress: (progress: DownloadProgress) => void },
): Promise<Blob> {
  const response = await fetch(record.url, { mode: 'cors', signal: options.signal })
  if (!response.ok) throw new Error(`Download server returned ${response.status}.`)
  if (!response.body) throw new Error('The download server did not provide a readable MP4 stream.')
  const reader = response.body.getReader()
  const chunks: BlobPart[] = []
  const totalBytes = Number(response.headers.get('content-length')) || 0
  let bytesDownloaded = 0
  let lastReport = performance.now()
  let lastBytes = 0

  try {
    while (true) {
      await options.waitIfPaused()
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      bytesDownloaded += value.byteLength
      const now = performance.now()
      const elapsedSeconds = Math.max((now - lastReport) / 1000, 0.001)
      if (now - lastReport >= 250 || done) {
        options.onProgress({ bytesDownloaded, totalBytes, transferSpeed: (bytesDownloaded - lastBytes) / elapsedSeconds })
        lastReport = now
        lastBytes = bytesDownloaded
      }
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined)
    throw error
  }

  if (!bytesDownloaded) throw new Error('The downloaded file was empty.')
  options.onProgress({ bytesDownloaded, totalBytes: totalBytes || bytesDownloaded, transferSpeed: 0 })
  const blob = new Blob(chunks, { type: response.headers.get('content-type') || 'video/mp4' })
  if (!blob.type.includes('video') && !blob.type.includes('octet-stream')) throw new Error('The download response was not a video file.')
  if (totalBytes > 0 && blob.size !== totalBytes) throw new Error('The MP4 download was incomplete. Please retry it.')
  return blob
}
