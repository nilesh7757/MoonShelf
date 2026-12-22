import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { marked } from 'marked'
import {
  Download,
  FileText,
  GripHorizontal,
  Maximize2,
  Minimize2,
  Minus,
  PenTool,
  Plus,
  X,
} from 'lucide-react'
import type { BookRecord, StudyNoteRecord } from '../types'
import { db } from '../db'

// Lazy-load Excalidraw so it uses 0 MB RAM and 0% CPU while just reading!
const LazyExcalidraw = React.lazy(async () => {
  await import('@excalidraw/excalidraw/index.css')
  const mod = await import('@excalidraw/excalidraw')
  return { default: mod.Excalidraw }
})

interface Props {
  book: BookRecord
  currentLabel: string // e.g. "Page 14" or "Chapter 3"
  isDarkApp: boolean
  onClose: () => void
}

type StudioTab = 'markdown' | 'canvas'
type MdMode = 'write' | 'split' | 'preview'

const DEFAULT_BOX = {
  x: Math.max(40, Math.round(window.innerWidth - 580)),
  y: 72,
  w: Math.min(540, Math.max(400, Math.round(window.innerWidth * 0.42))),
  h: Math.min(560, Math.max(380, Math.round(window.innerHeight * 0.72))),
}

export const StudyStudioWindow: React.FC<Props> = ({
  book,
  currentLabel,
  isDarkApp,
  onClose,
}) => {
  const [tab, setTab] = useState<StudioTab>('markdown')
  const [mdMode, setMdMode] = useState<MdMode>('write')
  const [markdown, setMarkdown] = useState('')
  const [excalidrawData, setExcalidrawData] = useState<Record<string, unknown> | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [maximized, setMaximized] = useState(false)
  const [box, setBox] = useState(DEFAULT_BOX)
  const [savedNotice, setSavedNotice] = useState(false)

  const saveTimerRef = useRef<number | null>(null)
  const latestNoteRef = useRef<StudyNoteRecord>({
    bookId: book.id,
    markdown: '',
    excalidrawJson: undefined,
    updatedAt: Date.now(),
  })

  const dragStateRef = useRef<{
    kind: 'move' | 'resize-br' | 'resize-r' | 'resize-b' | 'resize-l'
    startX: number
    startY: number
    startBox: typeof DEFAULT_BOX
  } | null>(null)

  // Load saved Study Note (Markdown + Excalidraw scene) for this book
  useEffect(() => {
    let active = true
    setLoaded(false)
    db.getStudyNote(book.id).then((rec) => {
      if (!active) return
      const md = rec?.markdown || `# Notes — ${book.title}\n\n`
      setMarkdown(md)
      let parsed: Record<string, unknown> | null = null
      if (rec?.excalidrawJson) {
        try {
          parsed = JSON.parse(rec.excalidrawJson)
        } catch {
          parsed = null
        }
      }
      setExcalidrawData(parsed)
      latestNoteRef.current = {
        bookId: book.id,
        markdown: md,
        excalidrawJson: rec?.excalidrawJson,
        updatedAt: rec?.updatedAt || Date.now(),
      }
      setLoaded(true)
    })
    return () => {
      active = false
    }
  }, [book.id, book.title])

  const scheduleSave = (patch: Partial<StudyNoteRecord>) => {
    latestNoteRef.current = {
      ...latestNoteRef.current,
      ...patch,
      bookId: book.id,
      updatedAt: Date.now(),
    }
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => {
      db.saveStudyNote(latestNoteRef.current).catch(() => {})
      setSavedNotice(true)
      window.setTimeout(() => setSavedNotice(false), 1200)
      saveTimerRef.current = null
    }, 550)
  }

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current)
        db.saveStudyNote(latestNoteRef.current).catch(() => {})
      }
    }
  }, [])

  // Smooth global pointer tracking for dragging & resizing from ANY edge/corner
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const ds = dragStateRef.current
      if (!ds) return
      const dx = e.clientX - ds.startX
      const dy = e.clientY - ds.startY
      const vw = window.innerWidth
      const vh = window.innerHeight
      const minW = 340
      const minH = 260

      if (ds.kind === 'move') {
        setBox({
          ...ds.startBox,
          x: Math.max(0, Math.min(vw - 120, ds.startBox.x + dx)),
          y: Math.max(0, Math.min(vh - 48, ds.startBox.y + dy)),
        })
      } else if (ds.kind === 'resize-br') {
        setBox({
          ...ds.startBox,
          w: Math.max(minW, Math.min(vw - ds.startBox.x, ds.startBox.w + dx)),
          h: Math.max(minH, Math.min(vh - ds.startBox.y, ds.startBox.h + dy)),
        })
      } else if (ds.kind === 'resize-r') {
        setBox({
          ...ds.startBox,
          w: Math.max(minW, Math.min(vw - ds.startBox.x, ds.startBox.w + dx)),
        })
      } else if (ds.kind === 'resize-b') {
        setBox({
          ...ds.startBox,
          h: Math.max(minH, Math.min(vh - ds.startBox.y, ds.startBox.h + dy)),
        })
      } else if (ds.kind === 'resize-l') {
        const nextW = Math.max(minW, ds.startBox.w - dx)
        const nextX = ds.startBox.x + (ds.startBox.w - nextW)
        setBox({
          ...ds.startBox,
          x: Math.max(0, nextX),
          w: nextX < 0 ? ds.startBox.w + ds.startBox.x : nextW,
        })
      }
    }

    const onUp = () => {
      dragStateRef.current = null
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
  }, [])

  const startDrag = (kind: NonNullable<typeof dragStateRef.current>['kind'], e: React.PointerEvent) => {
    if (maximized) return
    e.preventDefault()
    e.stopPropagation()
    dragStateRef.current = {
      kind,
      startX: e.clientX,
      startY: e.clientY,
      startBox: { ...box },
    }
  }

  const renderedHtml = useMemo(() => {
    try {
      return marked.parse(markdown || '', { async: false }) as string
    } catch {
      return markdown
    }
  }, [markdown])

  const handleInsertLocation = () => {
    const stamp = `\n\n### ${currentLabel}\n`
    const next = markdown + stamp
    setMarkdown(next)
    scheduleSave({ markdown: next })
  }

  const handleExportMd = async () => {
    const fileName = `${book.title.replace(/[^a-z0-9]+/gi, '_')}_notes.md`
    if (window.electronAPI?.isElectron) {
      await window.electronAPI.saveExport(fileName, markdown)
    } else {
      const blob = new Blob([markdown], { type: 'text/markdown' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      a.click()
      URL.revokeObjectURL(url)
    }
  }

  // Minimized sleek corner pill
  if (minimized) {
    return (
      <div
        className="fixed right-5 bottom-12 z-[60] flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold shadow-2xl backdrop-blur-xl transition hover:scale-105"
        style={{
          background: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-primary)',
        }}
        onClick={() => setMinimized(false)}
      >
        <PenTool size={13} style={{ color: 'var(--accent)' }} />
        <span>Study Studio</span>
        <button
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
          className="ml-1 cursor-pointer rounded-full p-0.5 opacity-60 hover:opacity-100"
        >
          <X size={13} />
        </button>
      </div>
    )
  }

  const stylePos: React.CSSProperties = maximized
    ? { left: 12, top: 12, right: 12, bottom: 12, width: 'auto', height: 'auto' }
    : { left: box.x, top: box.y, width: box.w, height: box.h }

  return (
    <div
      className="fixed z-[60] flex flex-col overflow-hidden rounded-2xl border shadow-[0_24px_64px_-12px_rgba(0,0,0,0.6)] backdrop-blur-2xl"
      style={{
        ...stylePos,
        background: 'var(--bg-sidebar)',
        borderColor: 'var(--border-subtle)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Draggable Title Bar */}
      <div
        onPointerDown={(e) => startDrag('move', e)}
        className="flex h-11 shrink-0 cursor-move items-center justify-between border-b px-3 select-none"
        style={{ background: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <GripHorizontal size={14} className="opacity-45" />
          <div className="flex rounded-lg p-0.5 text-[11px] font-semibold" style={{ background: 'var(--bg-surface)' }}>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setTab('markdown')}
              className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 transition"
              style={{
                background: tab === 'markdown' ? 'var(--accent)' : 'transparent',
                color: tab === 'markdown' ? '#fff' : 'var(--text-secondary)',
              }}
            >
              <FileText size={12} /> Markdown
            </button>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setTab('canvas')}
              className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 transition"
              style={{
                background: tab === 'canvas' ? 'var(--accent)' : 'transparent',
                color: tab === 'canvas' ? '#fff' : 'var(--text-secondary)',
              }}
            >
              <PenTool size={12} /> Excalidraw
            </button>
          </div>
          {savedNotice && (
            <span className="text-[10px] font-medium text-emerald-400">Saved</span>
          )}
        </div>

        <div className="flex items-center gap-1" onPointerDown={(e) => e.stopPropagation()}>
          <button
            onClick={() => setMinimized(true)}
            className="cursor-pointer rounded-md p-1.5 opacity-70 hover:bg-[var(--bg-hover)] hover:opacity-100"
            title="Minimize to pill"
          >
            <Minus size={14} />
          </button>
          <button
            onClick={() => setMaximized((m) => !m)}
            className="cursor-pointer rounded-md p-1.5 opacity-70 hover:bg-[var(--bg-hover)] hover:opacity-100"
            title={maximized ? 'Restore size' : 'Maximize'}
          >
            {maximized ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
          <button
            onClick={onClose}
            className="cursor-pointer rounded-md p-1.5 opacity-70 hover:bg-red-500/20 hover:text-red-400 hover:opacity-100"
            title="Close Study Studio (N)"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Body */}
      {!loaded ? (
        <div className="flex flex-1 items-center justify-center text-xs opacity-60">
          Loading notes…
        </div>
      ) : tab === 'markdown' ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div
            className="flex shrink-0 items-center justify-between border-b px-3 py-1.5 text-[11px]"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center gap-1">
              {(['write', 'split', 'preview'] as MdMode[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setMdMode(m)}
                  className="cursor-pointer rounded px-2 py-0.5 font-medium capitalize transition"
                  style={{
                    background: mdMode === m ? 'var(--accent-soft)' : 'transparent',
                    color: mdMode === m ? 'var(--accent)' : 'var(--text-secondary)',
                  }}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                onClick={handleInsertLocation}
                className="flex cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-medium hover:bg-[var(--bg-hover)]"
                style={{ borderColor: 'var(--border-subtle)' }}
                title="Stamp current page/chapter into note"
              >
                <Plus size={11} /> {currentLabel}
              </button>
              <button
                onClick={handleExportMd}
                className="flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--accent)' }}
                title="Export notes as Markdown (.md)"
              >
                <Download size={11} /> .md
              </button>
            </div>
          </div>

          <div className="flex flex-1 overflow-hidden">
            {(mdMode === 'write' || mdMode === 'split') && (
              <textarea
                value={markdown}
                onChange={(e) => {
                  const next = e.target.value
                  setMarkdown(next)
                  scheduleSave({ markdown: next })
                }}
                placeholder="Paste AI explanations, summaries, formulas, or your own notes in Markdown…"
                className="h-full flex-1 resize-none border-0 p-4 font-mono text-xs leading-relaxed outline-none"
                style={{
                  background: 'var(--bg-surface)',
                  color: 'var(--text-primary)',
                  borderRight: mdMode === 'split' ? '1px solid var(--border-subtle)' : undefined,
                }}
              />
            )}
            {(mdMode === 'preview' || mdMode === 'split') && (
              <div
                className="moonshelf-md-preview h-full flex-1 overflow-y-auto p-4 text-xs leading-relaxed"
                style={{ background: 'var(--bg-app)', color: 'var(--text-primary)' }}
                dangerouslySetInnerHTML={{ __html: renderedHtml }}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="relative flex-1 overflow-hidden">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-xs opacity-65">
                Loading Excalidraw canvas…
              </div>
            }
          >
            <LazyExcalidraw
              theme={isDarkApp ? 'dark' : 'light'}
              initialData={
                excalidrawData
                  ? {
                      elements: (excalidrawData.elements as never[]) || [],
                      appState: {
                        ...((excalidrawData.appState as Record<string, unknown>) || {}),
                        collaborators: new Map(),
                      } as never,
                      files: (excalidrawData.files as never) || undefined,
                    }
                  : undefined
              }
              onChange={(elements, appState, files) => {
                // Persist cleanly without noisy transient keys
                const payload = JSON.stringify({
                  elements,
                  appState: {
                    viewBackgroundColor: appState.viewBackgroundColor,
                    zoom: appState.zoom,
                    scrollX: appState.scrollX,
                    scrollY: appState.scrollY,
                  },
                  files,
                })
                scheduleSave({ excalidrawJson: payload })
              }}
            />
          </Suspense>
        </div>
      )}

      {/* Resize handles on edges and bottom-right corner */}
      {!maximized && (
        <>
          <div
            onPointerDown={(e) => startDrag('resize-r', e)}
            className="absolute inset-y-2 right-0 w-1.5 cursor-ew-resize"
          />
          <div
            onPointerDown={(e) => startDrag('resize-l', e)}
            className="absolute inset-y-2 left-0 w-1.5 cursor-ew-resize"
          />
          <div
            onPointerDown={(e) => startDrag('resize-b', e)}
            className="absolute inset-x-2 bottom-0 h-1.5 cursor-ns-resize"
          />
          <div
            onPointerDown={(e) => startDrag('resize-br', e)}
            className="absolute right-0 bottom-0 h-4 w-4 cursor-nwse-resize"
            title="Drag to stretch window"
          >
            <svg viewBox="0 0 12 12" className="h-full w-full opacity-40">
              <path d="M11 2L2 11M11 6L6 11M11 10L10 11" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}
    </div>
  )
}
