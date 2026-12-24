import React, { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { BookRecord, HighlightRecord, ReaderSettings } from '../types'
import { resolveBookTheme, HIGHLIGHT_COLORS } from '../themes'

export interface TocItem {
  label: string
  href: string
  subitems?: TocItem[]
}

export interface FoliateReaderHandle {
  prev: () => void
  next: () => void
  goTo: (target: string | number) => void
  getCurrentLocator: () => string | undefined
}

interface Props {
  book: BookRecord
  buffer: ArrayBuffer
  settings: ReaderSettings
  highlights: HighlightRecord[]
  onRelocate: (payload: { locator?: string; progress: number; chapter?: string }) => void
  onTocLoaded: (toc: TocItem[]) => void
  onSelection: (sel: { text: string; locator: string; rect: DOMRect }) => void
  onLinkContextMenu?: (menu: { href: string; isExternal: boolean; x: number; y: number }) => void
}

interface FoliateViewElement extends HTMLElement {
  open: (file: File) => Promise<void>
  init: (opts: { lastLocation?: string; showTextStart?: boolean }) => Promise<void>
  goTo: (target: string | number) => Promise<void>
  prev: () => Promise<void>
  next: () => Promise<void>
  close: () => void
  addAnnotation: (ann: { value: string; color?: string; type?: string }) => Promise<void>
  deleteAnnotation: (ann: { value: string }) => Promise<void>
  book?: { toc?: TocItem[] }
  renderer?: {
    setAttribute: (k: string, v: string) => void
    removeAttribute: (k: string) => void
    setStyles?: (css: string) => void
    getContents?: () => { doc: Document; index: number }[]
  }
  lastLocation?: {
    cfi?: string
    fraction?: number
    tocItem?: { label?: string }
  }
}

export const FoliateReader = React.forwardRef<FoliateReaderHandle, Props>(
  ({ book, buffer, settings, highlights, onRelocate, onTocLoaded, onSelection, onLinkContextMenu }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null)
    const viewRef = useRef<FoliateViewElement | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const settingsRef = useRef(settings)
    settingsRef.current = settings

    const buildStyles = (s: ReaderSettings) => {
      const theme = resolveBookTheme(s)
      const effectiveFg = s.fontColorOverride || theme.fg
      return `
        @namespace epub "http://www.idpf.org/2007/ops";
        html {
          color-scheme: ${theme.isDark ? 'dark' : 'light'};
        }
        body {
          background: ${theme.bg} !important;
          color: ${effectiveFg} !important;
          font-family: ${s.fontFamily} !important;
          font-size: ${s.fontSize}px !important;
          font-weight: ${s.fontWeight || 400} !important;
          line-height: ${s.lineHeight} !important;
          letter-spacing: ${s.letterSpacing}em !important;
          text-align: ${s.textAlign} !important;
          max-width: none !important;
          width: 100% !important;
          box-sizing: border-box !important;
        }
        p, li, div, span, blockquote {
          color: ${effectiveFg} !important;
          font-family: inherit;
          font-weight: inherit;
          line-height: inherit;
        }
        p {
          margin-bottom: ${s.paragraphSpacing ?? 0.9}em !important;
          text-indent: ${s.paragraphIndent ? '1.6em' : '0'} !important;
        }
        a {
          color: ${theme.accent} !important;
        }
        img {
          max-width: 100% !important;
          height: auto !important;
        }
      `
    }

    const applySettings = (view: FoliateViewElement, s: ReaderSettings) => {
      const r = view.renderer
      if (!r) return
      r.setAttribute('flow', s.flow)
      r.setAttribute('gap', '6%')
      r.setAttribute('margin', `${s.marginY}px`)
      r.setAttribute('max-inline-size', s.fullWidth ? '10000px' : s.columns === 2 ? '680px' : '900px')
      r.setAttribute('max-column-count', String(s.columns))
      r.setStyles?.(buildStyles(s))
      const theme = resolveBookTheme(s)
      view.style.background = theme.bg
    }

    useImperativeHandle(ref, () => ({
      prev: () => {
        viewRef.current?.prev?.()
      },
      next: () => {
        viewRef.current?.next?.()
      },
      goTo: (target) => {
        viewRef.current?.goTo?.(target)
      },
      getCurrentLocator: () => viewRef.current?.lastLocation?.cfi,
    }))

    useEffect(() => {
      let cancelled = false
      const container = containerRef.current
      if (!container) return

      const loadBook = async () => {
        setLoading(true)
        setError(null)
        try {
          const modPath = new URL('foliate-js/view.js', document.baseURI).href
          await import(/* @vite-ignore */ modPath)
          if (cancelled) return

          const view = document.createElement('foliate-view') as FoliateViewElement
          container.innerHTML = ''
          container.appendChild(view)
          viewRef.current = view

          view.addEventListener('relocate', (ev: Event) => {
            const detail = (ev as CustomEvent).detail
            if (!detail) return
            onRelocate({
              locator: detail.cfi,
              progress: typeof detail.fraction === 'number' ? detail.fraction : 0,
              chapter: detail.tocItem?.label,
            })
          })

          view.addEventListener('external-link', (ev: Event) => {
            const href = (ev as CustomEvent)?.detail?.href
            if (typeof href === 'string' && /^(https?:|mailto:)/i.test(href)) {
              ev.preventDefault()
              if (window.electronAPI?.openExternal) {
                window.electronAPI.openExternal(href)
              } else {
                window.open(href, '_blank', 'noopener,noreferrer')
              }
            }
          })

          view.addEventListener('load', (ev: Event) => {
            const detail = (ev as CustomEvent).detail
            const doc: Document | undefined = detail?.doc
            if (!doc) return
            doc.addEventListener('contextmenu', (e) => {
              const anchor = (e.target as HTMLElement | null)?.closest?.('a')
              const href = anchor?.getAttribute('href')
              if (!href || !onLinkContextMenu) return
              e.preventDefault()
              const box = container.getBoundingClientRect()
              onLinkContextMenu({
                href,
                isExternal: /^(https?:|mailto:)/i.test(href),
                x: box.left + e.clientX,
                y: box.top + e.clientY,
              })
            })
            doc.addEventListener('mouseup', () => {
              const sel = doc.getSelection()
              const text = sel?.toString().trim()
              if (text && sel && sel.rangeCount > 0) {
                const range = sel.getRangeAt(0)
                const rect = range.getBoundingClientRect()
                const cfi = view.lastLocation?.cfi || ''
                onSelection({ text, locator: cfi, rect })
              }
            })
            doc.addEventListener('keydown', (e: KeyboardEvent) => {
              if (e.key === 'ArrowRight' || e.key === 'j') view.next()
              if (e.key === 'ArrowLeft' || e.key === 'k') view.prev()
            })
          })

          view.addEventListener('draw-annotation', (ev: Event) => {
            const detail = (ev as CustomEvent).detail
            const { draw, annotation } = detail || {}
            if (typeof draw === 'function') {
              const colKey = (annotation?.color || 'amber') as keyof typeof HIGHLIGHT_COLORS
              const col = HIGHLIGHT_COLORS[colKey] || HIGHLIGHT_COLORS.amber
              draw((rects: DOMRectList) => {
                const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
                for (const rect of Array.from(rects)) {
                  const el = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
                  el.setAttribute('x', String(rect.left))
                  el.setAttribute('y', String(rect.top))
                  el.setAttribute('width', String(rect.width))
                  el.setAttribute('height', String(rect.height))
                  el.setAttribute('fill', col.bg)
                  el.setAttribute('rx', '2')
                  g.appendChild(el)
                }
                return g
              })
            }
          })

          const ext = book.format.toLowerCase()
          const file = new File([buffer.slice(0)], `${book.title}.${ext}`)
          await view.open(file)
          if (cancelled) return

          applySettings(view, settingsRef.current)
          await view.init({
            lastLocation: book.locator || undefined,
            showTextStart: !book.locator,
          })
          applySettings(view, settingsRef.current)
          if (view.book?.toc) onTocLoaded(view.book.toc)
          setLoading(false)
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to open book')
            setLoading(false)
          }
        }
      }

      loadBook()
      return () => {
        cancelled = true
        try {
          viewRef.current?.close?.()
        } catch {
          // ignore
        }
        viewRef.current = null
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [book.id, buffer])

    useEffect(() => {
      if (viewRef.current) {
        applySettings(viewRef.current, settings)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [settings])

    useEffect(() => {
      const view = viewRef.current
      if (!view?.addAnnotation) return
      highlights.forEach((hl) => {
        if (hl.locator.startsWith('epubcfi(')) {
          view.addAnnotation({ value: hl.locator, color: hl.color }).catch(() => {})
        }
      })
    }, [highlights])

    const theme = resolveBookTheme(settings)

    return (
      <div className="relative h-full w-full overflow-hidden" style={{ background: theme.bg }}>
        <div
          ref={containerRef}
          className="h-full w-full"
          style={{
            paddingLeft: settings.flow === 'scrolled' ? `${settings.marginX}px` : 0,
            paddingRight: settings.flow === 'scrolled' ? `${settings.marginX}px` : 0,
          }}
        />
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center" style={{ background: theme.bg, color: theme.fg }}>
            <div className="flex flex-col items-center gap-3">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-current border-t-transparent opacity-70" />
              <span className="text-sm opacity-75">Opening {book.title}…</span>
            </div>
          </div>
        )}
        {error && (
          <div className="absolute inset-0 flex items-center justify-center p-8" style={{ background: theme.bg, color: theme.fg }}>
            <div className="max-w-md rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-center">
              <p className="font-semibold text-red-400">Could not render this file</p>
              <p className="mt-2 text-xs opacity-80">{error}</p>
            </div>
          </div>
        )}
      </div>
    )
  }
)

FoliateReader.displayName = 'FoliateReader'
