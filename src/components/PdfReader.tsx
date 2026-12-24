import React, { useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import 'pdfjs-dist/web/pdf_viewer.css'
import type { BookRecord, HighlightRecord, ReaderSettings, SearchHit } from '../types'
import type { TocItem } from './FoliateReader'
import { HIGHLIGHT_COLORS, resolveBookTheme } from '../themes'

export interface PdfReaderHandle {
  prev: () => void
  next: () => void
  goToPage: (page: number, yRatio?: number) => void
  goToFraction: (fraction: number) => void
  getCurrentPage: () => number
  search: (query: string) => Promise<SearchHit[]>
}

export interface PdfHighlightRect {
  x: number // normalized 0..1 relative to page width
  y: number // normalized 0..1 relative to page height
  w: number // normalized 0..1
  h: number // normalized 0..1
}

interface Props {
  book: BookRecord
  buffer: ArrayBuffer
  settings: ReaderSettings
  highlights: HighlightRecord[]
  areaSelectMode?: boolean
  onRelocate: (payload: { locator: string; progress: number; currentPage: number; totalPages: number; chapter?: string }) => void
  onSelection: (sel: { text: string; locator: string; rect: DOMRect; type?: 'text' | 'area'; imageDataUrl?: string }) => void
  onTocLoaded?: (toc: TocItem[]) => void
  onLinkContextMenu?: (menu: { href: string; isExternal: boolean; x: number; y: number; dest?: string | unknown[] }) => void
}

function parsePdfLocator(locator: string): { page: number; rects: PdfHighlightRect[] } | null {
  if (!locator.startsWith('pdf:')) return null
  const firstColon = locator.indexOf(':', 4)
  if (firstColon === -1) {
    const p = parseInt(locator.slice(4), 10)
    return Number.isNaN(p) ? null : { page: p, rects: [] }
  }
  const page = parseInt(locator.slice(4, firstColon), 10)
  if (Number.isNaN(page)) return null
  try {
    const rects = JSON.parse(locator.slice(firstColon + 1)) as PdfHighlightRect[]
    return { page, rects: Array.isArray(rects) ? rects : [] }
  } catch {
    return { page, rects: [] }
  }
}

interface PdfLinkOverlayItem {
  id: string
  left: number
  top: number
  width: number
  height: number
  url?: string
  dest?: string | unknown[]
}

interface PdfPageCanvasProps {
  doc: pdfjsLib.PDFDocumentProxy
  pageNum: number
  zoom: number
  baseSize: { w: number; h: number }
  filter: string
  isDarkFilter: boolean
  isNear: boolean
  fullWidth: boolean
  areaSelectMode: boolean
  pageHighlights: { id: string; color: HighlightRecord['color']; rects: PdfHighlightRect[]; note?: string; type?: 'text' | 'area' }[]
  onMountRef: (pageNum: number, el: HTMLDivElement | null) => void
  onSelection: (sel: { text: string; locator: string; rect: DOMRect; type?: 'text' | 'area'; imageDataUrl?: string }) => void
  onNavigateDest: (dest: string | unknown[]) => void
  onLinkContextMenu?: (menu: { href: string; isExternal: boolean; x: number; y: number; dest?: string | unknown[] }) => void
}

const PdfPageCanvas: React.FC<PdfPageCanvasProps> = React.memo(
  ({ doc, pageNum, zoom, baseSize, filter, isDarkFilter, isNear, fullWidth, areaSelectMode, pageHighlights, onMountRef, onSelection, onNavigateDest, onLinkContextMenu }) => {
    const wrapperRef = useRef<HTMLDivElement>(null)
    const canvasRef = useRef<HTMLCanvasElement>(null)
    const textLayerRef = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState({ w: Math.round(baseSize.w * zoom), h: Math.round(baseSize.h * zoom) })
    const [rendered, setRendered] = useState(false)
    const [links, setLinks] = useState<PdfLinkOverlayItem[]>([])
    const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null)
    const [dragRect, setDragRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null)

    // Keep placeholder size exact whenever zoom changes
    useEffect(() => {
      setSize({ w: Math.round(baseSize.w * zoom), h: Math.round(baseSize.h * zoom) })
    }, [baseSize.w, baseSize.h, zoom])

    useEffect(() => {
      onMountRef(pageNum, wrapperRef.current)
      return () => onMountRef(pageNum, null)
    }, [pageNum, onMountRef])

    useEffect(() => {
      if (!isNear) {
        setRendered(false)
        setLinks([])
        // Release GPU/RAM backing store for off-screen pages
        const canvas = canvasRef.current
        if (canvas) {
          canvas.width = 0
          canvas.height = 0
        }
        if (textLayerRef.current) {
          textLayerRef.current.innerHTML = ''
        }
        return
      }
      let cancelled = false
      let renderTask: { cancel: () => void; promise?: Promise<void> } | null = null
      let textTask: { cancel?: () => void } | null = null

      doc
        .getPage(pageNum)
        .then(async (page) => {
          if (cancelled) return
          const viewport = page.getViewport({ scale: zoom })
          const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
          const width = Math.floor(viewport.width)
          const height = Math.floor(viewport.height)
          setSize({ w: width, h: height })

          const canvas = canvasRef.current
          if (!canvas) return
          canvas.width = Math.floor(viewport.width * dpr)
          canvas.height = Math.floor(viewport.height * dpr)
          canvas.style.width = `${width}px`
          canvas.style.height = `${height}px`
          const ctx = canvas.getContext('2d')
          if (!ctx) return
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          renderTask = page.render({ canvasContext: ctx, viewport, canvas })
          await renderTask.promise
          if (cancelled) return
          setRendered(true)

          // Render exact PDF.js text layer aligned 1:1 with canvas
          const tlContainer = textLayerRef.current
          if (tlContainer) {
            tlContainer.innerHTML = ''
            tlContainer.style.setProperty('--scale-factor', String(zoom))
            tlContainer.style.setProperty('--total-scale-factor', String(zoom))
            tlContainer.style.width = `${width}px`
            tlContainer.style.height = `${height}px`
            try {
              const textContent = await page.getTextContent()
              if (cancelled) return
              const tl = new pdfjsLib.TextLayer({
                textContentSource: textContent,
                container: tlContainer,
                viewport,
              })
              textTask = tl as unknown as { cancel?: () => void }
              await tl.render()
            } catch {
              // ignore on scanned/image-only PDFs
            }
          }

          // Extract clickable PDF link annotations (external URLs open in Brave; internal dests scroll inside app)
          try {
            const anns = await page.getAnnotations({ intent: 'display' })
            if (!cancelled && Array.isArray(anns)) {
              const items: PdfLinkOverlayItem[] = []
              for (const ann of anns) {
                if (ann.subtype !== 'Link' || !Array.isArray(ann.rect)) continue
                const rawUrl = ann.url || ann.unsafeUrl
                if (!rawUrl && !ann.dest) continue
                const [x1, y1] = viewport.convertToViewportPoint(ann.rect[0], ann.rect[1])
                const [x2, y2] = viewport.convertToViewportPoint(ann.rect[2], ann.rect[3])
                const left = Math.min(x1, x2)
                const top = Math.min(y1, y2)
                const w = Math.abs(x2 - x1)
                const h = Math.abs(y2 - y1)
                if (w < 2 || h < 2) continue
                items.push({
                  id: `${pageNum}_lnk_${items.length}`,
                  left,
                  top,
                  width: w,
                  height: h,
                  url: typeof rawUrl === 'string' ? rawUrl : undefined,
                  dest: ann.dest,
                })
              }
              setLinks(items)
            }
          } catch {
            // ignore annotation errors
          }
        })
        .catch(() => {})

      return () => {
        cancelled = true
        renderTask?.cancel()
        textTask?.cancel?.()
      }
    }, [doc, pageNum, zoom, isNear])

    const handleMouseUp = () => {
      if (areaSelectMode) return
      // Wait a tick so selection finalizes cleanly
      window.setTimeout(() => {
        const sel = window.getSelection()
        const text = sel?.toString().replace(/\s+/g, ' ').trim()
        const container = wrapperRef.current
        if (!text || !sel || sel.rangeCount === 0 || !container) return
        const range = sel.getRangeAt(0)
        if (!container.contains(range.commonAncestorContainer)) return

        const box = container.getBoundingClientRect()
        if (box.width <= 0 || box.height <= 0) return

        // Filter out huge bounding rects that wrap empty space or whole containers
        const rawRects = Array.from(range.getClientRects()).filter(
          (r) => r.width > 1 && r.height > 1 && r.height < box.height * 0.25
        )
        const finalRects =
          rawRects.length > 0
            ? rawRects
            : [range.getBoundingClientRect()].filter((r) => r.width > 1 && r.height > 1)

        const normRects: PdfHighlightRect[] = finalRects.map((r) => ({
          x: Math.max(0, Math.min(1, +((r.left - box.left) / box.width).toFixed(5))),
          y: Math.max(0, Math.min(1, +((r.top - box.top) / box.height).toFixed(5))),
          w: Math.max(0, Math.min(1, +(r.width / box.width).toFixed(5))),
          h: Math.max(0, Math.min(1, +(r.height / box.height).toFixed(5))),
        }))

        onSelection({
          text,
          locator: `pdf:${pageNum}:${JSON.stringify(normRects)}`,
          rect: range.getBoundingClientRect(),
        })
      }, 10)
    }

    return (
      <div
        ref={wrapperRef}
        data-page-num={pageNum}
        onMouseUp={handleMouseUp}
        className={`moonshelf-pdf-page relative shrink-0 overflow-hidden bg-white shadow-[0_14px_38px_-12px_rgba(0,0,0,0.45)] ${
          fullWidth ? 'rounded-none' : 'rounded-lg'
        }`}
        style={{
          width: `${size.w}px`,
          height: `${size.h}px`,
        }}
      >
        {/* Filtered PDF Canvas */}
        <canvas
          ref={canvasRef}
          className="block"
          style={{
            opacity: rendered ? 1 : 0,
            filter: filter === 'none' ? undefined : filter,
          }}
        />

        {/* Persistent Multi-Color Highlights & Area Snapshot Boxes */}
        {pageHighlights.length > 0 && (
          <div className="pointer-events-none absolute inset-0 z-[2]">
            {pageHighlights.map((hl) =>
              hl.rects.map((r, i) => (
                <div
                  key={`${hl.id}_${i}`}
                  title={hl.note || undefined}
                  style={
                    hl.type === 'area'
                      ? {
                          position: 'absolute',
                          left: `${r.x * 100}%`,
                          top: `${r.y * 100}%`,
                          width: `${r.w * 100}%`,
                          height: `${r.h * 100}%`,
                          background: isDarkFilter ? 'rgba(255,255,255,0.06)' : HIGHLIGHT_COLORS[hl.color]?.bg.replace(/0\.\d+\)$/, '0.16)'),
                          border: `2px solid ${HIGHLIGHT_COLORS[hl.color]?.stroke || '#f59e0b'}`,
                          borderRadius: '4px',
                        }
                      : {
                          position: 'absolute',
                          left: `${r.x * 100}%`,
                          top: `${r.y * 100}%`,
                          width: `${r.w * 100}%`,
                          height: `${r.h * 100}%`,
                          background: isDarkFilter
                            ? HIGHLIGHT_COLORS[hl.color]?.bg.replace(/0\.\d+\)$/, '0.45)')
                            : HIGHLIGHT_COLORS[hl.color]?.bg || HIGHLIGHT_COLORS.amber.bg,
                          borderBottom: `2px solid ${HIGHLIGHT_COLORS[hl.color]?.stroke || '#f59e0b'}`,
                          borderRadius: '2px',
                          mixBlendMode: isDarkFilter ? 'normal' : 'multiply',
                        }
                  }
                />
              ))
            )}
          </div>
        )}

        {/* Area / Region Snapshot Drag Overlay (crosshair box capture directly from PDF canvas!) */}
        {areaSelectMode && (
          <div
            className="absolute inset-0 z-[6] cursor-crosshair select-none"
            onMouseDown={(e) => {
              e.preventDefault()
              e.stopPropagation()
              const box = wrapperRef.current?.getBoundingClientRect()
              if (!box) return
              const x = e.clientX - box.left
              const y = e.clientY - box.top
              setDragStart({ x, y })
              setDragRect({ x, y, w: 0, h: 0 })
            }}
            onMouseMove={(e) => {
              if (!dragStart) return
              const box = wrapperRef.current?.getBoundingClientRect()
              if (!box) return
              const cx = Math.max(0, Math.min(box.width, e.clientX - box.left))
              const cy = Math.max(0, Math.min(box.height, e.clientY - box.top))
              setDragRect({
                x: Math.min(dragStart.x, cx),
                y: Math.min(dragStart.y, cy),
                w: Math.abs(cx - dragStart.x),
                h: Math.abs(cy - dragStart.y),
              })
            }}
            onMouseUp={(e) => {
              e.stopPropagation()
              const finalRect = dragRect
              setDragStart(null)
              setDragRect(null)
              const wrapper = wrapperRef.current
              const srcCanvas = canvasRef.current
              if (!finalRect || !wrapper || !srcCanvas || finalRect.w < 12 || finalRect.h < 12) return

              const box = wrapper.getBoundingClientRect()
              const scaleX = srcCanvas.width / box.width
              const scaleY = srcCanvas.height / box.height

              // Direct high-DPI offscreen canvas crop (instant, zero html2canvas!)
              const crop = document.createElement('canvas')
              const sx = Math.max(0, Math.floor(finalRect.x * scaleX))
              const sy = Math.max(0, Math.floor(finalRect.y * scaleY))
              const sw = Math.max(1, Math.min(srcCanvas.width - sx, Math.floor(finalRect.w * scaleX)))
              const sh = Math.max(1, Math.min(srcCanvas.height - sy, Math.floor(finalRect.h * scaleY)))
              const outScale = Math.min(1, 1100 / sw)
              crop.width = Math.max(1, Math.round(sw * outScale))
              crop.height = Math.max(1, Math.round(sh * outScale))
              const cctx = crop.getContext('2d')
              let imageDataUrl: string | undefined
              if (cctx) {
                cctx.fillStyle = '#ffffff'
                cctx.fillRect(0, 0, crop.width, crop.height)
                cctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, crop.width, crop.height)
                imageDataUrl = crop.toDataURL('image/webp', 0.86)
              }

              const normRect: PdfHighlightRect = {
                x: Math.max(0, Math.min(1, +(finalRect.x / box.width).toFixed(5))),
                y: Math.max(0, Math.min(1, +(finalRect.y / box.height).toFixed(5))),
                w: Math.max(0, Math.min(1, +(finalRect.w / box.width).toFixed(5))),
                h: Math.max(0, Math.min(1, +(finalRect.h / box.height).toFixed(5))),
              }

              onSelection({
                text: `Snapshot — Page ${pageNum}`,
                locator: `pdf:${pageNum}:${JSON.stringify([normRect])}`,
                rect: new DOMRect(box.left + finalRect.x, box.top + finalRect.y, finalRect.w, finalRect.h),
                type: 'area',
                imageDataUrl,
              })
            }}
            onMouseLeave={() => {
              setDragStart(null)
              setDragRect(null)
            }}
          >
            {dragRect && dragRect.w > 2 && dragRect.h > 2 && (
              <div
                style={{
                  position: 'absolute',
                  left: `${dragRect.x}px`,
                  top: `${dragRect.y}px`,
                  width: `${dragRect.w}px`,
                  height: `${dragRect.h}px`,
                  border: '2px dashed #6366f1',
                  background: 'rgba(99, 102, 241, 0.16)',
                  borderRadius: '4px',
                }}
              />
            )}
          </div>
        )}

        {/* Selectable PDF.js Text Layer */}
        <div ref={textLayerRef} className="textLayer" />

        {/* Clickable Link Annotations Layer (external opens in default browser / Brave, internal jumps smoothly) */}
        {links.length > 0 && (
          <div className="pointer-events-none absolute inset-0 z-[5]">
            {links.map((lnk) => (
              <a
                key={lnk.id}
                href={lnk.url || '#'}
                title={lnk.url ? `Open in browser: ${lnk.url}` : 'Jump to section'}
                className="pointer-events-auto absolute block cursor-pointer rounded-[2px] transition hover:bg-indigo-500/20"
                style={{
                  left: `${lnk.left}px`,
                  top: `${lnk.top}px`,
                  width: `${lnk.width}px`,
                  height: `${lnk.height}px`,
                }}
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  if (lnk.url && /^(https?:|mailto:)/i.test(lnk.url)) {
                    if (window.electronAPI?.openExternal) {
                      window.electronAPI.openExternal(lnk.url)
                    } else {
                      window.open(lnk.url, '_blank', 'noopener,noreferrer')
                    }
                  } else if (lnk.dest) {
                    onNavigateDest(lnk.dest)
                  }
                }}
                onContextMenu={(e) => {
                  if (!onLinkContextMenu) return
                  e.preventDefault()
                  e.stopPropagation()
                  const isExt = !!(lnk.url && /^(https?:|mailto:)/i.test(lnk.url))
                  onLinkContextMenu({
                    href: lnk.url || `#page=${pageNum}`,
                    isExternal: isExt,
                    x: e.clientX,
                    y: e.clientY,
                    dest: lnk.dest,
                  })
                }}
              />
            ))}
          </div>
        )}

        {!rendered && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-medium text-neutral-400">
            Page {pageNum}
          </div>
        )}
      </div>
    )
  }
)

