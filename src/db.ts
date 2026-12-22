import type {
  BookRecord,
  BookmarkRecord,
  CustomFontRecord,
  HighlightRecord,
  ReadingSessionRecord,
  ShelfRecord,
  StudyNoteRecord,
} from './types'

const DB_NAME = 'moonshelf_local_db'
const DB_VERSION = 3

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('books')) {
        db.createObjectStore('books', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('files')) {
        // Fallback blob storage when running outside Electron
        db.createObjectStore('files', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('shelves')) {
        db.createObjectStore('shelves', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('bookmarks')) {
        const store = db.createObjectStore('bookmarks', { keyPath: 'id' })
        store.createIndex('bookId', 'bookId', { unique: false })
      }
      if (!db.objectStoreNames.contains('highlights')) {
        const store = db.createObjectStore('highlights', { keyPath: 'id' })
        store.createIndex('bookId', 'bookId', { unique: false })
      }
      if (!db.objectStoreNames.contains('kv')) {
        db.createObjectStore('kv', { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'date' })
      }
      if (!db.objectStoreNames.contains('fonts')) {
        db.createObjectStore('fonts', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('notes')) {
        db.createObjectStore('notes', { keyPath: 'bookId' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbPromise
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const req = tx.objectStore(storeName).getAll()
    req.onsuccess = () => resolve(req.result as T[])
    req.onerror = () => reject(req.error)
  })
}

async function put<T>(storeName: string, value: T): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).put(value)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function remove(storeName: string, key: string): Promise<void> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function getByIndex<T>(storeName: string, indexName: string, key: string): Promise<T[]> {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const req = tx.objectStore(storeName).index(indexName).getAll(key)
    req.onsuccess = () => resolve(req.result as T[])
    req.onerror = () => reject(req.error)
  })
}

export const db = {
  getBooks: () => getAll<BookRecord>('books'),
  saveBook: (book: BookRecord) => put('books', book),
  deleteBook: async (id: string) => {
    await remove('books', id)
    await remove('files', id)
    const bms = await getByIndex<BookmarkRecord>('bookmarks', 'bookId', id)
    for (const bm of bms) await remove('bookmarks', bm.id)
    const hls = await getByIndex<HighlightRecord>('highlights', 'bookId', id)
    for (const hl of hls) await remove('highlights', hl.id)
  },

  saveFileBlob: (id: string, data: ArrayBuffer, mimeType: string) =>
    put('files', { id, data, mimeType }),
  getFileBlob: async (id: string): Promise<{ data: ArrayBuffer; mimeType: string } | undefined> => {
    const d = await openDB()
    return new Promise((resolve, reject) => {
      const tx = d.transaction('files', 'readonly')
      const req = tx.objectStore('files').get(id)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  },

  getShelves: () => getAll<ShelfRecord>('shelves'),
  saveShelf: (shelf: ShelfRecord) => put('shelves', shelf),
  deleteShelf: (id: string) => remove('shelves', id),

  getBookmarks: (bookId: string) => getByIndex<BookmarkRecord>('bookmarks', 'bookId', bookId),
  getAllBookmarks: () => getAll<BookmarkRecord>('bookmarks'),
  saveBookmark: (bm: BookmarkRecord) => put('bookmarks', bm),
  deleteBookmark: (id: string) => remove('bookmarks', id),

  getHighlights: (bookId: string) => getByIndex<HighlightRecord>('highlights', 'bookId', bookId),
  getAllHighlights: () => getAll<HighlightRecord>('highlights'),
  saveHighlight: (hl: HighlightRecord) => put('highlights', hl),
  deleteHighlight: (id: string) => remove('highlights', id),

  getSessions: () => getAll<ReadingSessionRecord>('sessions'),
  addSessionSeconds: async (date: string, deltaSeconds: number) => {
    const d = await openDB()
    return new Promise<void>((resolve, reject) => {
      const tx = d.transaction('sessions', 'readwrite')
      const store = tx.objectStore('sessions')
      const req = store.get(date)
      req.onsuccess = () => {
        const existing = req.result as ReadingSessionRecord | undefined
        store.put({ date, seconds: (existing?.seconds || 0) + deltaSeconds })
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
  },
  saveSession: (s: ReadingSessionRecord) => put('sessions', s),

  getFonts: () => getAll<CustomFontRecord>('fonts'),
  saveFont: (f: CustomFontRecord) => put('fonts', f),
  deleteFont: (id: string) => remove('fonts', id),

  getStudyNote: async (bookId: string): Promise<StudyNoteRecord | undefined> => {
    const d = await openDB()
    return new Promise((resolve) => {
      const tx = d.transaction('notes', 'readonly')
      const req = tx.objectStore('notes').get(bookId)
      req.onsuccess = () => resolve(req.result as StudyNoteRecord | undefined)
      req.onerror = () => resolve(undefined)
    })
  },
  saveStudyNote: (note: StudyNoteRecord) => put('notes', note),

  getSetting: async <T>(key: string, fallback: T): Promise<T> => {
    const d = await openDB()
    return new Promise((resolve) => {
      const tx = d.transaction('kv', 'readonly')
      const req = tx.objectStore('kv').get(key)
      req.onsuccess = () => resolve(req.result ? (req.result.value as T) : fallback)
      req.onerror = () => resolve(fallback)
    })
  },
  setSetting: <T>(key: string, value: T) => put('kv', { key, value }),

  exportBackup: async () => {
    const [books, shelves, bookmarks, highlights, sessions, fonts, notes, kv] = await Promise.all([
      getAll<BookRecord>('books'),
      getAll<ShelfRecord>('shelves'),
      getAll<BookmarkRecord>('bookmarks'),
      getAll<HighlightRecord>('highlights'),
      getAll<ReadingSessionRecord>('sessions'),
      getAll<CustomFontRecord>('fonts'),
      getAll<StudyNoteRecord>('notes'),
      getAll<{ key: string; value: unknown }>('kv'),
    ])
    return {
      version: 3,
      exportedAt: new Date().toISOString(),
      books,
      shelves,
      bookmarks,
      highlights,
      sessions,
      fonts,
      notes,
      kv,
    }
  },
  importBackup: async (data: {
    books?: BookRecord[]
    shelves?: ShelfRecord[]
    bookmarks?: BookmarkRecord[]
    highlights?: HighlightRecord[]
    sessions?: ReadingSessionRecord[]
    fonts?: CustomFontRecord[]
    notes?: StudyNoteRecord[]
    kv?: { key: string; value: unknown }[]
  }) => {
    if (Array.isArray(data.books)) for (const b of data.books) await put('books', b)
    if (Array.isArray(data.shelves)) for (const s of data.shelves) await put('shelves', s)
    if (Array.isArray(data.bookmarks)) for (const bm of data.bookmarks) await put('bookmarks', bm)
    if (Array.isArray(data.highlights)) for (const hl of data.highlights) await put('highlights', hl)
    if (Array.isArray(data.sessions)) for (const ss of data.sessions) await put('sessions', ss)
    if (Array.isArray(data.fonts)) for (const fn of data.fonts) await put('fonts', fn)
    if (Array.isArray(data.notes)) for (const nt of data.notes) await put('notes', nt)
    if (Array.isArray(data.kv)) for (const kv of data.kv) await put('kv', kv)
  },
}
