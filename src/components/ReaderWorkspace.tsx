import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Crop,
  Download,
  ExternalLink,
  Highlighter,
  List,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PenTool,
  Play,
  Pause,
  Quote,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import type {
  BookRecord,
  BookmarkRecord,
  CustomFontRecord,
  HighlightRecord,
  ReaderSettings,
  SearchHit,
} from '../types'
import { db } from '../db'
import {
  BOOK_THEMES,
  FONT_OPTIONS,
  HIGHLIGHT_COLORS,
  resolveBookTheme,
} from '../themes'
import { FoliateReader, type FoliateReaderHandle, type TocItem } from './FoliateReader'
import { ContinuousBookReader, type ContinuousReaderHandle } from './ContinuousBookReader'
import { PdfReader, type PdfReaderHandle } from './PdfReader'
import { CbrReader, type CbrReaderHandle } from './CbrReader'
import { TextReader } from './TextReader'
import { StudyStudioWindow } from './StudyStudioWindow'
import { formatReadingTime } from '../lib/bookUtils'
import { playPaperRustle } from '../lib/paperSound'

interface Props {
  book: BookRecord
  buffer: ArrayBuffer
  allBooks: BookRecord[]
  isDarkApp: boolean
  settings: ReaderSettings
  bookmarks: BookmarkRecord[]
  highlights: HighlightRecord[]
  customFonts: CustomFontRecord[]
  onBack: () => void
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void
  onUpdateBookProgress: (patch: Partial<BookRecord>) => void
  onAddBookmark: (bm: BookmarkRecord) => void
  onDeleteBookmark: (id: string) => void
  onAddHighlight: (hl: HighlightRecord) => void
  onDeleteHighlight: (id: string) => void
  onAddCustomFont: (font: CustomFontRecord) => void
  onLoadBookBuffer: (book: BookRecord) => Promise<ArrayBuffer | null>
}

type SidePanel = 'none' | 'toc' | 'search' | 'annotations' | 'settings'