PdfPageCanvas.displayName = 'PdfPageCanvas'

export const PdfReader = React.forwardRef<PdfReaderHandle, Props>(
  ({ book, buffer, settings, highlights, areaSelectMode = false, onRelocate, onSelection, onTocLoaded, onLinkContextMenu }, ref) => {
    const [doc, setDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null)
    const [pageNum, setPageNum] = useState<number>(Math.max(1, Number(book.locator) || 1))
    const [totalPages, setTotalPages] = useState<number>(book.totalPages || 0)
    const [nearSet, setNearSet] = useState<Set<number>>(() => new Set([1, 2, 3]))
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const scrollRef = useRef<HTMLDivElement>(null)
    const pageRefs = useRef<Map<number, HTMLDivElement>>(new Map())
    const restoredRef = useRef(false)
    const [fitZoom, setFitZoom] = useState(settings.pdfZoom)
    const [baseSize, setBaseSize] = useState({ w: 595, h: 842 })
    const tocPagesRef = useRef<{ label: string; page: number }[]>([])
    const anchorRef = useRef<{ page: number; yRatio: number }>({
      page: Math.max(1, Number(book.locator) || 1),
      yRatio: 0,
    })
    const prevZoomRef = useRef(settings.pdfZoom)

    // True edge-to-edge Fit Width using ResizeObserver — preserves exact reading position!
    useEffect(() => {
      if (!doc) return
      let cancelled = false
      let baseWidth = 595

      const updateZoom = () => {
        const el = scrollRef.current
        if (!el || cancelled || !settings.fullWidth) return
        // Snapshot exact current anchor BEFORE zoom changes page heights
        const curPage = anchorRef.current.page
        const curNode = pageRefs.current.get(curPage)
        if (curNode && curNode.offsetHeight > 0) {
          anchorRef.current = {
            page: curPage,
            yRatio: Math.max(0, Math.min(0.98, (el.scrollTop - curNode.offsetTop) / curNode.offsetHeight)),
          }
        }
        const avail = Math.max(300, el.clientWidth - 2)
        const next = Math.max(0.4, Math.min(6.0, avail / baseWidth))
        setFitZoom((prev) => (Math.abs(prev - next) > 0.01 ? next : prev))
      }

      doc
        .getPage(1)
        .then((page) => {
          if (cancelled) return
          const vp1 = page.getViewport({ scale: 1 })
          baseWidth = vp1.width || 595
          setBaseSize({ w: vp1.width || 595, h: vp1.height || 842 })
          updateZoom()
        })
        .catch(() => {})

      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateZoom) : null
      if (ro && scrollRef.current) ro.observe(scrollRef.current)
      window.addEventListener('resize', updateZoom)
      return () => {
        cancelled = true
        ro?.disconnect()
        window.removeEventListener('resize', updateZoom)
      }
    }, [settings.fullWidth, doc])

    const effectiveZoom = settings.fullWidth ? fitZoom : settings.pdfZoom

    // Restore exact page + vertical offset immediately whenever zoom changes (resize / fullscreen / drawer)
    useEffect(() => {
      if (Math.abs(prevZoomRef.current - effectiveZoom) < 0.005) return
      prevZoomRef.current = effectiveZoom
      const anchor = anchorRef.current
      if (!restoredRef.current) return
      const restore = () => {
        const el = scrollRef.current
        const node = pageRefs.current.get(anchor.page)
        if (el && node) {
          el.scrollTo({ top: Math.max(0, node.offsetTop + anchor.yRatio * node.offsetHeight), behavior: 'auto' })
        }
      }
      requestAnimationFrame(restore)
      window.setTimeout(restore, 90)
    }, [effectiveZoom])

    // Group highlights by PDF page number
    const highlightsByPage = React.useMemo(() => {
      const map = new Map<
        number,
        { id: string; color: HighlightRecord['color']; rects: PdfHighlightRect[]; note?: string; type?: 'text' | 'area' }[]
      >()
      for (const hl of highlights) {
        const parsed = parsePdfLocator(hl.locator)
        if (!parsed) continue
        const list = map.get(parsed.page) || []
        list.push({ id: hl.id, color: hl.color, rects: parsed.rects, note: hl.note, type: hl.type })
        map.set(parsed.page, list)
      }
      return map
    }, [highlights])

    const scrollToPage = (p: number, smooth = true, yRatio = 0) => {
      const target = Math.max(1, Math.min(totalPages || 1, p))
      const clampedY = Math.max(0, Math.min(0.98, yRatio))
      setPageNum(target)
      setNearSet((prev) => {
        const next = new Set(prev)
        for (let i = Math.max(1, target - 1); i <= Math.min(totalPages || 1, target + 2); i++) {
          next.add(i)
        }
        return next
      })
      const performScroll = (behavior: ScrollBehavior) => {
        const el = pageRefs.current.get(target)
        const scroller = scrollRef.current
        if (!el || !scroller) return
        const top = el.offsetTop + el.offsetHeight * clampedY - 14
        scroller.scrollTo({ top: Math.max(0, top), behavior })
      }
      requestAnimationFrame(() => {
        performScroll(smooth ? 'smooth' : 'auto')
        // Re-lock once cleanly after page finishes rendering so position is exact
        window.setTimeout(() => performScroll('auto'), 160)
      })
    }

    useImperativeHandle(ref, () => ({
      prev: () => {
        const el = scrollRef.current
        if (el) el.scrollBy({ top: -el.clientHeight * 0.85, behavior: 'smooth' })
      },
      next: () => {
        const el = scrollRef.current
        if (el) el.scrollBy({ top: el.clientHeight * 0.85, behavior: 'smooth' })
      },
      goToPage: (p, yRatio = 0) => scrollToPage(p, false, yRatio),
      goToFraction: (fraction) => {
        const p = Math.max(1, Math.min(totalPages || 1, Math.round(fraction * (totalPages || 1))))
        scrollToPage(p, true)
      },
      getCurrentPage: () => pageNum,
      search: async (query: string) => {
        const q = query.trim().toLowerCase()
        if (!doc || !q) return []
        const hits: SearchHit[] = []
        for (let p = 1; p <= doc.numPages; p++) {
          try {
            const page = await doc.getPage(p)
            const tc = await page.getTextContent()
            const text = tc.items
              .map((it) => ('str' in it ? it.str : ''))
              .join(' ')
            const lower = text.toLowerCase()
            let idx = lower.indexOf(q)
            let countOnPage = 0
            while (idx !== -1 && countOnPage < 3 && hits.length < 80) {
              const start = Math.max(0, idx - 45)
              const end = Math.min(text.length, idx + q.length + 65)
              const snippet = `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
              hits.push({
                id: `pdf_hit_${p}_${idx}`,
                label: `Page ${p}`,
                snippet,
                target: p,
              })
              countOnPage++
              idx = lower.indexOf(q, idx + q.length)
            }
            if (hits.length >= 80) break
          } catch {
            // skip unreadable page
          }
        }
        return hits
      },
    }))

    useEffect(() => {
      let active = true
      restoredRef.current = false
      setLoading(true)
      setError(null)
      const loadingTask = pdfjsLib.getDocument({ data: buffer.slice(0) })
      loadingTask.promise
        .then((pdf) => {
          if (!active) {
            loadingTask.destroy()
            return
          }
          setDoc(pdf)
          setTotalPages(pdf.numPages)
          const initial = Math.max(1, Math.min(pdf.numPages, Number(book.locator) || 1))
          setPageNum(initial)
          const initSet = new Set<number>()
          for (let i = Math.max(1, initial - 2); i <= Math.min(pdf.numPages, initial + 3); i++) {
            initSet.add(i)
          }
          setNearSet(initSet)
          setLoading(false)

          // Extract embedded PDF Outline / Table of Contents recursively
          if (onTocLoaded) {
            pdf
              .getOutline()
              .then(async (outline) => {
                if (!active || !outline?.length) {
                  onTocLoaded([])
                  return
                }
                const convert = async (items: typeof outline): Promise<TocItem[]> => {
                  const out: TocItem[] = []
                  for (const item of items) {
                    let href = ''
                    if (item.dest) {
                      try {
                        const resolved =
                          typeof item.dest === 'string'
                            ? await pdf.getDestination(item.dest)
                            : item.dest
                        if (Array.isArray(resolved) && resolved[0]) {
                          const idx = await pdf.getPageIndex(
                            resolved[0] as Parameters<typeof pdf.getPageIndex>[0]
                          )
                          if (typeof idx === 'number') {
                            let yRatio = 0
                            // Compute exact vertical destination offset from XYZ / FitH coordinates
                            const destType = (resolved[1] as { name?: string } | undefined)?.name
                            const rawY =
                              destType === 'XYZ' ? resolved[3] : destType === 'FitH' || destType === 'FitBH' ? resolved[2] : null
                            if (typeof rawY === 'number') {
                              const targetPage = await pdf.getPage(idx + 1)
                              const vp1 = targetPage.getViewport({ scale: 1 })
                              yRatio = Math.max(0, Math.min(0.95, (vp1.height - rawY) / (vp1.height || 842)))
                            }
                            href = `pdfpage:${idx + 1}:${yRatio.toFixed(4)}`
                          }
                        }
                      } catch {
                        // ignore unresolvable outline item
                      }
                    }
                    const subitems = item.items?.length ? await convert(item.items) : undefined
                    out.push({ label: item.title || 'Untitled', href, subitems })
                  }
                  return out
                }
                const tocTree = await convert(outline)
                if (active) {
                  const flat: { label: string; page: number }[] = []
                  const walk = (nodes: TocItem[]) => {
                    for (const n of nodes) {
                      if (n.href.startsWith('pdfpage:')) {
                        const p = parseInt(n.href.slice(8).split(':')[0], 10)
                        if (!Number.isNaN(p)) flat.push({ label: n.label, page: p })
                      }
                      if (n.subitems?.length) walk(n.subitems)
                    }
                  }
                  walk(tocTree)
                  flat.sort((a, b) => a.page - b.page)
                  tocPagesRef.current = flat
                  onTocLoaded(tocTree)
                }
              })
              .catch(() => onTocLoaded([]))
          }
        })
        .catch((err) => {
          if (!active) return
          setError(err instanceof Error ? err.message : 'Failed to open PDF')
          setLoading(false)
        })
      return () => {
        active = false
        loadingTask.destroy()
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [book.id, buffer])

    useEffect(() => {
      if (loading || restoredRef.current || !totalPages) return
      restoredRef.current = true
      const initial = Math.max(1, Math.min(totalPages, Number(book.locator) || 1))
      if (initial > 1) {
        setTimeout(() => scrollToPage(initial, false), 150)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, totalPages])

    const scrollRafRef = useRef<number | null>(null)
    const handleScroll = () => {
      if (scrollRafRef.current !== null) return
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null
        const el = scrollRef.current
        if (!el || !totalPages) return
        const probe = el.scrollTop + el.clientHeight * 0.3
        let active = 1
        pageRefs.current.forEach((node, p) => {
          if (node.offsetTop <= probe && p >= active) active = p
        })
        setPageNum((prev) => (prev === active ? prev : active))
        const activeNode = pageRefs.current.get(active)
        if (activeNode && activeNode.offsetHeight > 0) {
          anchorRef.current = {
            page: active,
            yRatio: Math.max(0, Math.min(0.98, (el.scrollTop - activeNode.offsetTop) / activeNode.offsetHeight)),
          }
        }

        const lo = Math.max(1, active - 1)
        const hi = Math.min(totalPages, active + 2)
        setNearSet((prev) => {
          if (prev.size === hi - lo + 1) {
            let same = true
            for (let i = lo; i <= hi; i++) if (!prev.has(i)) { same = false; break }
            if (same) return prev
          }
          const next = new Set<number>()
          for (let i = lo; i <= hi; i++) next.add(i)
          return next
        })

        const max = Math.max(1, el.scrollHeight - el.clientHeight)
        const progress = Math.min(1, Math.max(0, el.scrollTop / max))
        let activeChapter = ''
        for (const item of tocPagesRef.current) {
          if (item.page <= active) activeChapter = item.label
          else break
        }
        onRelocate({
          locator: String(active),
          progress,
          currentPage: active,
          totalPages,
          chapter: activeChapter || undefined,
        })
      })
    }

    // Smooth auto-scroll
    useEffect(() => {
      if (settings.autoScrollSpeed <= 0) return
      const el = scrollRef.current
      if (!el) return
      let raf = 0
      let last = performance.now()
      const tick = (now: number) => {
        const dt = Math.min(64, now - last)
        last = now
        el.scrollTop += (settings.autoScrollSpeed * 32 * dt) / 1000
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(raf)
    }, [settings.autoScrollSpeed])

    const handleNavigateDest = async (dest: string | unknown[]) => {
      if (!doc) return
      try {
        const resolved = typeof dest === 'string' ? await doc.getDestination(dest) : dest
        if (Array.isArray(resolved) && resolved[0]) {
          const pageIndex = await doc.getPageIndex(resolved[0] as Parameters<typeof doc.getPageIndex>[0])
          if (typeof pageIndex === 'number') {
            let yRatio = 0
            const destType = (resolved[1] as { name?: string } | undefined)?.name
            const rawY =
              destType === 'XYZ' ? resolved[3] : destType === 'FitH' || destType === 'FitBH' ? resolved[2] : null
            if (typeof rawY === 'number') {
              const targetPage = await doc.getPage(pageIndex + 1)
              const vp1 = targetPage.getViewport({ scale: 1 })
              yRatio = Math.max(0, Math.min(0.95, (vp1.height - rawY) / (vp1.height || 842)))
            }
            scrollToPage(pageIndex + 1, false, yRatio)
          }
        }
      } catch {
        // ignore unresolvable destination
      }
    }

    const mountRef = (p: number, el: HTMLDivElement | null) => {
      if (el) pageRefs.current.set(p, el)
      else pageRefs.current.delete(p)
    }

    const theme = resolveBookTheme(settings)
    const isDarkFilter = theme.isDark
    const pdfFilter = (() => {
      if (settings.bookThemeId === 'cotton-rag' || settings.bookThemeId === 'laid-paper' || settings.bookThemeId === 'kozo-washi') {
        return 'sepia(0.14) brightness(0.97) contrast(0.99)'
      }
      if (settings.bookThemeId === 'parchment') {
        return 'sepia(0.32) brightness(0.96)'
      }
      if (settings.bookThemeId === 'oatmeal') {
        return 'sepia(0.24) brightness(0.92) contrast(0.98)'
      }
      if (settings.bookThemeId === 'archival-blue') {
        return 'sepia(0.08) hue-rotate(175deg) brightness(0.95) contrast(0.99)'
      }
      if (settings.bookThemeId === 'cotton-rag-dark' || settings.bookThemeId === 'laid-paper-dark') {
        return 'invert(0.92) hue-rotate(180deg) sepia(0.14) brightness(0.96)'
      }
      if (settings.bookThemeId === 'parchment-dark') {
        return 'invert(0.91) hue-rotate(180deg) sepia(0.28) brightness(0.92)'
      }
      if (settings.bookThemeId === 'oatmeal-dark') {
        return 'invert(0.9) hue-rotate(180deg) sepia(0.18) brightness(0.9) contrast(0.98)'
      }
      if (settings.bookThemeId === 'kozo-washi-dark') {
        return 'invert(0.92) hue-rotate(180deg) sepia(0.16) brightness(0.94)'
      }
      if (settings.bookThemeId === 'archival-blue-dark') {
        return 'invert(0.93) hue-rotate(180deg) brightness(0.94) contrast(1.04)'
      }
      if (settings.bookThemeId === 'custom') {
        return theme.isDark
          ? 'invert(0.92) hue-rotate(180deg) contrast(1.04)'
          : 'brightness(0.97) contrast(1.02)'
      }
      return 'none'
    })()

    const pageList = Array.from({ length: totalPages }, (_, i) => i + 1)

    return (
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={`relative flex h-full w-full flex-col items-center overflow-auto ${
          settings.fullWidth ? 'px-0 pt-0 pb-20' : 'px-4 pt-6 pb-24'
        }`}
        style={{ background: settings.bookThemeId === 'custom' ? theme.bg : theme.isDark ? '#050507' : '#dde1e8' }}
      >
        {loading && (
          <div className="flex h-full items-center justify-center">
            <div className="h-9 w-9 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
          </div>
        )}
        {error && (
          <div className="my-auto rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-center text-red-400">
            {error}
          </div>
        )}
        {!loading && !error && doc && (
          <div className={`flex flex-col items-center ${settings.fullWidth ? 'gap-2' : 'gap-6'}`}>
            {pageList.map((p) => (
              <PdfPageCanvas
                key={p}
                doc={doc}
                pageNum={p}
                zoom={effectiveZoom}
                baseSize={baseSize}
                filter={pdfFilter}
                isDarkFilter={isDarkFilter}
                isNear={nearSet.has(p)}
                fullWidth={settings.fullWidth}
                areaSelectMode={areaSelectMode}
                pageHighlights={highlightsByPage.get(p) || []}
                onMountRef={mountRef}
                onSelection={onSelection}
                onNavigateDest={handleNavigateDest}
                onLinkContextMenu={onLinkContextMenu}
              />
            ))}
          </div>
        )}
      </div>
    )
  }
)

PdfReader.displayName = 'PdfReader'
