import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  FolderPlus,
  Heart,
  LayoutGrid,
  Library,
  List,
  MoreVertical,
  Palette,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import type {
  AppThemeId,
  BookFormat,
  BookRecord,
  BookmarkRecord,
  CustomFontRecord,
  HighlightRecord,
  ReaderSettings,
  ReadingSessionRecord,
  ShelfRecord,
} from './types'
import { APP_THEMES, DEFAULT_READER_SETTINGS } from './themes'
import { db } from './db'
import {
  createBookFromBuffer,
  formatFileSize,
  formatReadingTime,
  timeAgo,
} from './lib/bookUtils'
import { BookCover } from './components/BookCover'
import { ReaderWorkspace } from './components/ReaderWorkspace'
import { StatsDashboard } from './components/StatsDashboard'
import { EditBookModal } from './components/EditBookModal'

type NavFilter =
  | { type: 'all' }
  | { type: 'recent' }
  | { type: 'reading' }
  | { type: 'favorites' }
  | { type: 'finished' }
  | { type: 'stats' }
  | { type: 'shelf'; shelfId: string }

const FORMAT_FILTERS: (BookFormat | 'ALL')[] = ['ALL', 'EPUB', 'PDF', 'MOBI', 'AZW3', 'FB2', 'CBZ', 'CBR', 'TXT', 'MD']