export const ReaderWorkspace: React.FC<Props> = ({
  book,
  buffer,
  allBooks,
  isDarkApp,
  settings,
  bookmarks,
  highlights,
  customFonts,
  onBack,
  onUpdateSettings,
  onUpdateBookProgress,
  onAddBookmark,
  onDeleteBookmark,
  onAddHighlight,
  onDeleteHighlight,
  onAddCustomFont,
  onLoadBookBuffer,
}) => {
  const foliateRef = useRef<FoliateReaderHandle>(null)
  const continuousRef = useRef<ContinuousReaderHandle>(null)
  const pdfRef = useRef<PdfReaderHandle>(null)
  const cbrRef = useRef<CbrReaderHandle>(null)
  const [panel, setPanel] = useState<SidePanel>('none')
  const [toc, setToc] = useState<TocItem[]>([])
  const [progress, setProgress] = useState(book.progress)
  const [chapter, setChapter] = useState(book.currentChapter || '')
  const [currentLocator, setCurrentLocator] = useState(book.locator || '')
  const [currentPage, setCurrentPage] = useState(book.currentPage || 1)
  const [totalPages, setTotalPages] = useState(book.totalPages || 0)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [peekTop, setPeekTop] = useState(false)
  const [peekBottom, setPeekBottom] = useState(false)
  const [rulerY, setRulerY] = useState(260)
  const [selection, setSelection] = useState<{
    text: string
    locator: string
    rect: DOMRect
    type?: 'text' | 'area'
    imageDataUrl?: string
  } | null>(null)
  const [areaSelectMode, setAreaSelectMode] = useState(false)
  const [studyStudioOpen, setStudyStudioOpen] = useState(false)
  const [moreMenuOpen, setMoreMenuOpen] = useState(false)
  const [copiedSel, setCopiedSel] = useState(false)
  const [linkMenu, setLinkMenu] = useState<{
    href: string
    isExternal: boolean
    x: number
    y: number
    sectionIndex?: number
  } | null>(null)
  const [lightboxImage, setLightboxImage] = useState<{ url: string; title: string } | null>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [showNoteInput, setShowNoteInput] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchHits, setSearchHits] = useState<SearchHit[]>([])
  const [searching, setSearching] = useState(false)
  const [searchedOnce, setSearchedOnce] = useState(false)
  const [jumpStack, setJumpStack] = useState<{ label: string; locator: string; page?: number; progress: number }[]>([])
  const [splitPickerOpen, setSplitPickerOpen] = useState(false)
  const [splitBook, setSplitBook] = useState<BookRecord | null>(null)
  const [splitBuffer, setSplitBuffer] = useState<ArrayBuffer | null>(null)
  const sessionSecondsRef = useRef(0)
  const fontInputRef = useRef<HTMLInputElement>(null)

  const bookTheme = resolveBookTheme(settings)
  const isPdf = book.format === 'PDF'
  const isCbr = book.format === 'CBR'
  const isTxt = book.format === 'TXT' || book.format === 'MD'
  const isContinuous = !isPdf && !isCbr && !isTxt && settings.flow === 'scrolled'

  const getActiveRef = () => (isContinuous ? continuousRef.current : foliateRef.current)

  // Live reading timer + daily session heatmap logging
  useEffect(() => {
    const id = window.setInterval(() => {
      sessionSecondsRef.current += 15
      onUpdateBookProgress({
        readingSeconds: (book.readingSeconds || 0) + sessionSecondsRef.current,
      })
      const today = new Date().toISOString().slice(0, 10)
      db.addSessionSeconds(today, 15).catch(() => {})
    }, 15_000)
    return () => window.clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setPanel('search')
        return
      }
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return
      }
      if (e.key === 'ArrowRight' || e.key === 'j') {
        if (settings.paperSound) playPaperRustle(0.06)
        isPdf ? pdfRef.current?.next() : isCbr ? cbrRef.current?.next() : getActiveRef()?.next()
      } else if (e.key === 'ArrowLeft' || e.key === 'k') {
        if (settings.paperSound) playPaperRustle(0.06)
        isPdf ? pdfRef.current?.prev() : isCbr ? cbrRef.current?.prev() : getActiveRef()?.prev()
      } else if (e.key === 'n' || e.key === 'N') {
        setStudyStudioOpen((prev) => !prev)
      } else if (e.key === 't' || e.key === 'T') {
        const idx = BOOK_THEMES.findIndex((t) => t.id === settings.bookThemeId)
        const next = BOOK_THEMES[(idx + 1) % BOOK_THEMES.length]
        onUpdateSettings({ bookThemeId: next.id })
      } else if (e.key === 'b' || e.key === 'B') {
        handleQuickBookmark()
      } else if (e.key === '=' || e.key === '+') {
        if (!isPdf && !isCbr) {
          onUpdateSettings({ fontSize: Math.min(34, settings.fontSize + 1) })
        }
      } else if (e.key === '-') {
        if (!isPdf && !isCbr) {
          onUpdateSettings({ fontSize: Math.max(12, settings.fontSize - 1) })
        }
      } else if (e.key === 'a' || e.key === 'A') {
        if (isPdf) setAreaSelectMode((prev) => !prev)
      } else if (e.key === 'f' || e.key === 'F') {
        handleFullscreen()
      } else if (e.key === 'w' || e.key === 'W') {
        onUpdateSettings({ fullWidth: !settings.fullWidth })
      } else if (e.key === ' ') {
        if (isTxt || isPdf || settings.flow === 'scrolled') {
          e.preventDefault()
          onUpdateSettings({ autoScrollSpeed: settings.autoScrollSpeed > 0 ? 0 : 1.5 })
        }
      } else if ((e.altKey && e.key === 'ArrowLeft') || e.key === 'Backspace') {
        if (jumpStack.length > 0) {
          e.preventDefault()
          handleJumpBack()
        }
      } else if (e.key === 'Escape') {
        if (linkMenu) setLinkMenu(null)
        else if (moreMenuOpen) setMoreMenuOpen(false)
        else if (lightboxImage) setLightboxImage(null)
        else if (selection) setSelection(null)
        else if (areaSelectMode) setAreaSelectMode(false)
        else if (studyStudioOpen) setStudyStudioOpen(false)
        else if (splitPickerOpen) setSplitPickerOpen(false)
        else if (panel !== 'none') setPanel('none')
        else if (isFullscreen) handleFullscreen()
        else if (splitBook) {
          setSplitBook(null)
          setSplitBuffer(null)
        } else {
          onBack()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    const onBlur = () => {
      if (panel === 'none') {
        setPeekTop(false)
        setPeekBottom(false)
      }
    }
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', onBlur)
    }
  })

  const handleFullscreen = async () => {
    if (window.electronAPI?.isElectron) {
      const next = await window.electronAPI.toggleFullscreen()
      setIsFullscreen(next)
    } else if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen().catch(() => {})
      setIsFullscreen(true)
    } else {
      await document.exitFullscreen().catch(() => {})
      setIsFullscreen(false)
    }
  }

  const isCurrentBookmarked = bookmarks.some((b) => b.locator && b.locator === currentLocator)

  const handleQuickBookmark = () => {
    if (settings.paperSound) playPaperRustle(0.09)
    if (isCurrentBookmarked) {
      const existing = bookmarks.find((b) => b.locator === currentLocator)
      if (existing) onDeleteBookmark(existing.id)
      return
    }
    onAddBookmark({
      id: `bm_${Date.now()}`,
      bookId: book.id,
      locator: currentLocator || (isPdf ? String(currentPage) : String(progress.toFixed(4))),
      label: isPdf
        ? `Page ${currentPage}`
        : chapter || `${Math.round(progress * 100)}% through book`,
      progress,
      createdAt: Date.now(),
    })
  }

  const handleCreateHighlight = (color: HighlightRecord['color']) => {
    if (!selection) return
    onAddHighlight({
      id: `hl_${Date.now()}`,
      bookId: book.id,
      locator: selection.locator,
      text: selection.text,
      note: noteDraft.trim() || undefined,
      color,
      chapter: chapter || undefined,
      type: selection.type || 'text',
      imageDataUrl: selection.imageDataUrl,
      createdAt: Date.now(),
    })
    try {
      window.getSelection()?.removeAllRanges()
    } catch {
      // ignore
    }
    setSelection(null)
    setNoteDraft('')
    setShowNoteInput(false)
  }

  const triggerCopyFeedback = () => {
    setCopiedSel(true)
    window.setTimeout(() => setCopiedSel(false), 1600)
  }

  const handleCopyDataUrl = async (dataUrl: string) => {
    try {
      const res = await fetch(dataUrl)
      const blob = await res.blob()
      const pngBlob = blob.type === 'image/png' ? blob : await new Promise<Blob>((resolve) => {
        const img = new Image()
        img.onload = () => {
          const c = document.createElement('canvas')
          c.width = img.width
          c.height = img.height
          c.getContext('2d')?.drawImage(img, 0, 0)
          c.toBlob((b) => resolve(b || blob), 'image/png')
        }
        img.onerror = () => resolve(blob)
        img.src = dataUrl
      })
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })])
    } catch {
      // ignore clipboard errors
    }
  }

  const runSearch = async () => {
    const q = searchQuery.trim()
    if (!q) return
    setSearching(true)
    setSearchedOnce(true)
    try {
      if (isPdf && pdfRef.current) {
        setSearchHits(await pdfRef.current.search(q))
      } else if (isContinuous && continuousRef.current) {
        setSearchHits(await continuousRef.current.search(q))
      } else {
        setSearchHits([])
      }
    } finally {
      setSearching(false)
    }
  }

  const pushJumpSpot = () => {
    const label = isPdf ? `Page ${currentPage}` : chapter || `${Math.round(progress * 100)}%`
    setJumpStack((prev) => [
      ...prev.slice(-9),
      { label, locator: currentLocator, page: currentPage, progress },
    ])
  }

  const handleJumpBack = () => {
    if (jumpStack.length === 0) return
    const last = jumpStack[jumpStack.length - 1]
    setJumpStack((prev) => prev.slice(0, -1))
    if (isPdf) {
      pdfRef.current?.goToPage(last.page || 1)
    } else if (last.locator) {
      getActiveRef()?.goTo(last.locator)
    } else if (isContinuous) {
      continuousRef.current?.goToFraction(last.progress)
    }
  }

  const handleUploadFont = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      const dataUrl = String(reader.result || '')
      if (!dataUrl) return
      const cleanName = file.name.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[_-]+/g, ' ').trim()
      const family = `CustomFont_${Date.now()}`
      const rec: CustomFontRecord = {
        id: family,
        name: cleanName || 'Custom Font',
        family,
        dataUrl,
        createdAt: Date.now(),
      }
      onAddCustomFont(rec)
      onUpdateSettings({ fontFamily: `"${family}", Georgia, serif` })
    }
    reader.readAsDataURL(file)
  }

  // Moon+ Reader Quote Card PNG generator
  const handleQuoteCard = async (quoteText: string) => {
    const canvas = document.createElement('canvas')
    const w = 1080
    const h = 1080
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.fillStyle = bookTheme.bg
    ctx.fillRect(0, 0, w, h)

    // Subtle decorative border
    ctx.strokeStyle = bookTheme.accent
    ctx.globalAlpha = 0.35
    ctx.lineWidth = 4
    ctx.strokeRect(48, 48, w - 96, h - 96)
    ctx.globalAlpha = 1

    // Quote mark
    ctx.fillStyle = bookTheme.accent
    ctx.font = 'bold 120px Georgia, serif'
    ctx.fillText('“', 96, 190)

    // Word-wrap quote body
    ctx.fillStyle = settings.fontColorOverride || bookTheme.fg
    ctx.font = '38px Georgia, serif'
    const words = quoteText.split(/\s+/)
    const lines: string[] = []
    let line = ''
    for (const word of words) {
      const test = line ? `${line} ${word}` : word
      if (ctx.measureText(test).width > w - 210) {
        if (line) lines.push(line)
        line = word
      } else {
        line = test
      }
      if (lines.length >= 13) break
    }
    if (line && lines.length < 14) lines.push(line)
    if (lines.length === 14) lines[13] = `${lines[13].slice(0, -3)}…`

    let y = 260
    for (const l of lines) {
      ctx.fillText(l, 105, y)
      y += 54
    }

    // Book footer attribution
    ctx.fillStyle = bookTheme.accent
    ctx.fillRect(105, h - 190, 80, 4)
    ctx.fillStyle = settings.fontColorOverride || bookTheme.fg
    ctx.font = 'bold 28px Inter, sans-serif'
    ctx.fillText(book.title.slice(0, 52), 105, h - 140)
    ctx.globalAlpha = 0.65
    ctx.font = '22px Inter, sans-serif'
    ctx.fillText(book.author.slice(0, 60), 105, h - 102)
    ctx.globalAlpha = 1

    const dataUrl = canvas.toDataURL('image/png')
    await handleCopyDataUrl(dataUrl)
    triggerCopyFeedback()
  }

  const openSplitBook = async (target: BookRecord) => {
    setSplitPickerOpen(false)
    const buf = await onLoadBookBuffer(target)
    if (buf) {
      setSplitBook(target)
      setSplitBuffer(buf)
    }
  }

  const handleExportHighlights = async () => {
    const lines = [
      `# ${book.title}`,
      `**Author:** ${book.author}`,
      `**Progress:** ${Math.round(progress * 100)}%`,
      '',
      '## Highlights & Notes',
      '',
      ...highlights.map((h) => {
        const parts = [`> ${h.text}`]
        if (h.note) parts.push(`\n**Note:** ${h.note}`)
        parts.push(`\n*${h.chapter || 'Passage'} • ${new Date(h.createdAt).toLocaleDateString()}*\n`)
        return parts.join('\n')
      }),
    ]
    const md = lines.join('\n')
    const fileName = `${book.title.replace(/[^a-z0-9]+/gi, '_')}_highlights.md`
    if (window.electronAPI?.isElectron) {
      await window.electronAPI.saveExport(fileName, md)
    } else {
      const blob = new Blob([md], { type: 'text/markdown' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.click()
      URL.revokeObjectURL(url)
    }
  }

  const activeTocRef = useRef<HTMLButtonElement | null>(null)

  // Auto-scroll TOC sidebar straight to the active chapter when opened
  useEffect(() => {
    if (panel === 'toc' && activeTocRef.current) {
      requestAnimationFrame(() => {
        activeTocRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      })
    }
  }, [panel])

  const renderTocItems = (items: TocItem[], depth = 0) =>
    items.map((item, i) => {
      const isCurrent = Boolean(chapter && item.label.trim() === chapter.trim())
      return (
        <div key={`${item.href}_${i}`}>
          <button
            ref={isCurrent ? activeTocRef : undefined}
            onClick={() => {
              if (!item.href) return
              pushJumpSpot()
              if (isPdf && item.href.startsWith('pdfpage:')) {
                const parts = item.href.slice(8).split(':')
                const p = parseInt(parts[0], 10)
                const yRatio = parts[1] ? parseFloat(parts[1]) : 0
                if (!Number.isNaN(p)) pdfRef.current?.goToPage(p, Number.isNaN(yRatio) ? 0 : yRatio)
              } else {
                getActiveRef()?.goTo(item.href)
              }
              setPanel('none')
            }}
            className="flex w-full cursor-pointer items-center gap-2 rounded-lg border-l-2 px-3 py-2 text-left text-sm transition hover:bg-[var(--bg-hover)]"
            style={{
              paddingLeft: `${12 + depth * 14}px`,
              borderLeftColor: isCurrent ? 'var(--accent)' : 'transparent',
              background: isCurrent ? 'var(--accent-soft)' : 'transparent',
              color: isCurrent ? 'var(--accent)' : 'var(--text-primary)',
              fontWeight: isCurrent ? 600 : 400,
            }}
          >
            <span className="line-clamp-2 flex-1">{item.label}</span>
            {isCurrent && (
              <span className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider" style={{ background: 'var(--accent)', color: '#fff' }}>
                Now
              </span>
            )}
          </button>
          {item.subitems?.length ? renderTocItems(item.subitems, depth + 1) : null}
        </div>
      )
    })

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden"
      style={{ background: 'var(--bg-app)', color: 'var(--text-primary)' }}
      onMouseMove={(e) => {
        if (settings.readingRuler) setRulerY(e.clientY)
        setPeekTop(e.clientY <= 56)
        setPeekBottom(e.clientY >= window.innerHeight - 48)
      }}
      onMouseLeave={() => {
        setPeekTop(false)
        setPeekBottom(false)
      }}
      onClick={() => {
        if (linkMenu) setLinkMenu(null)
        if (moreMenuOpen) setMoreMenuOpen(false)
      }}
    >
      {/* Invisible edge hover sensors so bars ALWAYS reveal over both panes and iframes */}
      <div
        className="fixed inset-x-0 top-0 z-40 h-5"
        onMouseEnter={() => setPeekTop(true)}
      />
      <div
        className="fixed inset-x-0 bottom-0 z-40 h-5"
        onMouseEnter={() => setPeekBottom(true)}
      />

      {/* Top Reader Toolbar (clean, balanced, auto-hides — hover top edge to reveal) */}
      <header
        onMouseEnter={() => setPeekTop(true)}
        onMouseLeave={() => { if (panel === 'none' && !moreMenuOpen) setPeekTop(false) }}
        className="fixed inset-x-0 top-0 z-50 flex h-13 shrink-0 items-center justify-between gap-4 border-b px-4 shadow-lg backdrop-blur-xl transition-transform duration-200"
        style={{
          background: 'var(--bg-sidebar)',
          borderColor: 'var(--border-subtle)',
          transform: peekTop || panel !== 'none' || moreMenuOpen ? 'translateY(0)' : 'translateY(-100%)',
        }}
      >
        {/* Left: Back + Title */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <button
            onClick={onBack}
            className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium transition hover:bg-[var(--bg-hover)]"
          >
            <ArrowLeft size={16} />
            <span className="hidden sm:inline">Shelf</span>
          </button>
          <div className="h-5 w-px shrink-0" style={{ background: 'var(--border-subtle)' }} />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{book.title}</div>
            <div className="truncate text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {isPdf
                ? `Page ${currentPage} of ${totalPages || '?'}`
                : chapter || book.author}
              {' · '}
              {Math.round(progress * 100)}%
              {' · '}
              {formatReadingTime((book.readingSeconds || 0) + sessionSecondsRef.current)}
            </div>
          </div>
        </div>

        {/* Center: Clean Format Mode / Zoom Segmented Pill */}
        {!isPdf && !isTxt && !isCbr && (
          <div
            className="hidden shrink-0 items-center rounded-xl p-0.5 text-[11px] font-medium sm:flex"
            style={{ background: 'var(--bg-elevated)' }}
          >
            <button
              onClick={() => onUpdateSettings({ flow: 'scrolled' })}
              className="cursor-pointer rounded-lg px-3 py-1 transition"
              style={{
                background: settings.flow === 'scrolled' ? 'var(--accent)' : 'transparent',
                color: settings.flow === 'scrolled' ? '#fff' : 'var(--text-secondary)',
              }}
              title="Continuous Whole-Book Scroll"
            >
              Scroll
            </button>
            <button
              onClick={() => onUpdateSettings({ flow: 'paginated' })}
              className="cursor-pointer rounded-lg px-3 py-1 transition"
              style={{
                background: settings.flow === 'paginated' ? 'var(--accent)' : 'transparent',
                color: settings.flow === 'paginated' ? '#fff' : 'var(--text-secondary)',
              }}
              title="Paginated Book Mode"
            >
              Page
            </button>
          </div>
        )}

        {isPdf && (
          <div className="hidden shrink-0 items-center gap-0.5 rounded-xl p-0.5 md:flex" style={{ background: 'var(--bg-elevated)' }}>
            <button
              onClick={() => onUpdateSettings({ fullWidth: false, pdfZoom: Math.max(0.6, +(settings.pdfZoom - 0.15).toFixed(2)) })}
              className="cursor-pointer rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
              title="Zoom Out"
            >
              <ZoomOut size={15} />
            </button>
            <button
              onClick={() => onUpdateSettings({ fullWidth: !settings.fullWidth })}
              className="cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
              style={{ color: settings.fullWidth ? 'var(--accent)' : undefined }}
              title="Toggle Fit Width (W)"
            >
              {settings.fullWidth ? 'Fit' : `${Math.round(settings.pdfZoom * 100)}%`}
            </button>
            <button
              onClick={() => onUpdateSettings({ fullWidth: false, pdfZoom: Math.min(5.0, +(settings.pdfZoom + 0.2).toFixed(2)) })}
              className="cursor-pointer rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
              title="Zoom In"
            >
              <ZoomIn size={15} />
            </button>
          </div>
        )}

        {/* Right: Primary Actions + Clean More (⋯) Menu */}
        <div className="relative flex flex-1 items-center justify-end gap-1">
          <button
            onClick={() => setPanel(panel === 'search' ? 'none' : 'search')}
            className={`cursor-pointer rounded-lg p-2 transition hover:bg-[var(--bg-hover)] ${
              panel === 'search' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : ''
            }`}
            title="Search in Book (Ctrl+F)"
          >
            <Search size={17} />
          </button>

          {!isTxt && !isCbr && (
            <button
              onClick={() => setPanel(panel === 'toc' ? 'none' : 'toc')}
              className={`cursor-pointer rounded-lg p-2 transition hover:bg-[var(--bg-hover)] ${
                panel === 'toc' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : ''
              }`}
              title="Table of Contents"
            >
              <List size={17} />
            </button>
          )}

          <button
            onClick={() => setPanel(panel === 'annotations' ? 'none' : 'annotations')}
            className={`cursor-pointer rounded-lg p-2 transition hover:bg-[var(--bg-hover)] ${
              panel === 'annotations' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : ''
            }`}
            title="Bookmarks & Highlights"
          >
            <Highlighter size={17} />
          </button>

          <button
            onClick={() => setStudyStudioOpen((prev) => !prev)}
            className={`cursor-pointer rounded-lg p-2 transition hover:bg-[var(--bg-hover)] ${
              studyStudioOpen ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : ''
            }`}
            title="Study Studio — Floating Markdown & Excalidraw Notes (N)"
          >
            <PenTool size={17} />
          </button>

          <button
            onClick={handleQuickBookmark}
            className="cursor-pointer rounded-lg p-2 transition hover:bg-[var(--bg-hover)]"
            style={{ color: isCurrentBookmarked ? 'var(--accent)' : undefined }}
            title="Bookmark this spot (B)"
          >
            {isCurrentBookmarked ? <BookmarkCheck size={17} /> : <Bookmark size={17} />}
          </button>

          <button
            onClick={() => setPanel(panel === 'settings' ? 'none' : 'settings')}
            className={`cursor-pointer rounded-lg p-2 transition hover:bg-[var(--bg-hover)] ${
              panel === 'settings' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : ''
            }`}
            title="Themes, Fonts & Reading Controls (T)"
          >
            <SlidersHorizontal size={17} />
          </button>

          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation()
                setMoreMenuOpen((prev) => !prev)
              }}
              className={`cursor-pointer rounded-lg p-2 transition hover:bg-[var(--bg-hover)] ${
                moreMenuOpen || areaSelectMode || splitBook || settings.autoScrollSpeed > 0
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : ''
              }`}
              title="More Tools"
            >
              <MoreHorizontal size={17} />
            </button>

            {moreMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 mt-2 w-56 rounded-xl border p-1.5 text-xs shadow-2xl backdrop-blur-xl"
                style={{
                  background: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {isPdf && (
                  <button
                    onClick={() => {
                      setAreaSelectMode((prev) => !prev)
                      setMoreMenuOpen(false)
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 hover:bg-[var(--bg-hover)]"
                  >
                    <span className="flex items-center gap-2">
                      <Crop size={14} /> Area Snapshot
                    </span>
                    <span className="text-[10px] opacity-60">
                      {areaSelectMode ? 'On · A' : 'A'}
                    </span>
                  </button>
                )}

                <button
                  onClick={() => {
                    setMoreMenuOpen(false)
                    if (splitBook) {
                      setSplitBook(null)
                      setSplitBuffer(null)
                    } else {
                      setSplitPickerOpen(true)
                    }
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex items-center gap-2">
                    <Columns2 size={14} /> {splitBook ? 'Close Split View' : 'Split-Screen Read'}
                  </span>
                </button>

                <button
                  onClick={() => {
                    onUpdateSettings({
                      autoScrollSpeed: settings.autoScrollSpeed > 0 ? 0 : 1.5,
                    })
                    setMoreMenuOpen(false)
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex items-center gap-2">
                    {settings.autoScrollSpeed > 0 ? <Pause size={14} /> : <Play size={14} />}
                    {settings.autoScrollSpeed > 0 ? 'Pause Auto-Scroll' : 'Start Auto-Scroll'}
                  </span>
                  <span className="text-[10px] opacity-60">Space</span>
                </button>

                <button
                  onClick={() => {
                    setMoreMenuOpen(false)
                    handleFullscreen()
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-lg px-3 py-2 hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex items-center gap-2">
                    {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  </span>
                  <span className="text-[10px] opacity-60">F</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Reader Stage */}
      <div className="relative flex flex-1 overflow-hidden">
        <div className="relative flex-1 overflow-hidden">
          {isPdf ? (
            <PdfReader
              ref={pdfRef}
              book={book}
              buffer={buffer}
              settings={settings}
              highlights={highlights}
              areaSelectMode={areaSelectMode}
              onTocLoaded={setToc}
              onLinkContextMenu={(menu) => setLinkMenu(menu)}
              onSelection={(sel) => {
                setSelection(sel)
                setShowNoteInput(false)
              }}
              onRelocate={(p) => {
                setCurrentLocator(p.locator)
                setProgress(p.progress)
                setCurrentPage(p.currentPage)
                setTotalPages(p.totalPages)
                if (p.chapter) setChapter(p.chapter)
                onUpdateBookProgress({
                  locator: p.locator,
                  progress: p.progress,
                  currentPage: p.currentPage,
                  totalPages: p.totalPages,
                  currentChapter: p.chapter,
                  status: p.progress >= 0.99 ? 'finished' : 'reading',
                })
              }}
            />
          ) : isCbr ? (
            <CbrReader
              ref={cbrRef}
              book={book}
              buffer={buffer}
              settings={settings}
              onCoverExtracted={(coverDataUrl) => onUpdateBookProgress({ coverDataUrl })}
              onRelocate={(p) => {
                setCurrentLocator(p.locator)
                setProgress(p.progress)
                setCurrentPage(p.currentPage)
                setTotalPages(p.totalPages)
                onUpdateBookProgress({
                  locator: p.locator,
                  progress: p.progress,
                  currentPage: p.currentPage,
                  totalPages: p.totalPages,
                  status: p.progress >= 0.99 ? 'finished' : 'reading',
                })
              }}
            />
          ) : isTxt ? (
            <TextReader
              book={book}
              buffer={buffer}
              settings={settings}
              onRelocate={(p) => {
                setCurrentLocator(p.locator)
                setProgress(p.progress)
                onUpdateBookProgress({
                  locator: p.locator,
                  progress: p.progress,
                  status: p.progress >= 0.99 ? 'finished' : 'reading',
                })
              }}
            />
          ) : isContinuous ? (
            <ContinuousBookReader
              ref={continuousRef}
              book={book}
              buffer={buffer}
              settings={settings}
              onTocLoaded={setToc}
              onBeforeNavigate={pushJumpSpot}
              onLinkContextMenu={(menu) => setLinkMenu(menu)}
              onSelection={(sel) => {
                setSelection(sel)
                setShowNoteInput(false)
              }}
              onRelocate={(p) => {
                if (p.locator) setCurrentLocator(p.locator)
                setProgress(p.progress)
                if (p.chapter) setChapter(p.chapter)
                onUpdateBookProgress({
                  locator: p.locator,
                  progress: p.progress,
                  currentChapter: p.chapter,
                  status: p.progress >= 0.98 ? 'finished' : 'reading',
                })
              }}
            />
          ) : (
            <FoliateReader
              ref={foliateRef}
              book={book}
              buffer={buffer}
              settings={settings}
              highlights={highlights}
              onTocLoaded={setToc}
              onLinkContextMenu={(menu) => setLinkMenu(menu)}
              onSelection={(sel) => {
                setSelection(sel)
                setShowNoteInput(false)
              }}
              onRelocate={(p) => {
                if (p.locator) setCurrentLocator(p.locator)
                setProgress(p.progress)
                if (p.chapter) setChapter(p.chapter)
                onUpdateBookProgress({
                  locator: p.locator,
                  progress: p.progress,
                  currentChapter: p.chapter,
                  status: p.progress >= 0.98 ? 'finished' : 'reading',
                })
              }}
            />
          )}

          {/* Side Tap Zones for paginated mode */}
          {!isTxt && (isPdf || settings.flow === 'paginated') && (
            <>
              <button
                onClick={() => (isPdf ? pdfRef.current?.prev() : foliateRef.current?.prev())}
                aria-label="Previous Page"
                className="group absolute inset-y-0 left-0 flex w-14 cursor-pointer items-center justify-start pl-2 opacity-0 transition hover:opacity-100"
              >
                <span className="rounded-full bg-black/45 p-2 text-white backdrop-blur-sm">
                  <ChevronLeft size={20} />
                </span>
              </button>
              <button
                onClick={() => (isPdf ? pdfRef.current?.next() : foliateRef.current?.next())}
                aria-label="Next Page"
                className="group absolute inset-y-0 right-0 flex w-14 cursor-pointer items-center justify-end pr-2 opacity-0 transition hover:opacity-100"
              >
                <span className="rounded-full bg-black/45 p-2 text-white backdrop-blur-sm">
                  <ChevronRight size={20} />
                </span>
              </button>
            </>
          )}

          {/* Paper Texture Overlay (pure CSS/SVG, 0% idle CPU — subtle on both light & dark themes) */}
          {bookTheme.texture && (
            <div
              className={`pointer-events-none absolute inset-0 z-10 ${
                bookTheme.texture === 'laid'
                  ? 'paper-texture-laid'
                  : bookTheme.texture === 'washi'
                    ? 'paper-texture-washi'
                    : bookTheme.texture === 'speckle'
                      ? 'paper-texture-speckle'
                      : 'paper-texture-grain'
              }`}
              style={{
                mixBlendMode: bookTheme.isDark ? 'screen' : 'multiply',
                opacity: bookTheme.isDark ? 0.35 : 1,
                filter: bookTheme.isDark ? 'invert(1)' : undefined,
              }}
            />
          )}

          {/* Warm Reading-Lamp Vignette */}
          {settings.lampVignette && (
            <div
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                background: bookTheme.isDark
                  ? 'radial-gradient(ellipse at center, rgba(255,220,170,0.03) 0%, rgba(0,0,0,0) 58%, rgba(0,0,0,0.38) 100%)'
                  : 'radial-gradient(ellipse at center, rgba(255,250,235,0.06) 0%, rgba(120,90,40,0) 60%, rgba(70,48,20,0.16) 100%)',
              }}
            />
          )}

          {/* Dynamic Stacked Physical Page Edges (shifts thickness with reading progress) */}
          {settings.pageEdges && (
            <>
              <div
                className="pointer-events-none fixed inset-y-0 left-0 z-30 transition-all duration-300"
                style={{
                  width: `${Math.round(4 + progress * 12)}px`,
                  background: bookTheme.isDark
                    ? 'repeating-linear-gradient(90deg, rgba(255,255,255,0.12) 0px, rgba(255,255,255,0.03) 1px, rgba(0,0,0,0.2) 2px)'
                    : 'repeating-linear-gradient(90deg, rgba(90,70,45,0.22) 0px, rgba(255,252,245,0.65) 1px, rgba(90,70,45,0.1) 2px)',
                  boxShadow: bookTheme.isDark ? 'inset -4px 0 8px rgba(0,0,0,0.7)' : 'inset -4px 0 8px rgba(60,40,15,0.18)',
                }}
              />
              <div
                className="pointer-events-none fixed inset-y-0 right-0 z-30 transition-all duration-300"
                style={{
                  width: `${Math.round(4 + (1 - progress) * 12)}px`,
                  background: bookTheme.isDark
                    ? 'repeating-linear-gradient(90deg, rgba(0,0,0,0.2) 0px, rgba(255,255,255,0.03) 1px, rgba(255,255,255,0.12) 2px)'
                    : 'repeating-linear-gradient(90deg, rgba(90,70,45,0.1) 0px, rgba(255,252,245,0.65) 1px, rgba(90,70,45,0.22) 2px)',
                  boxShadow: bookTheme.isDark ? 'inset 4px 0 8px rgba(0,0,0,0.7)' : 'inset 4px 0 8px rgba(60,40,15,0.18)',
                }}
              />
            </>
          )}

          {/* Physical Crimson Silk Ribbon Bookmark */}
          {isCurrentBookmarked && (
            <button
              onClick={handleQuickBookmark}
              title="Bookmarked! Click to remove ribbon (B)"
              className="silk-ribbon fixed top-0 right-8 z-40 cursor-pointer border-0 hover:translate-y-1"
              aria-label="Remove bookmark ribbon"
            />
          )}

          {/* Reading Ruler Focus Line */}
          {settings.readingRuler && (
            <div
              className="pointer-events-none absolute inset-x-0 z-10 h-14 border-y border-indigo-400/50 bg-indigo-400/10"
              style={{ top: Math.max(0, rulerY - 82) }}
            />
          )}

          {/* Blue-light warmth filter overlay */}
          {settings.warmth > 0 && (
            <div
              className="pointer-events-none absolute inset-0 z-10"
              style={{
                background: `rgba(255, 160, 48, ${settings.warmth})`,
                mixBlendMode: 'multiply',
              }}
            />
          )}

          {/* Extra dim night overlay */}
          {settings.dimOverlay > 0 && (
            <div
              className="pointer-events-none absolute inset-0 z-10"
              style={{ background: `rgba(0, 0, 0, ${settings.dimOverlay})` }}
            />
          )}

          {/* Floating Highlight Popup on Selection */}
          {selection && (
            <div
              className="fixed bottom-14 left-1/2 z-40 flex -translate-x-1/2 flex-col gap-2 rounded-2xl border p-3 shadow-2xl backdrop-blur-xl"
              style={{
                background: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {selection.imageDataUrl ? (
                <div className="max-w-xs overflow-hidden rounded-lg border bg-white p-1" style={{ borderColor: 'var(--border-subtle)' }}>
                  <img src={selection.imageDataUrl} alt="Captured region" className="max-h-36 w-auto rounded object-contain" />
                </div>
              ) : (
                <div className="max-w-xs truncate text-xs italic" style={{ color: 'var(--text-secondary)' }}>
                  “{selection.text}”
                </div>
              )}
              <div className="flex items-center gap-2">
                {(Object.keys(HIGHLIGHT_COLORS) as HighlightRecord['color'][]).map((c) => (
                  <button
                    key={c}
                    onClick={() => handleCreateHighlight(c)}
                    className="h-6 w-6 cursor-pointer rounded-full border border-white/30 transition hover:scale-110"
                    style={{ background: HIGHLIGHT_COLORS[c].dot }}
                    title={`Highlight ${HIGHLIGHT_COLORS[c].label}`}
                  />
                ))}
                <button
                  onClick={() => {
                    if (selection.imageDataUrl) {
                      handleCopyDataUrl(selection.imageDataUrl)
                    } else {
                      navigator.clipboard?.writeText(selection.text).catch(() => {})
                    }
                    triggerCopyFeedback()
                  }}
                  className="flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium transition hover:bg-[var(--bg-hover)]"
                  style={{ color: copiedSel ? '#10b981' : undefined }}
                  title={selection.imageDataUrl ? 'Copy Image to Clipboard' : 'Copy Text'}
                >
                  {copiedSel ? <Check size={13} /> : <Copy size={13} />}
                  {copiedSel && <span>Copied</span>}
                </button>
                {!selection.imageDataUrl && (
                  <button
                    onClick={() => handleQuoteCard(selection.text)}
                    className="cursor-pointer rounded-lg p-1.5 hover:bg-[var(--bg-hover)]"
                    title="Copy Styled Quote Card Image (PNG)"
                  >
                    <Quote size={13} />
                  </button>
                )}
                <button
                  onClick={() => setShowNoteInput(!showNoteInput)}
                  className="ml-0.5 cursor-pointer rounded-lg px-2 py-1 text-xs font-medium hover:bg-[var(--bg-hover)]"
                >
                  + Note
                </button>
                <button
                  onClick={() => setSelection(null)}
                  className="cursor-pointer rounded-lg p-1 hover:bg-[var(--bg-hover)]"
                >
                  <X size={14} />
                </button>
              </div>
              {showNoteInput && (
                <input
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Write a note, then click a color…"
                  className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
                  style={{
                    background: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* Area Select Mode Status Banner */}
        {areaSelectMode && isPdf && (
          <div className="fixed top-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-indigo-400/40 bg-black/80 px-4 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur-lg">
            <Crop size={13} className="text-indigo-400" />
            <span>Drag a box around any diagram, table, or formula</span>
            <button
              onClick={() => setAreaSelectMode(false)}
              className="ml-1 cursor-pointer rounded bg-white/15 px-1.5 py-0.5 text-[10px] hover:bg-white/25"
            >
              Done (Esc)
            </button>
          </div>
        )}

        {/* Two-Finger / Right-Click Link Context Menu (Open Link or Copy Link) */}
        {linkMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[70] w-52 rounded-xl border p-1.5 text-xs shadow-2xl backdrop-blur-xl"
            style={{
              left: Math.min(window.innerWidth - 220, Math.max(8, linkMenu.x)),
              top: Math.min(window.innerHeight - 110, Math.max(8, linkMenu.y)),
              background: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="mb-1 truncate px-2.5 py-1 text-[10px] opacity-60">
              {linkMenu.href}
            </div>
            <button
              onClick={() => {
                const target = linkMenu
                setLinkMenu(null)
                if (target.isExternal) {
                  if (window.electronAPI?.openExternal) {
                    window.electronAPI.openExternal(target.href)
                  } else {
                    window.open(target.href, '_blank', 'noopener,noreferrer')
                  }
                } else if (isPdf && target.href.startsWith('#page=')) {
                  const p = parseInt(target.href.slice(6), 10)
                  if (!Number.isNaN(p)) pdfRef.current?.goToPage(p)
                } else if (isContinuous) {
                  continuousRef.current?.goTo(target.href, target.sectionIndex)
                } else {
                  getActiveRef()?.goTo(target.href)
                }
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 font-medium hover:bg-[var(--bg-hover)]"
            >
              <ExternalLink size={13} />
              {linkMenu.isExternal ? 'Open in Browser (Brave)' : 'Jump to Link'}
            </button>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(linkMenu.href).catch(() => {})
                setLinkMenu(null)
              }}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 font-medium hover:bg-[var(--bg-hover)]"
            >
              <Copy size={13} /> Copy Link
            </button>
          </div>
        )}

        {/* Snapshot Full-Size Lightbox */}
        {lightboxImage && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-8 backdrop-blur-md"
            onClick={() => setLightboxImage(null)}
          >
            <div
              className="relative max-h-full max-w-4xl rounded-2xl border bg-white p-3 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <img src={lightboxImage.url} alt={lightboxImage.title} className="max-h-[80vh] w-auto rounded-lg object-contain" />
              <div className="mt-2 flex items-center justify-between px-1 text-xs text-neutral-700">
                <span className="font-medium">{lightboxImage.title}</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleCopyDataUrl(lightboxImage.url)}
                    className="cursor-pointer rounded-lg bg-indigo-600 px-3 py-1 font-medium text-white hover:bg-indigo-700"
                  >
                    Copy Image
                  </button>
                  <button
                    onClick={() => setLightboxImage(null)}
                    className="cursor-pointer rounded-lg bg-neutral-200 px-3 py-1 font-medium hover:bg-neutral-300"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Floating Draggable & Resizable Study Studio (Markdown + Excalidraw) */}
        {studyStudioOpen && (
          <StudyStudioWindow
            book={book}
            currentLabel={isPdf || isCbr ? `Page ${currentPage}` : chapter || `${Math.round(progress * 100)}%`}
            isDarkApp={isDarkApp}
            onClose={() => setStudyStudioOpen(false)}
          />
        )}

        {/* Feature #5: Parallel Split-Screen Second Pane */}
        {splitBook && splitBuffer && (
          <div
            className="relative flex h-full w-1/2 shrink-0 flex-col border-l"
            style={{ borderColor: 'var(--border-subtle)', background: bookTheme.bg }}
          >
            <div
              className="flex h-10 shrink-0 items-center justify-between border-b px-3 text-xs"
              style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
            >
              <span className="truncate font-semibold">{splitBook.title}</span>
              <button
                onClick={() => {
                  setSplitBook(null)
                  setSplitBuffer(null)
                }}
                className="cursor-pointer rounded p-1 hover:bg-[var(--bg-hover)]"
                title="Close Split View"
              >
                <X size={14} />
              </button>
            </div>
            <div className="relative flex-1 overflow-hidden">
              {splitBook.format === 'PDF' ? (
                <PdfReader
                  book={splitBook}
                  buffer={splitBuffer}
                  settings={{ ...settings, fullWidth: true }}
                  highlights={[]}
                  onRelocate={() => {}}
                  onSelection={() => {}}
                />
              ) : splitBook.format === 'TXT' || splitBook.format === 'MD' ? (
                <TextReader
                  book={splitBook}
                  buffer={splitBuffer}
                  settings={settings}
                  onRelocate={() => {}}
                />
              ) : (
                <ContinuousBookReader
                  book={splitBook}
                  buffer={splitBuffer}
                  settings={settings}
                  onRelocate={() => {}}
                  onTocLoaded={() => {}}
                  onSelection={() => {}}
                />
              )}
            </div>
          </div>
        )}

        {/* Feature #7: Back to Previous Spot Jump History Pill (auto-hides — appears on bottom edge hover) */}
        {jumpStack.length > 0 && (
          <button
            onClick={handleJumpBack}
            onMouseEnter={() => setPeekBottom(true)}
            onMouseLeave={() => { if (panel === 'none') setPeekBottom(false) }}
            className="fixed bottom-12 left-5 z-50 flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-black/80 px-3.5 py-2 text-xs font-medium text-white shadow-2xl backdrop-blur-lg transition-all duration-200 hover:bg-black/95"
            style={{
              opacity: peekBottom || panel !== 'none' ? 1 : 0,
              transform: peekBottom || panel !== 'none' ? 'translateY(0)' : 'translateY(16px)',
              pointerEvents: peekBottom || panel !== 'none' ? 'auto' : 'none',
            }}
            title="Return to your previous reading position (Alt+← / Backspace)"
          >
            <Undo2 size={14} />
            Back to {jumpStack[jumpStack.length - 1].label}
          </button>
        )}

        {/* Split-Screen Book Picker Modal */}
        {splitPickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={() => setSplitPickerOpen(false)}
          >
            <div
              className="flex max-h-[70vh] w-full max-w-md flex-col rounded-2xl border p-5 shadow-2xl"
              style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold">Open Side-by-Side (Split Screen)</h3>
                <button
                  onClick={() => setSplitPickerOpen(false)}
                  className="cursor-pointer rounded-lg p-1 hover:bg-[var(--bg-hover)]"
                >
                  <X size={15} />
                </button>
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto">
                {allBooks.map((b) => (
                  <button
                    key={b.id}
                    onClick={() => openSplitBook(b)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs transition hover:border-[var(--accent)]"
                    style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    <div className="min-w-0 flex-1 pr-3">
                      <div className="truncate font-semibold">{b.title}</div>
                      <div className="truncate opacity-65">{b.author}</div>
                    </div>
                    <span className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium" style={{ background: 'var(--bg-elevated)' }}>
                      {b.format}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Slide-Over Side Panel */}
        {panel !== 'none' && (
          <aside
            className="z-30 flex h-full w-80 shrink-0 flex-col border-l shadow-2xl"
            style={{
              background: 'var(--bg-sidebar)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-4 py-3"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <h3 className="text-sm font-semibold">
                {panel === 'toc'
                  ? 'Table of Contents'
                  : panel === 'search'
                    ? 'Search in Book'
                    : panel === 'annotations'
                      ? 'Bookmarks & Highlights'
                      : 'Reading & Book Theme'}
              </h3>
              <button
                onClick={() => setPanel('none')}
                className="cursor-pointer rounded-lg p-1 hover:bg-[var(--bg-hover)]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {panel === 'search' && (
                <div className="space-y-3 text-xs">
                  <div className="flex gap-1.5">
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && runSearch()}
                      placeholder="Find word or phrase…"
                      autoFocus
                      className="min-w-0 flex-1 rounded-lg border px-2.5 py-2 text-xs outline-none focus:border-[var(--accent)]"
                      style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                    />
                    <button
                      onClick={runSearch}
                      disabled={searching}
                      className="cursor-pointer rounded-lg px-3 py-2 font-semibold text-white disabled:opacity-50"
                      style={{ background: 'var(--accent)' }}
                    >
                      {searching ? '…' : 'Go'}
                    </button>
                  </div>
                  {searching && (
                    <p style={{ color: 'var(--text-muted)' }}>Searching entire book…</p>
                  )}
                  {!searching && searchedOnce && searchHits.length === 0 && (
                    <p style={{ color: 'var(--text-muted)' }}>
                      No matches found for “{searchQuery}”.
                    </p>
                  )}
                  <div className="space-y-2">
                    {searchHits.map((hit) => (
                      <button
                        key={hit.id}
                        onClick={() => {
                          pushJumpSpot()
                          if (isPdf) pdfRef.current?.goToPage(Number(hit.target))
                          else getActiveRef()?.goTo(hit.target)
                        }}
                        className="block w-full cursor-pointer rounded-lg border p-2.5 text-left transition hover:border-[var(--accent)]"
                        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                      >
                        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--accent)' }}>
                          {hit.label}
                        </div>
                        <p className="line-clamp-3 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {hit.snippet}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {panel === 'toc' && (
                <div className="space-y-0.5">
                  {toc.length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      No table of contents found for this book.
                    </p>
                  ) : (
                    renderTocItems(toc)
                  )}
                </div>
              )}

              {panel === 'annotations' && (
                <div className="space-y-5">
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                        Bookmarks ({bookmarks.length})
                      </span>
                    </div>
                    {bookmarks.length === 0 ? (
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Press B or click the bookmark icon to save your spot.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {bookmarks.map((bm) => (
                          <div
                            key={bm.id}
                            className="flex items-center justify-between gap-2 rounded-lg p-2.5 text-xs"
                            style={{ background: 'var(--bg-surface)' }}
                          >
                            <button
                              onClick={() => {
                                pushJumpSpot()
                                if (isPdf) pdfRef.current?.goToPage(Number(bm.locator) || 1)
                                else getActiveRef()?.goTo(bm.locator)
                              }}
                              className="min-w-0 flex-1 cursor-pointer text-left hover:text-[var(--accent)]"
                            >
                              <div className="truncate font-medium">{bm.label}</div>
                              <div style={{ color: 'var(--text-muted)' }}>
                                {Math.round(bm.progress * 100)}%
                              </div>
                            </button>
                            <button
                              onClick={() => onDeleteBookmark(bm.id)}
                              className="cursor-pointer rounded p-1 opacity-60 hover:text-red-400 hover:opacity-100"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                        Highlights ({highlights.length})
                      </span>
                      {highlights.length > 0 && (
                        <button
                          onClick={handleExportHighlights}
                          className="flex cursor-pointer items-center gap-1 rounded px-2 py-1 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                          style={{ color: 'var(--accent)' }}
                        >
                          <Download size={12} /> Export MD
                        </button>
                      )}
                    </div>
                    {highlights.length === 0 ? (
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                        Select text in PDF, EPUB, or MOBI books to highlight & add notes.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {highlights.map((hl) => (
                          <div
                            key={hl.id}
                            className="rounded-lg border-l-3 p-2.5 text-xs"
                            style={{
                              background: 'var(--bg-surface)',
                              borderLeftColor: HIGHLIGHT_COLORS[hl.color].dot,
                            }}
                          >
                            <div className="flex items-start justify-between gap-2">
                              {hl.imageDataUrl ? (
                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <button
                                    onClick={() => {
                                      pushJumpSpot()
                                      if (isPdf && hl.locator.startsWith('pdf:')) {
                                        const p = parseInt(hl.locator.split(':')[1] || '1', 10)
                                        if (!Number.isNaN(p)) pdfRef.current?.goToPage(p)
                                      }
                                    }}
                                    className="block w-full cursor-pointer overflow-hidden rounded-lg border bg-white p-1 transition hover:opacity-90"
                                    style={{ borderColor: 'var(--border-subtle)' }}
                                    title="Jump to this snapshot in the PDF"
                                  >
                                    <img
                                      src={hl.imageDataUrl}
                                      alt={hl.text}
                                      className="max-h-40 w-full rounded object-contain"
                                    />
                                  </button>
                                  <div className="flex items-center justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                    <span>{hl.text}</span>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        onClick={() => setLightboxImage({ url: hl.imageDataUrl!, title: hl.text })}
                                        className="cursor-pointer hover:text-[var(--accent)]"
                                      >
                                        Zoom
                                      </button>
                                      <button
                                        onClick={() => handleCopyDataUrl(hl.imageDataUrl!)}
                                        className="cursor-pointer hover:text-[var(--accent)]"
                                      >
                                        Copy
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  onClick={() => {
                                    pushJumpSpot()
                                    if (isPdf && hl.locator.startsWith('pdf:')) {
                                      const p = parseInt(hl.locator.split(':')[1] || '1', 10)
                                      if (!Number.isNaN(p)) pdfRef.current?.goToPage(p)
                                    } else if (hl.locator) {
                                      getActiveRef()?.goTo(hl.locator)
                                    }
                                  }}
                                  className="cursor-pointer text-left leading-relaxed hover:text-[var(--accent)]"
                                >
                                  “{hl.text}”
                                </button>
                              )}
                              <button
                                onClick={() => onDeleteHighlight(hl.id)}
                                className="shrink-0 cursor-pointer opacity-50 hover:text-red-400 hover:opacity-100"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                            {hl.note && (
                              <p className="mt-1.5 italic" style={{ color: 'var(--text-secondary)' }}>
                                Note: {hl.note}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {panel === 'settings' && (
                <div className="space-y-5 text-xs">
                  {/* Book Themes */}
                  <section>
                    <label className="mb-2 block font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                      Book Theme
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {BOOK_THEMES.map((t) => {
                        const active = settings.bookThemeId === t.id
                        return (
                          <button
                            key={t.id}
                            onClick={() => onUpdateSettings({ bookThemeId: t.id })}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                              active ? 'ring-2 ring-[var(--accent)]' : ''
                            }`}
                            style={{
                              background: t.bg,
                              color: t.fg,
                              borderColor: active ? 'var(--accent)' : 'rgba(128,128,128,0.28)',
                            }}
                          >
                            <span className="font-serif text-sm font-bold">Aa</span>
                            <span className="truncate text-[11px] font-medium">{t.name}</span>
                          </button>
                        )
                      })}
                    </div>
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        onClick={() => onUpdateSettings({ bookThemeId: 'custom' })}
                        className="flex-1 cursor-pointer rounded-lg border px-2 py-1.5 text-center font-medium"
                        style={{
                          background: settings.bookThemeId === 'custom' ? 'var(--accent-soft)' : 'var(--bg-surface)',
                          borderColor: settings.bookThemeId === 'custom' ? 'var(--accent)' : 'var(--border-subtle)',
                        }}
                      >
                        Custom Colors
                      </button>
                      <input
                        type="color"
                        value={settings.customBg}
                        onChange={(e) => onUpdateSettings({ customBg: e.target.value, bookThemeId: 'custom' })}
                        title="Custom Background"
                        className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent"
                      />
                      <input
                        type="color"
                        value={settings.customFg}
                        onChange={(e) => onUpdateSettings({ customFg: e.target.value, bookThemeId: 'custom' })}
                        title="Custom Text"
                        className="h-7 w-7 cursor-pointer rounded border-0 bg-transparent"
                      />
                    </div>
                  </section>

                  {/* Font & Typography (EPUB, MOBI, AZW3, FB2, TXT, MD) */}
                  {!isPdf && !isCbr && (
                    <section className="space-y-3">
                      <label className="block font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                        Font &amp; Text
                      </label>

                      <select
                        value={settings.fontFamily}
                        onChange={(e) => onUpdateSettings({ fontFamily: e.target.value })}
                        className="w-full rounded-lg border px-2.5 py-2 outline-none"
                        style={{
                          background: 'var(--bg-surface)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {FONT_OPTIONS.map((f) => (
                          <option key={f.label} value={f.value}>
                            {f.label}
                          </option>
                        ))}
                        {customFonts.map((cf) => (
                          <option key={cf.id} value={`"${cf.family}", Georgia, serif`}>
                            {cf.name} (Custom)
                          </option>
                        ))}
                      </select>

                      <div>
                        <input
                          ref={fontInputRef}
                          type="file"
                          accept=".ttf,.otf,.woff,.woff2"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0]
                            if (f) handleUploadFont(f)
                            e.target.value = ''
                          }}
                        />
                        <button
                          onClick={() => fontInputRef.current?.click()}
                          className="flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border py-1.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
                          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
                        >
                          <Upload size={12} /> Import Local Font (.ttf / .otf)
                        </button>
                      </div>

                      {/* Font Size with quick A- / A+ */}
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <span>Font Size</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => onUpdateSettings({ fontSize: Math.max(12, settings.fontSize - 1) })}
                              className="cursor-pointer rounded border px-1.5 py-0.5 text-[11px] font-bold hover:bg-[var(--bg-hover)]"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              A-
                            </button>
                            <span className="w-8 text-center tabular-nums">{settings.fontSize}px</span>
                            <button
                              onClick={() => onUpdateSettings({ fontSize: Math.min(34, settings.fontSize + 1) })}
                              className="cursor-pointer rounded border px-1.5 py-0.5 text-[11px] font-bold hover:bg-[var(--bg-hover)]"
                              style={{ borderColor: 'var(--border-subtle)' }}
                            >
                              A+
                            </button>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={12}
                          max={34}
                          value={settings.fontSize}
                          onChange={(e) => onUpdateSettings({ fontSize: Number(e.target.value) })}
                          className="w-full accent-[var(--accent)]"
                        />
                      </div>

                      {/* Font Color Override */}
                      <div className="flex items-center justify-between rounded-lg p-2" style={{ background: 'var(--bg-surface)' }}>
                        <span>Font Color</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={settings.fontColorOverride || bookTheme.fg}
                            onChange={(e) => onUpdateSettings({ fontColorOverride: e.target.value })}
                            title="Pick custom text color"
                            className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent"
                          />
                          {settings.fontColorOverride && (
                            <button
                              onClick={() => onUpdateSettings({ fontColorOverride: '' })}
                              className="flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] hover:bg-[var(--bg-hover)]"
                              title="Reset to theme ink color"
                            >
                              <RotateCcw size={10} /> Reset
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Font Weight (Moon+ Boldness) */}
                      <div className="grid grid-cols-3 gap-1.5">
                        {([
                          { label: 'Regular', w: 400 },
                          { label: 'Medium', w: 500 },
                          { label: 'Bold', w: 600 },
                        ] as const).map((opt) => (
                          <button
                            key={opt.w}
                            onClick={() => onUpdateSettings({ fontWeight: opt.w })}
                            className="cursor-pointer rounded-lg border py-1.5 text-[11px] font-medium"
                            style={{
                              borderColor: (settings.fontWeight || 400) === opt.w ? 'var(--accent)' : 'var(--border-subtle)',
                              background: (settings.fontWeight || 400) === opt.w ? 'var(--accent-soft)' : 'transparent',
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between">
                          <span>Line Height</span>
                          <span>{settings.lineHeight.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={1.2}
                          max={2.4}
                          step={0.05}
                          value={settings.lineHeight}
                          onChange={(e) => onUpdateSettings({ lineHeight: Number(e.target.value) })}
                          className="w-full accent-[var(--accent)]"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex justify-between">
                          <span>Paragraph Spacing</span>
                          <span>{(settings.paragraphSpacing ?? 0.9).toFixed(1)}em</span>
                        </div>
                        <input
                          type="range"
                          min={0.3}
                          max={1.8}
                          step={0.1}
                          value={settings.paragraphSpacing ?? 0.9}
                          onChange={(e) => onUpdateSettings({ paragraphSpacing: Number(e.target.value) })}
                          className="w-full accent-[var(--accent)]"
                        />
                      </div>

                      <label className="flex cursor-pointer items-center justify-between rounded-lg p-2" style={{ background: 'var(--bg-surface)' }}>
                        <span>Novel First-Line Indent</span>
                        <input
                          type="checkbox"
                          checked={!!settings.paragraphIndent}
                          onChange={(e) => onUpdateSettings({ paragraphIndent: e.target.checked })}
                          className="accent-[var(--accent)]"
                        />
                      </label>
                    </section>
                  )}

                  {/* Eye Comfort & Focus */}
                  <section className="space-y-3">
                    <label className="block font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
                      Eye Comfort & Focus
                    </label>
                    <div>
                      <div className="mb-1 flex justify-between">
                        <span>Night Dimmer</span>
                        <span>{Math.round(settings.dimOverlay * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.7}
                        step={0.05}
                        value={settings.dimOverlay}
                        onChange={(e) => onUpdateSettings({ dimOverlay: Number(e.target.value) })}
                        className="w-full accent-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between">
                        <span>Blue-Light Warmth</span>
                        <span>{Math.round(settings.warmth * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={0.6}
                        step={0.05}
                        value={settings.warmth}
                        onChange={(e) => onUpdateSettings({ warmth: Number(e.target.value) })}
                        className="w-full accent-[var(--accent)]"
                      />
                    </div>
                    <div>
                      <div className="mb-1 flex justify-between">
                        <span>Auto-Scroll Speed</span>
                        <span>{settings.autoScrollSpeed === 0 ? 'Off' : `${settings.autoScrollSpeed.toFixed(1)}x`}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={5}
                        step={0.5}
                        value={settings.autoScrollSpeed}
                        onChange={(e) => onUpdateSettings({ autoScrollSpeed: Number(e.target.value) })}
                        className="w-full accent-[var(--accent)]"
                      />
                    </div>
                    <label className="flex cursor-pointer items-center justify-between rounded-lg p-2" style={{ background: 'var(--bg-surface)' }}>
                      <span>Fill Window Width (W)</span>
                      <input
                        type="checkbox"
                        checked={settings.fullWidth}
                        onChange={(e) => onUpdateSettings({ fullWidth: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between rounded-lg p-2" style={{ background: 'var(--bg-surface)' }}>
                      <span>Reading Lamp Glow</span>
                      <input
                        type="checkbox"
                        checked={settings.lampVignette}
                        onChange={(e) => onUpdateSettings({ lampVignette: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between rounded-lg p-2" style={{ background: 'var(--bg-surface)' }}>
                      <span>Stacked Page Edges</span>
                      <input
                        type="checkbox"
                        checked={settings.pageEdges}
                        onChange={(e) => onUpdateSettings({ pageEdges: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between rounded-lg p-2" style={{ background: 'var(--bg-surface)' }}>
                      <span>Paper-Turn Sound</span>
                      <input
                        type="checkbox"
                        checked={settings.paperSound}
                        onChange={(e) => {
                          onUpdateSettings({ paperSound: e.target.checked })
                          if (e.target.checked) playPaperRustle(0.08)
                        }}
                        className="accent-[var(--accent)]"
                      />
                    </label>
                    <label className="flex cursor-pointer items-center justify-between rounded-lg p-2" style={{ background: 'var(--bg-surface)' }}>
                      <span>Reading Ruler</span>
                      <input
                        type="checkbox"
                        checked={settings.readingRuler}
                        onChange={(e) => onUpdateSettings({ readingRuler: e.target.checked })}
                        className="accent-[var(--accent)]"
                      />
                    </label>
                  </section>

                  <div className="rounded-lg p-2.5 text-[11px]" style={{ background: 'var(--bg-surface)', color: 'var(--text-muted)' }}>
                    <strong>Shortcuts:</strong> Esc back / close · Alt+← undo jump · +/- font size · N Study Studio · A PDF area snap · W fill width · F fullscreen · T cycle theme · B bookmark · Space auto-scroll
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Interactive Scrubbable Bottom Progress Bar (permanently auto-hides — hover bottom edge to reveal) */}
      <footer
        onMouseEnter={() => setPeekBottom(true)}
        onMouseLeave={() => { if (panel === 'none') setPeekBottom(false) }}
        className="fixed inset-x-0 bottom-0 z-50 flex h-9 shrink-0 items-center justify-between gap-4 border-t px-4 text-[11px] shadow-lg backdrop-blur-xl transition-transform duration-200"
        style={{
          background: bookTheme.bg,
          color: bookTheme.fg,
          borderColor: bookTheme.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)',
          transform: peekBottom || panel !== 'none' ? 'translateY(0)' : 'translateY(100%)',
        }}
      >
        <span className="max-w-[200px] truncate font-medium opacity-75">
          {chapter || (isPdf ? `Page ${currentPage}/${totalPages}` : book.format)}
        </span>
        <div className="flex max-w-xl flex-1 items-center gap-3">
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => {
              const frac = Number(e.target.value) / 1000
              setProgress(frac)
              if (isPdf) pdfRef.current?.goToFraction(frac)
              else if (isCbr) cbrRef.current?.goToFraction(frac)
              else if (isContinuous) continuousRef.current?.goToFraction(frac)
            }}
            aria-label="Whole-book progress scrubber"
            className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-current/15 accent-[var(--accent)]"
          />
        </div>
        <span className="shrink-0 font-semibold tabular-nums opacity-85">
          {Math.round(progress * 100)}%
          {progress < 0.99 && book.fileSize > 1024 && !isPdf && !isCbr
            ? ` · ~${Math.max(1, Math.round(((book.fileSize * 0.14) / 220) * (1 - progress)))}m left`
            : ''}
        </span>
      </footer>
    </div>
  )
}