export function App() {
  const [books, setBooks] = useState<BookRecord[]>([])
  const [shelves, setShelves] = useState<ShelfRecord[]>([])
  const [appTheme, setAppTheme] = useState<AppThemeId>('pop-dark')
  const [readerSettings, setReaderSettings] = useState<ReaderSettings>(DEFAULT_READER_SETTINGS)
  const [nav, setNav] = useState<NavFilter>({ type: 'all' })
  const [search, setSearch] = useState('')
  const [formatFilter, setFormatFilter] = useState<BookFormat | 'ALL'>('ALL')
  const [sortBy, setSortBy] = useState<'recent' | 'title' | 'added' | 'progress'>('recent')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')
  const [isDragging, setIsDragging] = useState(false)
  const [importing, setImporting] = useState<string | null>(null)
  const [newShelfName, setNewShelfName] = useState('')
  const [showNewShelf, setShowNewShelf] = useState(false)
  const [menuBookId, setMenuBookId] = useState<string | null>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [sessions, setSessions] = useState<ReadingSessionRecord[]>([])
  const [customFonts, setCustomFonts] = useState<CustomFontRecord[]>([])
  const [totalHighlights, setTotalHighlights] = useState(0)
  const [editingBook, setEditingBook] = useState<BookRecord | null>(null)
  const backupInputRef = useRef<HTMLInputElement>(null)

  // Active reader state
  const [activeBook, setActiveBook] = useState<BookRecord | null>(null)
  const [activeBuffer, setActiveBuffer] = useState<ArrayBuffer | null>(null)
  const [activeBookmarks, setActiveBookmarks] = useState<BookmarkRecord[]>([])
  const [activeHighlights, setActiveHighlights] = useState<HighlightRecord[]>([])

  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)

  // Bulletproof global drag-and-drop & transient UI cleanup (prevents stuck "Drop books" overlay forever!)
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types || []).includes('Files')

    const resetDrag = () => {
      dragDepthRef.current = 0
      setIsDragging(false)
    }

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      dragDepthRef.current += 1
      setIsDragging(true)
    }

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (!isDragging) setIsDragging(true)
    }

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0 || e.relatedTarget === null) {
        resetDrag()
      }
    }

    const onDrop = () => resetDrag()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        resetDrag()
        setMenuBookId(null)
        setEditingBook(null)
        setShowNewShelf(false)
      }
    }

    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('dragend', resetDrag)
    window.addEventListener('blur', resetDrag)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('dragend', resetDrag)
      window.removeEventListener('blur', resetDrag)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isDragging])

  // Flush any pending debounced progress write before window closes
  useEffect(() => {
    const onBeforeUnload = () => {
      if (progressTimerRef.current) {
        window.clearTimeout(progressTimerRef.current)
        progressTimerRef.current = null
      }
      const patch = pendingProgressRef.current
      if (patch && activeBook) {
        db.saveBook({ ...activeBook, ...patch }).catch(() => {})
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [activeBook])

  // Load persisted data on startup
  const reloadLibrary = async () => {
    const [b, s, t, rs, ss, fn, hls] = await Promise.all([
      db.getBooks(),
      db.getShelves(),
      db.getSetting<AppThemeId>('appTheme', 'pop-dark'),
      db.getSetting<ReaderSettings>('readerSettings', DEFAULT_READER_SETTINGS),
      db.getSessions(),
      db.getFonts(),
      db.getAllHighlights(),
    ])
    setBooks(b)
    setShelves(s)
    setAppTheme(t)
    setReaderSettings({ ...DEFAULT_READER_SETTINGS, ...rs })
    setSessions(ss)
    setCustomFonts(fn)
    setTotalHighlights(hls.length)
  }

  useEffect(() => {
    reloadLibrary()
  }, [])

  // Inject custom imported fonts globally via @font-face
  useEffect(() => {
    const id = 'moonshelf-custom-fonts'
    let style = document.getElementById(id) as HTMLStyleElement | null
    if (!style) {
      style = document.createElement('style')
      style.id = id
      document.head.appendChild(style)
    }
    style.textContent = customFonts
      .map((f) => `@font-face { font-family: "${f.family}"; src: url("${f.dataUrl}"); font-display: swap; }`)
      .join('\n')
  }, [customFonts])

  const handleExportBackup = async () => {
    const data = await db.exportBackup()
    const json = JSON.stringify(data, null, 2)
    const fileName = `moonshelf-backup-${new Date().toISOString().slice(0, 10)}.json`
    if (window.electronAPI?.isElectron) {
      await window.electronAPI.saveExport(fileName, json)
    } else {
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.click()
      URL.revokeObjectURL(url)
    }
  }

  const handleRestoreBackup = async (file: File) => {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      await db.importBackup(parsed)
      await reloadLibrary()
      alert('Library backup restored successfully!')
    } catch {
      alert('Invalid backup JSON file.')
    }
  }

  // Apply app theme CSS attribute
  useEffect(() => {
    document.documentElement.setAttribute('data-app-theme', appTheme)
    db.setSetting('appTheme', appTheme)
  }, [appTheme])

  const updateReaderSettings = (patch: Partial<ReaderSettings>) => {
    setReaderSettings((prev) => {
      const next = { ...prev, ...patch }
      db.setSetting('readerSettings', next)
      return next
    })
  }

  const importBuffer = async (buf: ArrayBuffer, fileName: string, filePath?: string) => {
    const parsed = await createBookFromBuffer(buf, fileName, filePath)
    if (!parsed) return null
    const existing = books.find((b) => b.id === parsed.record.id)
    if (existing) {
      if (filePath && !existing.filePath) {
        const updated = { ...existing, filePath }
        await db.saveBook(updated)
        setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
      }
      return existing
    }
    if (!window.electronAPI?.isElectron || !filePath) {
      await db.saveFileBlob(parsed.record.id, buf, '')
    }
    await db.saveBook(parsed.record)
    setBooks((prev) => [parsed.record, ...prev])
    return parsed.record
  }

  const handleAddBooksClick = async () => {
    if (window.electronAPI?.isElectron) {
      const picked = await window.electronAPI.openBooks()
      if (!picked.length) return
      setImporting(`Adding ${picked.length} book(s)…`)
      for (const f of picked) {
        const buf = await window.electronAPI.readFile(f.path)
        await importBuffer(buf, f.name, f.path)
      }
      setImporting(null)
    } else {
      fileInputRef.current?.click()
    }
  }

  const handleScanFolder = async () => {
    if (!window.electronAPI?.isElectron) return
    const res = await window.electronAPI.openFolder()
    if (!res || !res.files.length) return
    setImporting(`Scanning ${res.files.length} file(s)…`)
    for (const f of res.files) {
      try {
        const buf = await window.electronAPI.readFile(f.path)
        await importBuffer(buf, f.name, f.path)
      } catch {
        // skip broken file
      }
    }
    setImporting(null)
  }

  const handleFilesDropped = async (files: FileList) => {
    const list = Array.from(files)
    if (!list.length) return
    setImporting(`Importing ${list.length} file(s)…`)
    for (const file of list) {
      const buf = await file.arrayBuffer()
      const filePath = window.electronAPI?.getPathForFile?.(file) || undefined
      await importBuffer(buf, file.name, filePath)
    }
    setImporting(null)
  }

  const loadBookBuffer = async (book: BookRecord): Promise<ArrayBuffer | null> => {
    if (window.electronAPI?.isElectron && book.filePath) {
      const exists = await window.electronAPI.fileExists(book.filePath)
      if (exists) {
        return await window.electronAPI.readFile(book.filePath)
      }
    }
    const stored = await db.getFileBlob(book.id)
    return stored ? stored.data : null
  }

  const openBook = async (book: BookRecord) => {
    const buf = await loadBookBuffer(book)
    if (!buf) {
      alert(`Could not locate file for "${book.title}". Try re-adding it from disk.`)
      return
    }
    const updated = { ...book, lastOpenedAt: Date.now() }
    await db.saveBook(updated)
    setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
    const [bms, hls] = await Promise.all([db.getBookmarks(book.id), db.getHighlights(book.id)])
    setActiveBookmarks(bms)
    setActiveHighlights(hls)
    setActiveBuffer(buf)
    setActiveBook(updated)
  }

  const pendingProgressRef = useRef<Partial<BookRecord> | null>(null)
  const progressTimerRef = useRef<number | null>(null)

  const flushProgress = () => {
    if (progressTimerRef.current) {
      window.clearTimeout(progressTimerRef.current)
      progressTimerRef.current = null
    }
    const patch = pendingProgressRef.current
    pendingProgressRef.current = null
    if (!patch) return
    setActiveBook((prev) => {
      if (!prev) return prev
      const next = { ...prev, ...patch }
      db.saveBook(next).catch(() => {})
      setBooks((list) => list.map((b) => (b.id === next.id ? next : b)))
      return next
    })
  }

  const updateActiveBookProgress = (patch: Partial<BookRecord>) => {
    pendingProgressRef.current = { ...(pendingProgressRef.current || {}), ...patch }
    if (progressTimerRef.current) return
    progressTimerRef.current = window.setTimeout(flushProgress, 800)
  }

  const createShelf = async () => {
    const name = newShelfName.trim()
    if (!name) return
    const shelf: ShelfRecord = {
      id: `shelf_${Date.now()}`,
      name,
      icon: 'folder',
      createdAt: Date.now(),
    }
    await db.saveShelf(shelf)
    setShelves((prev) => [...prev, shelf])
    setNewShelfName('')
    setShowNewShelf(false)
    setNav({ type: 'shelf', shelfId: shelf.id })
  }

  const deleteShelf = async (id: string) => {
    await db.deleteShelf(id)
    setShelves((prev) => prev.filter((s) => s.id !== id))
    setBooks((prev) =>
      prev.map((b) => {
        if (!b.shelfIds.includes(id)) return b
        const next = { ...b, shelfIds: b.shelfIds.filter((x) => x !== id) }
        db.saveBook(next)
        return next
      })
    )
    if (nav.type === 'shelf' && nav.shelfId === id) setNav({ type: 'all' })
  }

  const toggleBookShelf = async (bookId: string, shelfId: string) => {
    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== bookId) return b
        const has = b.shelfIds.includes(shelfId)
        const next = {
          ...b,
          shelfIds: has ? b.shelfIds.filter((x) => x !== shelfId) : [...b.shelfIds, shelfId],
        }
        db.saveBook(next)
        return next
      })
    )
  }

  const toggleFavorite = async (bookId: string) => {
    setBooks((prev) =>
      prev.map((b) => {
        if (b.id !== bookId) return b
        const next = { ...b, favorite: !b.favorite }
        db.saveBook(next)
        return next
      })
    )
  }

  const deleteBook = async (bookId: string) => {
    await db.deleteBook(bookId)
    setBooks((prev) => prev.filter((b) => b.id !== bookId))
    setMenuBookId(null)
  }

  const toggleSelect = (bookId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(bookId)) next.delete(bookId)
      else next.add(bookId)
      return next
    })
  }

  const exitSelectMode = () => {
    setSelectMode(false)
    setSelectedIds(new Set())
  }

  const handleBulkDelete = async () => {
    const count = selectedIds.size
    if (count === 0) return
    if (!confirm(`Remove ${count} selected ${count === 1 ? 'book' : 'books'} from MoonShelf? (Your original files on disk will NOT be deleted.)`)) {
      return
    }
    for (const id of selectedIds) {
      await db.deleteBook(id)
    }
    setBooks((prev) => prev.filter((b) => !selectedIds.has(b.id)))
    exitSelectMode()
  }

  const handleBulkAssignShelf = async (shelfId: string) => {
    if (selectedIds.size === 0 || !shelfId) return
    setBooks((prev) =>
      prev.map((b) => {
        if (!selectedIds.has(b.id)) return b
        if (b.shelfIds.includes(shelfId)) return b
        const next = { ...b, shelfIds: [...b.shelfIds, shelfId] }
        db.saveBook(next)
        return next
      })
    )
  }

  const handleBulkMarkFinished = async () => {
    if (selectedIds.size === 0) return
    setBooks((prev) =>
      prev.map((b) => {
        if (!selectedIds.has(b.id)) return b
        const next = { ...b, status: 'finished' as const, progress: 1 }
        db.saveBook(next)
        return next
      })
    )
    exitSelectMode()
  }

  const recentBooks = useMemo(
    () =>
      books
        .filter((b) => b.lastOpenedAt)
        .sort((a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0))
        .slice(0, 6),
    [books]
  )

  const filteredBooks = useMemo(() => {
    let list = [...books]
    if (nav.type === 'recent') list = list.filter((b) => b.lastOpenedAt)
    else if (nav.type === 'reading') list = list.filter((b) => b.status === 'reading')
    else if (nav.type === 'favorites') list = list.filter((b) => b.favorite)
    else if (nav.type === 'finished') list = list.filter((b) => b.status === 'finished')
    else if (nav.type === 'shelf') list = list.filter((b) => b.shelfIds.includes(nav.shelfId))

    if (formatFilter !== 'ALL') list = list.filter((b) => b.format === formatFilter)
    if (search.trim()) {
      const q = search.toLowerCase()
      list = list.filter(
        (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
      )
    }

    list.sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title)
      if (sortBy === 'added') return b.addedAt - a.addedAt
      if (sortBy === 'progress') return b.progress - a.progress
      return (b.lastOpenedAt || b.addedAt) - (a.lastOpenedAt || a.addedAt)
    })
    return list
  }, [books, nav, formatFilter, search, sortBy])

  const navTitle =
    nav.type === 'all'
      ? 'My Shelf'
      : nav.type === 'recent'
        ? 'Recently Opened'
        : nav.type === 'reading'
          ? 'Currently Reading'
          : nav.type === 'favorites'
            ? 'Favorites'
            : nav.type === 'finished'
              ? 'Finished'
              : nav.type === 'stats'
                ? 'Reading Stats'
                : shelves.find((s) => s.id === nav.shelfId)?.name || 'Shelf'

  // Render active reader full-screen
  if (activeBook && activeBuffer) {
    return (
      <ReaderWorkspace
        book={activeBook}
        buffer={activeBuffer}
        allBooks={books}
        isDarkApp={APP_THEMES.find((t) => t.id === appTheme)?.isDark ?? true}
        settings={readerSettings}
        bookmarks={activeBookmarks}
        highlights={activeHighlights}
        customFonts={customFonts}
        onBack={() => {
          flushProgress()
          setActiveBook(null)
          setActiveBuffer(null)
          reloadLibrary()
        }}
        onUpdateSettings={updateReaderSettings}
        onUpdateBookProgress={updateActiveBookProgress}
        onAddBookmark={async (bm) => {
          await db.saveBookmark(bm)
          setActiveBookmarks((p) => [bm, ...p])
        }}
        onDeleteBookmark={async (id) => {
          await db.deleteBookmark(id)
          setActiveBookmarks((p) => p.filter((x) => x.id !== id))
        }}
        onAddHighlight={async (hl) => {
          await db.saveHighlight(hl)
          setActiveHighlights((p) => [hl, ...p])
          setTotalHighlights((n) => n + 1)
        }}
        onDeleteHighlight={async (id) => {
          await db.deleteHighlight(id)
          setActiveHighlights((p) => p.filter((x) => x.id !== id))
          setTotalHighlights((n) => Math.max(0, n - 1))
        }}
        onAddCustomFont={async (font) => {
          await db.saveFont(font)
          setCustomFonts((p) => [...p, font])
        }}
        onLoadBookBuffer={loadBookBuffer}
      />
    )
  }

  return (
    <div
      className="relative flex h-full w-full overflow-hidden"
      style={{ background: 'var(--bg-app)', color: 'var(--text-primary)' }}
      onClick={() => { if (menuBookId) setMenuBookId(null) }}
      onDrop={(e) => {
        e.preventDefault()
        dragDepthRef.current = 0
        setIsDragging(false)
        if (e.dataTransfer.files?.length) handleFilesDropped(e.dataTransfer.files)
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".epub,.pdf,.mobi,.azw,.azw3,.kf8,.fb2,.cbz,.cbr,.txt,.md"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleFilesDropped(e.target.files)
          e.target.value = ''
        }}
      />

      {/* Sidebar */}
      <aside
        className="flex h-full w-64 shrink-0 flex-col border-r"
        style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-lg"
            style={{ background: 'linear-gradient(135deg, var(--accent), #a855f7)' }}
          >
            <BookOpen size={18} />
          </div>
          <div>
            <h1 className="text-base leading-none font-bold tracking-tight">MoonShelf</h1>
            <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              Personal Local Reader
            </p>
          </div>
        </div>

        <div className="space-y-1.5 px-3">
          <button
            onClick={handleAddBooksClick}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-white transition hover:opacity-95"
            style={{ background: 'var(--accent)' }}
          >
            <Plus size={16} /> Add Books
          </button>
          {window.electronAPI?.isElectron && (
            <button
              onClick={handleScanFolder}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <FolderPlus size={14} /> Scan Folder
            </button>
          )}
        </div>

        <nav className="mt-5 flex-1 space-y-5 overflow-y-auto px-3 pb-4">
          <div className="space-y-0.5">
            {[
              { key: 'recent', label: 'Recently Opened', icon: Clock, count: recentBooks.length, filter: { type: 'recent' as const } },
              { key: 'all', label: 'My Shelf', icon: Library, count: books.length, filter: { type: 'all' as const } },
              { key: 'reading', label: 'Reading', icon: Sparkles, count: books.filter((b) => b.status === 'reading').length, filter: { type: 'reading' as const } },
              { key: 'favorites', label: 'Favorites', icon: Heart, count: books.filter((b) => b.favorite).length, filter: { type: 'favorites' as const } },
              { key: 'finished', label: 'Finished', icon: CheckCircle2, count: books.filter((b) => b.status === 'finished').length, filter: { type: 'finished' as const } },
              { key: 'stats', label: 'Reading Stats', icon: BarChart3, count: sessions.length, filter: { type: 'stats' as const } },
            ].map((item) => {
              const Icon = item.icon
              const active = nav.type === item.filter.type
              return (
                <button
                  key={item.key}
                  onClick={() => setNav(item.filter)}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 text-sm transition"
                  style={{
                    background: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    fontWeight: active ? 600 : 500,
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={16} />
                    {item.label}
                  </span>
                  <span className="text-[11px] opacity-70">{item.count}</span>
                </button>
              )
            })}
          </div>

          {/* Custom Shelves / Collections */}
          <div>
            <div className="mb-1.5 flex items-center justify-between px-3">
              <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Collections
              </span>
              <button
                onClick={() => setShowNewShelf(!showNewShelf)}
                className="cursor-pointer rounded p-0.5 hover:bg-[var(--bg-hover)]"
                title="Create Shelf"
              >
                <Plus size={14} />
              </button>
            </div>
            {showNewShelf && (
              <div className="mb-2 flex gap-1.5 px-2">
                <input
                  value={newShelfName}
                  onChange={(e) => setNewShelfName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && createShelf()}
                  placeholder="Shelf name…"
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border px-2 py-1 text-xs outline-none"
                  style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                />
                <button
                  onClick={createShelf}
                  className="cursor-pointer rounded-lg px-2 py-1 text-xs font-semibold text-white"
                  style={{ background: 'var(--accent)' }}
                >
                  Add
                </button>
              </div>
            )}
            <div className="space-y-0.5">
              {shelves.length === 0 && !showNewShelf && (
                <p className="px-3 py-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                  Create custom shelves (e.g. Tech, Fiction)
                </p>
              )}
              {shelves.map((sh) => {
                const active = nav.type === 'shelf' && nav.shelfId === sh.id
                const count = books.filter((b) => b.shelfIds.includes(sh.id)).length
                return (
                  <div
                    key={sh.id}
                    className="group flex items-center rounded-lg px-3 py-1.5 text-sm transition"
                    style={{
                      background: active ? 'var(--accent-soft)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    }}
                  >
                    <button
                      onClick={() => setNav({ type: 'shelf', shelfId: sh.id })}
                      className="flex min-w-0 flex-1 cursor-pointer items-center justify-between text-left"
                    >
                      <span className="truncate">{sh.name}</span>
                      <span className="ml-2 text-[11px] opacity-65">{count}</span>
                    </button>
                    <button
                      onClick={() => deleteShelf(sh.id)}
                      className="ml-1.5 hidden cursor-pointer opacity-50 group-hover:inline hover:text-red-400 hover:opacity-100"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </nav>

        {/* Backup / Restore + App Theme Switcher */}
        <div className="space-y-3 border-t p-3" style={{ borderColor: 'var(--border-subtle)' }}>
          <div className="flex gap-1.5">
            <input
              ref={backupInputRef}
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleRestoreBackup(f)
                e.target.value = ''
              }}
            />
            <button
              onClick={handleExportBackup}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              title="Export library metadata, shelves, progress & highlights to JSON"
            >
              <Download size={12} /> Backup
            </button>
            <button
              onClick={() => backupInputRef.current?.click()}
              className="flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium transition hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
              title="Restore library from backup JSON"
            >
              <Upload size={12} /> Restore
            </button>
          </div>
          <div>
            <div className="mb-2 flex items-center gap-1.5 px-1 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
              <Palette size={12} /> App Theme
            </div>
            <div className="flex items-center justify-between gap-1.5">
            {APP_THEMES.map((t) => (
              <button
                key={t.id}
                onClick={() => setAppTheme(t.id)}
                title={t.name}
                className={`h-7 flex-1 cursor-pointer rounded-lg border transition ${
                  appTheme === t.id ? 'scale-105 ring-2 ring-[var(--accent)]' : 'opacity-80 hover:opacity-100'
                }`}
                style={{
                  background: t.swatch,
                  borderColor: appTheme === t.id ? 'var(--accent)' : 'rgba(128,128,128,0.35)',
                }}
              />
            ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {/* Top Bar */}
        <header
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-6 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-bold tracking-tight">{navTitle}</h2>
            <span className="rounded-full px-2.5 py-0.5 text-xs font-medium" style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
              {filteredBooks.length} {filteredBooks.length === 1 ? 'book' : 'books'}
            </span>
            {importing && (
              <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
                {importing}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title or author…"
                className="w-56 rounded-xl border py-1.5 pr-3 pl-9 text-sm outline-none focus:border-[var(--accent)]"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="rounded-xl border px-2.5 py-1.5 text-xs outline-none"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
            >
              <option value="recent">Sort: Recent</option>
              <option value="title">Sort: Title</option>
              <option value="added">Sort: Added</option>
              <option value="progress">Sort: Progress</option>
            </select>

            <button
              onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
              className="flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:bg-[var(--bg-hover)]"
              style={{
                background: selectMode ? 'var(--accent-soft)' : 'var(--bg-surface)',
                borderColor: selectMode ? 'var(--accent)' : 'var(--border-subtle)',
                color: selectMode ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              title="Select multiple books to delete or organize"
            >
              <CheckSquare size={14} />
              <span>{selectMode ? 'Done' : 'Select'}</span>
            </button>

            <div className="flex rounded-xl border p-0.5" style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}>
              <button
                onClick={() => setViewMode('grid')}
                className="cursor-pointer rounded-lg p-1.5"
                style={{ background: viewMode === 'grid' ? 'var(--accent-soft)' : 'transparent', color: viewMode === 'grid' ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                <LayoutGrid size={15} />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className="cursor-pointer rounded-lg p-1.5"
                style={{ background: viewMode === 'list' ? 'var(--accent-soft)' : 'transparent', color: viewMode === 'list' ? 'var(--accent)' : 'var(--text-muted)' }}
              >
                <List size={15} />
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Library or Stats Dashboard */}
        <div className="flex-1 overflow-y-auto px-6 py-5" onClick={() => menuBookId && setMenuBookId(null)}>
          {nav.type === 'stats' ? (
            <StatsDashboard
              books={books}
              sessions={sessions}
              totalHighlights={totalHighlights}
              onOpenBook={openBook}
            />
          ) : (
          <>
          {/* Recently Opened Hero Strip */}
          {nav.type === 'all' && recentBooks.length > 0 && !search && (
            <section className="mb-8">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                Continue Reading · Recently Opened
              </h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {recentBooks.slice(0, 3).map((b) => (
                  <button
                    key={b.id}
                    onClick={() => openBook(b)}
                    className="group flex cursor-pointer items-center gap-4 rounded-2xl border p-3 text-left transition hover:border-[var(--accent)]"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="w-16 shrink-0">
                      <BookCover book={b} showBadge={false} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold group-hover:text-[var(--accent)]">
                        {b.title}
                      </div>
                      <div className="mt-0.5 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                        {b.author}
                      </div>
                      <div className="mt-2.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-current/15">
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${Math.round(b.progress * 100)}%`, background: 'var(--accent)' }}
                          />
                        </div>
                        <span className="text-[11px] font-semibold" style={{ color: 'var(--accent)' }}>
                          {Math.round(b.progress * 100)}%
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span>{timeAgo(b.lastOpenedAt)}</span>
                        <span>{b.format} · {formatReadingTime(b.readingSeconds)}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Format Pills */}
          <div className="mb-5 flex flex-wrap gap-1.5">
            {FORMAT_FILTERS.map((fmt) => {
              const active = formatFilter === fmt
              return (
                <button
                  key={fmt}
                  onClick={() => setFormatFilter(fmt)}
                  className="cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition"
                  style={{
                    background: active ? 'var(--accent)' : 'var(--bg-surface)',
                    color: active ? '#fff' : 'var(--text-secondary)',
                    borderColor: active ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  {fmt}
                </button>
              )
            })}
          </div>

          {/* Empty State */}
          {filteredBooks.length === 0 ? (
            <div
              className="flex flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-20 text-center"
              style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
            >
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                <Upload size={26} />
              </div>
              <h3 className="text-lg font-semibold">
                {books.length === 0 ? 'Your shelf is ready' : 'No matching books'}
              </h3>
              <p className="mt-1.5 max-w-sm text-sm" style={{ color: 'var(--text-muted)' }}>
                {books.length === 0
                  ? 'Drop EPUB, PDF, MOBI, AZW3, FB2, CBZ, TXT, or Markdown files anywhere here — or click Add Books.'
                  : 'Try clearing your search or switching format filters.'}
              </p>
              {books.length === 0 && (
                <button
                  onClick={handleAddBooksClick}
                  className="mt-5 cursor-pointer rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
                  style={{ background: 'var(--accent)' }}
                >
                  Add Your First Book
                </button>
              )}
            </div>
          ) : viewMode === 'grid' ? (
            <div className="grid grid-cols-2 gap-x-5 gap-y-7 pb-20 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {filteredBooks.map((book) => {
                const isSelected = selectedIds.has(book.id)
                return (
                <div key={book.id} className="shelf-card-ledge group relative flex flex-col">
                  <button
                    onClick={() => (selectMode ? toggleSelect(book.id) : openBook(book))}
                    className={`relative z-10 w-full cursor-pointer rounded-lg transition duration-200 hover:-translate-y-1.5 ${
                      selectMode && isSelected ? 'ring-3 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--bg-app)]' : ''
                    }`}
                  >
                    <BookCover book={book} />
                    {selectMode && (
                      <div
                        className="absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-md border shadow-md backdrop-blur-md"
                        style={{
                          background: isSelected ? 'var(--accent)' : 'rgba(0,0,0,0.55)',
                          borderColor: isSelected ? 'var(--accent)' : 'rgba(255,255,255,0.45)',
                          color: '#fff',
                        }}
                      >
                        {isSelected ? <CheckSquare size={14} /> : <Square size={14} />}
                      </div>
                    )}
                  </button>
                  <div className="mt-2.5 flex items-start justify-between gap-1">
                    <div className="min-w-0 flex-1">
                      <button
                        onClick={() => openBook(book)}
                        className="line-clamp-1 cursor-pointer text-left text-sm font-semibold hover:text-[var(--accent)]"
                      >
                        {book.title}
                      </button>
                      <div className="line-clamp-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                        {book.author}
                      </div>
                      <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        {book.progress > 0 ? `${Math.round(book.progress * 100)}% read` : 'Unread'}
                      </div>
                    </div>

                    <div className="relative">
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setMenuBookId(menuBookId === book.id ? null : book.id)
                        }}
                        className="cursor-pointer rounded-lg p-1 opacity-60 hover:bg-[var(--bg-hover)] hover:opacity-100"
                      >
                        <MoreVertical size={15} />
                      </button>
                      {menuBookId === book.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 z-30 mt-1 w-48 rounded-xl border p-1.5 text-xs shadow-2xl"
                          style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
                        >
                          <button
                            onClick={() => {
                              toggleFavorite(book.id)
                              setMenuBookId(null)
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-[var(--bg-hover)]"
                          >
                            <Heart size={13} className={book.favorite ? 'fill-pink-500 text-pink-500' : ''} />
                            {book.favorite ? 'Remove Favorite' : 'Add to Favorites'}
                          </button>
                          <button
                            onClick={() => {
                              setEditingBook(book)
                              setMenuBookId(null)
                            }}
                            className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 hover:bg-[var(--bg-hover)]"
                          >
                            <Pencil size={13} /> Edit Title / Cover
                          </button>
                          {shelves.length > 0 && (
                            <div className="my-1 border-t pt-1" style={{ borderColor: 'var(--border-subtle)' }}>
                              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase" style={{ color: 'var(--text-muted)' }}>
                                Shelves
                              </div>
                              {shelves.map((sh) => {
                                const inShelf = book.shelfIds.includes(sh.id)
                                return (
                                  <button
                                    key={sh.id}
                                    onClick={() => toggleBookShelf(book.id, sh.id)}
                                    className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1.5 hover:bg-[var(--bg-hover)]"
                                  >
                                    <span className="truncate">{sh.name}</span>
                                    {inShelf && <CheckCircle2 size={13} style={{ color: 'var(--accent)' }} />}
                                  </button>
                                )
                              })}
                            </div>
                          )}
                          <button
                            onClick={() => deleteBook(book.id)}
                            className="mt-1 flex w-full cursor-pointer items-center gap-2 rounded-lg border-t px-2.5 py-2 text-red-400 hover:bg-red-500/10"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            <Trash2 size={13} /> Remove from Shelf
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                )
              })}
            </div>
          ) : (
            <div className="space-y-2 pb-20">
              {filteredBooks.map((book) => {
                const isSelected = selectedIds.has(book.id)
                return (
                <div
                  key={book.id}
                  onClick={() => (selectMode ? toggleSelect(book.id) : openBook(book))}
                  className="flex cursor-pointer items-center gap-4 rounded-xl border p-2.5 transition hover:border-[var(--accent)]"
                  style={{
                    background: isSelected && selectMode ? 'var(--accent-soft)' : 'var(--bg-surface)',
                    borderColor: isSelected && selectMode ? 'var(--accent)' : 'var(--border-subtle)',
                  }}
                >
                  {selectMode && (
                    <div style={{ color: isSelected ? 'var(--accent)' : 'var(--text-muted)' }}>
                      {isSelected ? <CheckSquare size={18} /> : <Square size={18} />}
                    </div>
                  )}
                  <div className="w-10 shrink-0">
                    <BookCover book={book} showBadge={false} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold">{book.title}</div>
                    <div className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                      {book.author}
                    </div>
                  </div>
                  <span className="rounded px-2 py-0.5 text-[11px] font-medium" style={{ background: 'var(--bg-elevated)', color: 'var(--text-secondary)' }}>
                    {book.format}
                  </span>
                  <span className="hidden w-16 text-right text-xs sm:inline" style={{ color: 'var(--text-muted)' }}>
                    {formatFileSize(book.fileSize)}
                  </span>
                  <span className="w-12 text-right text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                    {Math.round(book.progress * 100)}%
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleFavorite(book.id)
                    }}
                    className="cursor-pointer rounded p-1.5 hover:bg-[var(--bg-hover)]"
                  >
                    <Heart size={15} className={book.favorite ? 'fill-pink-500 text-pink-500' : 'opacity-40'} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteBook(book.id)
                    }}
                    className="cursor-pointer rounded p-1.5 opacity-40 hover:bg-red-500/10 hover:text-red-400 hover:opacity-100"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                )
              })}
            </div>
          )}
          </>
          )}
        </div>

        {/* Floating Bulk Action Bar when Multi-Select is active */}
        {selectMode && (
          <div
            className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2.5 rounded-2xl border px-4 py-2.5 shadow-2xl backdrop-blur-xl"
            style={{
              background: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <span className="text-xs font-semibold tabular-nums">
              {selectedIds.size} selected
            </span>
            <div className="h-4 w-px" style={{ background: 'var(--border-subtle)' }} />
            <button
              onClick={() => setSelectedIds(new Set(filteredBooks.map((b) => b.id)))}
              className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            >
              Select All
            </button>
            <button
              onClick={() => setSelectedIds(new Set())}
              className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)]"
            >
              Clear
            </button>
            {shelves.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) handleBulkAssignShelf(e.target.value)
                }}
                disabled={selectedIds.size === 0}
                className="cursor-pointer rounded-lg border px-2 py-1.5 text-xs outline-none disabled:opacity-40"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="">Move to shelf…</option>
                {shelves.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={handleBulkMarkFinished}
              disabled={selectedIds.size === 0}
              className="cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-medium hover:bg-[var(--bg-hover)] disabled:opacity-40"
            >
              Mark Finished
            </button>
            <button
              onClick={handleBulkDelete}
              disabled={selectedIds.size === 0}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-red-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-red-600 disabled:opacity-40"
            >
              <Trash2 size={13} /> Delete
            </button>
            <button
              onClick={exitSelectMode}
              className="cursor-pointer rounded-lg p-1.5 opacity-70 hover:bg-[var(--bg-hover)] hover:opacity-100"
              title="Exit Select Mode"
            >
              <X size={15} />
            </button>
          </div>
        )}
      </main>

      {/* Edit Book Metadata Modal */}
      {editingBook && (
        <EditBookModal
          book={editingBook}
          onClose={() => setEditingBook(null)}
          onSave={async (patch) => {
            const updated = { ...editingBook, ...patch }
            await db.saveBook(updated)
            setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
          }}
        />
      )}

      {/* Drag Overlay */}
      {isDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="rounded-3xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)] px-12 py-10 text-center shadow-2xl">
            <Upload size={40} className="mx-auto mb-3" style={{ color: 'var(--accent)' }} />
            <p className="text-lg font-bold">Drop books to add to MoonShelf</p>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              EPUB, PDF, MOBI, AZW3, FB2, CBZ, TXT, Markdown
            </p>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
