import React, { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { BookRecord, ReaderSettings, SearchHit } from '../types'
import { resolveBookTheme } from '../themes'
import type { TocItem } from './FoliateReader'

export interface ContinuousReaderHandle {
  prev: () => void
  next: () => void
  goTo: (target: string | number, fromSectionIndex?: number) => void
  goToFraction: (fraction: number) => void
  getCurrentLocator: () => string | undefined
  search: (query: string) => Promise<SearchHit[]>
}

interface Props {
  book: BookRecord
  buffer: ArrayBuffer
  settings: ReaderSettings
  onRelocate: (payload: { locator?: string; progress: number; chapter?: string }) => void
  onTocLoaded: (toc: TocItem[]) => void
  onSelection: (sel: { text: string; locator: string; rect: DOMRect }) => void
  onBeforeNavigate?: () => void
  onLinkContextMenu?: (menu: { href: string; isExternal: boolean; x: number; y: number; sectionIndex: number }) => void
}

interface FoliateSection {
  id?: string | number
  linear?: string
  size?: number
  load: () => Promise<string>
  unload?: () => void
  createDocument?: () => Promise<Document>
}

interface FoliateBook {
  sections: FoliateSection[]
  toc?: TocItem[]
  resolveHref?: (href: string) => Promise<{ index: number; anchor?: (doc: Document) => Element | Range | null }> | { index: number; anchor?: (doc: Document) => Element | Range | null }
  destroy?: () => void
}

interface ChapterBlockProps {
  section: FoliateSection
  index: number
  isNear: boolean
  isFirst: boolean
  settings: ReaderSettings
  themeBg: string
  themeFg: string
  themeAccent: string
  themeIsDark: boolean
  onMountRef: (index: number, el: HTMLDivElement | null) => void
  onSelection: (sel: { text: string; locator: string; rect: DOMRect }) => void
  onLinkClick: (href: string, fromSectionIndex: number) => void
  onLinkContextMenu?: (href: string, isExternal: boolean, clientX: number, clientY: number, fromSectionIndex: number) => void
  onHeightChange: () => void
}

const ChapterBlock: React.FC<ChapterBlockProps> = React.memo(
  ({
    section,
    index,
    isNear,
    isFirst,
    settings,
    themeBg,
    themeFg,
    themeAccent,
    themeIsDark,
    onMountRef,
    onSelection,
    onLinkClick,
    onLinkContextMenu,
    onHeightChange,
  }) => {
    const wrapperRef = useRef<HTMLDivElement>(null)
    const iframeRef = useRef<HTMLIFrameElement>(null)
    const roRef = useRef<ResizeObserver | null>(null)
    const [url, setUrl] = useState<string | null>(null)
    const [height, setHeight] = useState<number>(Math.max(420, Math.min(1800, Math.round((section.size || 6000) / 10))))
    const [loaded, setLoaded] = useState(false)
    const settingsRef = useRef(settings)
    settingsRef.current = settings

    useEffect(() => {
      onMountRef(index, wrapperRef.current)
      return () => {
        onMountRef(index, null)
        roRef.current?.disconnect()
        roRef.current = null
      }
    }, [index, onMountRef])

    // Lazy load section URL when close to viewport
    useEffect(() => {
      if (!isNear) return
      let active = true
      if (!url) {
        Promise.resolve(section.load())
          .then((res) => {
            if (active && res) setUrl(res)
          })
          .catch(() => {})
      }
      return () => {
        active = false
      }
    }, [isNear, section, url])

    const applyThemeToDoc = (doc: Document) => {
      let style = doc.getElementById('moonshelf-injected-style') as HTMLStyleElement | null
      if (!style) {
        style = doc.createElement('style')
        style.id = 'moonshelf-injected-style'
        doc.head?.appendChild(style)
      }
      const s = settingsRef.current
      const effectiveFg = s.fontColorOverride || themeFg
      style.textContent = `
        html {
          color-scheme: ${themeIsDark ? 'dark' : 'light'} !important;
          background: ${themeBg} !important;
        }
        html, body {
          background: ${themeBg} !important;
          color: ${effectiveFg} !important;
          font-family: ${s.fontFamily} !important;
          font-size: ${s.fontSize}px !important;
          font-weight: ${s.fontWeight || 400} !important;
          line-height: ${s.lineHeight} !important;
          letter-spacing: ${s.letterSpacing}em !important;
          text-align: ${s.textAlign} !important;
          margin: 0 !important;
          padding: 0 0 18px 0 !important;
          max-width: none !important;
          width: 100% !important;
          box-sizing: border-box !important;
          overflow: hidden !important;
          word-wrap: break-word !important;
          text-rendering: optimizeLegibility;
          font-variant-ligatures: common-ligatures;
          -webkit-font-smoothing: antialiased;
        }
        p:first-of-type::first-letter {
          font-family: Georgia, "Noto Serif", serif !important;
          font-size: 2.8em !important;
          font-weight: 700 !important;
          float: left !important;
          line-height: 0.85 !important;
          margin: 0.06em 0.14em 0 0 !important;
          color: ${themeAccent} !important;
        }
        p, li, div, span, blockquote, td, th, dd, dt {
          color: ${effectiveFg} !important;
          font-family: inherit !important;
          font-weight: inherit !important;
          line-height: inherit !important;
        }
        h1, h2, h3, h4, h5, h6 {
          color: ${effectiveFg} !important;
          font-family: inherit !important;
          line-height: 1.3 !important;
          margin-top: 1.4em !important;
          margin-bottom: 0.6em !important;
          letter-spacing: -0.015em;
        }
        p {
          margin-top: 0 !important;
          margin-bottom: ${s.paragraphSpacing ?? 0.9}em !important;
          text-indent: ${s.paragraphIndent ? '1.6em' : '0'} !important;
        }
        blockquote {
          border-left: 3px solid ${themeAccent} !important;
          padding-left: 16px !important;
          margin-left: 0 !important;
          opacity: 0.9;
        }
        a {
          color: ${themeAccent} !important;
          text-decoration: none;
        }
        a:hover {
          text-decoration: underline;
        }
        img, svg, figure {
          max-width: 100% !important;
          height: auto !important;
          border-radius: 6px;
        }
        pre, code {
          font-family: "JetBrains Mono", "Fira Code", monospace !important;
          font-size: 0.88em !important;
          background: ${themeIsDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)'} !important;
          border-radius: 6px;
        }
        pre {
          padding: 12px 14px !important;
          overflow-x: auto !important;
        }
        hr {
          border: none;
          border-top: 1px solid ${themeIsDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'};
          margin: 2em 0;
        }
        ::selection {
          background: rgba(99, 102, 241, 0.32);
        }
      `
    }

    const measureHeight = () => {
      const doc = iframeRef.current?.contentDocument
      if (!doc?.documentElement || !doc?.body) return
      const next = Math.max(
        doc.documentElement.scrollHeight,
        doc.body.scrollHeight,
        120
      )
      setHeight((prev) => {
        if (Math.abs(prev - next) > 4) {
          onHeightChange()
          return next
        }
        return prev
      })
    }

    // Re-apply theme/typography changes immediately inside already-loaded chapters
    useEffect(() => {
      const doc = iframeRef.current?.contentDocument
      if (!doc || !loaded) return
      applyThemeToDoc(doc)
      const raf = requestAnimationFrame(() => {
        measureHeight()
        setTimeout(measureHeight, 120)
      })
      return () => cancelAnimationFrame(raf)
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      loaded,
      themeBg,
      themeFg,
      themeAccent,
      themeIsDark,
      settings.fontFamily,
      settings.fontSize,
      settings.fontWeight,
      settings.fontColorOverride,
      settings.lineHeight,
      settings.paragraphSpacing,
      settings.paragraphIndent,
      settings.letterSpacing,
      settings.textAlign,
      settings.marginX,
      settings.columns,
    ])

    const handleIframeLoad = () => {
      const iframe = iframeRef.current
      const doc = iframe?.contentDocument
      if (!doc) return
      applyThemeToDoc(doc)
      setLoaded(true)
      measureHeight()

      // Watch images loading to recalculate chapter height cleanly
      doc.querySelectorAll('img').forEach((img) => {
        if (!img.complete) {
          img.addEventListener('load', measureHeight, { once: true })
          img.addEventListener('error', measureHeight, { once: true })
        }
      })

      // Handle internal chapter/TOC links smoothly & open external links in default browser (Brave)
      doc.addEventListener('click', (e) => {
        const anchor = (e.target as HTMLElement | null)?.closest?.('a')
        const href = anchor?.getAttribute('href')
        if (!href) return
        if (/^(https?:|mailto:)/i.test(href)) {
          e.preventDefault()
          if (window.electronAPI?.openExternal) {
            window.electronAPI.openExternal(href)
          } else {
            window.open(href, '_blank', 'noopener,noreferrer')
          }
          return
        }
        e.preventDefault()
        onLinkClick(href, index)
      })

      // Two-finger click / right-click on any link -> show Open Link / Copy Link menu
      doc.addEventListener('contextmenu', (e) => {
        const anchor = (e.target as HTMLElement | null)?.closest?.('a')
        const href = anchor?.getAttribute('href')
        if (!href || !onLinkContextMenu) return
        e.preventDefault()
        const box = iframe.getBoundingClientRect()
        const isExt = /^(https?:|mailto:)/i.test(href)
        onLinkContextMenu(href, isExt, box.left + e.clientX, box.top + e.clientY, index)
      })

      // Handle text selection for highlights & notes
      doc.addEventListener('mouseup', () => {
        const sel = doc.getSelection()
        const text = sel?.toString().trim()
        if (text && sel && sel.rangeCount > 0) {
          const rect = sel.getRangeAt(0).getBoundingClientRect()
          onSelection({ text, locator: `sec:${index}`, rect })
        }
      })

      // ResizeObserver for dynamic reflows (cleaned up on unmount to prevent leaks)
      roRef.current?.disconnect()
      if (typeof ResizeObserver !== 'undefined' && doc.body) {
        const ro = new ResizeObserver(() => measureHeight())
        ro.observe(doc.body)
        roRef.current = ro
      }
      setTimeout(measureHeight, 250)
    }

    return (
      <div
        ref={wrapperRef}
        data-section-index={index}
        className="w-full"
        style={{ minHeight: `${Math.min(height, 260)}px` }}
      >
        {!isFirst && (
          <div className="my-10 flex items-center justify-center gap-4 opacity-30">
            <div className="h-px flex-1" style={{ background: themeFg }} />
            <span className="font-serif text-xs tracking-widest">✦</span>
            <div className="h-px flex-1" style={{ background: themeFg }} />
          </div>
        )}
        {url ? (
          <iframe
            ref={iframeRef}
            src={url}
            onLoad={handleIframeLoad}
            title={`Section ${index + 1}`}
            scrolling="no"
            sandbox="allow-same-origin allow-scripts"
            className="block w-full border-0 transition-opacity duration-200"
            style={{
              height: `${height}px`,
              opacity: loaded ? 1 : 0,
              background: themeBg,
              colorScheme: themeIsDark ? 'dark' : 'light',
            }}
          />
        ) : (
          <div style={{ height: `${height}px` }} />
        )}
      </div>
    )
  }
)

ChapterBlock.displayName = 'ChapterBlock'

export const ContinuousBookReader = React.forwardRef<ContinuousReaderHandle, Props>(
  ({ book, buffer, settings, onRelocate, onTocLoaded, onSelection, onBeforeNavigate, onLinkContextMenu }, ref) => {
    const scrollRef = useRef<HTMLDivElement>(null)
    const sectionRefs = useRef<Map<number, HTMLDivElement>>(new Map())
    const foliateBookRef = useRef<FoliateBook | null>(null)
    const [sections, setSections] = useState<FoliateSection[]>([])
    const [nearSet, setNearSet] = useState<Set<number>>(() => new Set([0, 1, 2]))
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [tocFlat, setTocFlat] = useState<{ label: string; index: number }[]>([])
    const currentIndexRef = useRef(0)
    const lastRatioRef = useRef(0)
    const restoredRef = useRef(false)
    const sectionOffsetRef = useRef(0)
    const resizeLockRef = useRef<number | null>(null)
    const pendingJumpRef = useRef<{ index: number; hash?: string } | null>(null)
    const sectionIndexMapRef = useRef<Map<number, number>>(new Map())

    // Keep exact reading position anchored across window resize, fullscreen, or drawer open/close
    useEffect(() => {
      const el = scrollRef.current
      if (!el || loading || sections.length === 0) return
      let lastWidth = el.clientWidth

      const onResize = () => {
        const nextWidth = el.clientWidth
        if (Math.abs(nextWidth - lastWidth) < 4) return
        lastWidth = nextWidth
        const idx = currentIndexRef.current
        const frac = sectionOffsetRef.current
        if (resizeLockRef.current) window.clearTimeout(resizeLockRef.current)
        resizeLockRef.current = window.setTimeout(() => {
          const target = sectionRefs.current.get(idx)
          if (target && scrollRef.current) {
            const top = target.offsetTop + Math.max(0, Math.min(0.95, frac)) * target.offsetHeight
            scrollRef.current.scrollTo({ top, behavior: 'auto' })
          }
          resizeLockRef.current = null
        }, 120)
      }

      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null
      ro?.observe(el)
      return () => {
        ro?.disconnect()
        if (resizeLockRef.current) window.clearTimeout(resizeLockRef.current)
      }
    }, [loading, sections.length])

    const theme = resolveBookTheme(settings)

    const scrollToHashInSection = (index: number, hash?: string, smooth = true) => {
      const container = sectionRefs.current.get(index)
      const scroller = scrollRef.current
      if (!container || !scroller) return
      if (hash) {
        const iframe = container.querySelector('iframe')
        const doc = iframe?.contentDocument
        if (doc) {
          const clean = decodeURIComponent(hash.replace(/^#/, ''))
          const targetEl =
            doc.getElementById(clean) ||
            doc.querySelector(`[name="${clean.replace(/"/g, '\\"')}"]`)
          if (targetEl) {
            const rect = targetEl.getBoundingClientRect()
            const top = container.offsetTop + rect.top - 16
            scroller.scrollTo({ top: Math.max(0, top), behavior: smooth ? 'smooth' : 'auto' })
            return
          }
        }
      }
      container.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
    }

    const scrollToSection = (index: number, smooth = true, hash?: string) => {
      pendingJumpRef.current = { index, hash }
      // Ensure target section and neighbors load immediately
      setNearSet((prev) => {
        const next = new Set(prev)
        for (let i = Math.max(0, index - 1); i <= Math.min(sections.length - 1, index + 2); i++) {
          next.add(i)
        }
        return next
      })
      requestAnimationFrame(() => {
        scrollToHashInSection(index, hash, smooth)
        window.setTimeout(() => scrollToHashInSection(index, hash, false), 220)
        window.setTimeout(() => {
          if (pendingJumpRef.current?.index === index) {
            scrollToHashInSection(index, hash, false)
            pendingJumpRef.current = null
          }
        }, 650)
      })
    }

    const resolveRelativeHref = (href: string, fromSectionIndex?: number): string => {
      if (typeof fromSectionIndex !== 'number') return href
      const secId = sections[fromSectionIndex]?.id
      if (typeof secId !== 'string' || !secId) return href
      try {
        // Resolve relative link (e.g., ch05.xhtml#id or ../Text/ch05.xhtml) against OPF-relative section path
        const resolved = new URL(href, `https://epub.local/${secId.replace(/^\/+/, '')}`)
        return `${resolved.pathname.replace(/^\/+/, '')}${resolved.hash}`
      } catch {
        return href
      }
    }

    const handleHref = async (target: string | number, fromSectionIndex?: number) => {
      const fb = foliateBookRef.current
      if (!fb) return
      if (typeof target === 'number') {
        onBeforeNavigate?.()
        scrollToSection(Math.max(0, Math.min(fb.sections.length - 1, target)))
        return
      }
      if (target.startsWith('sec:')) {
        onBeforeNavigate?.()
        const idx = parseInt(target.slice(4), 10)
        if (!Number.isNaN(idx)) scrollToSection(idx)
        return
      }
      if (target.startsWith('#') && typeof fromSectionIndex === 'number') {
        onBeforeNavigate?.()
        scrollToSection(fromSectionIndex, true, target)
        return
      }

      const candidate = resolveRelativeHref(target, fromSectionIndex)
      const hashIdx = candidate.indexOf('#')
      const hash = hashIdx !== -1 ? candidate.slice(hashIdx) : undefined

      try {
        let resolved = await fb.resolveHref?.(candidate)
        if (!resolved && candidate !== target) {
          resolved = await fb.resolveHref?.(target)
        }
        if (resolved && typeof resolved.index === 'number' && resolved.index >= 0) {
          onBeforeNavigate?.()
          const mapped = sectionIndexMapRef.current.get(resolved.index) ?? resolved.index
          scrollToSection(mapped, true, hash)
        }
      } catch {
        // ignore unresolvable href
      }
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
      goTo: (target, fromSectionIndex) => {
        handleHref(target, fromSectionIndex)
      },
      goToFraction: (fraction) => {
        const el = scrollRef.current
        if (!el) return
        const clamped = Math.max(0, Math.min(1, fraction))
        const max = Math.max(0, el.scrollHeight - el.clientHeight)
        el.scrollTo({ top: clamped * max, behavior: 'smooth' })
        // Pre-warm sections around estimated index
        if (sections.length > 0) {
          const est = Math.floor(clamped * (sections.length - 1))
          setNearSet((prev) => {
            const next = new Set(prev)
            for (let i = Math.max(0, est - 1); i <= Math.min(sections.length - 1, est + 2); i++) next.add(i)
            return next
          })
        }
      },
      getCurrentLocator: () => `scroll:${lastRatioRef.current.toFixed(5)}:${currentIndexRef.current}`,
      search: async (query: string) => {
        const q = query.trim().toLowerCase()
        if (!q || sections.length === 0) return []
        const hits: SearchHit[] = []
        for (let i = 0; i < sections.length; i++) {
          try {
            const doc = await sections[i].createDocument?.()
            const text = doc?.body?.textContent?.replace(/\s+/g, ' ').trim() || ''
            const lower = text.toLowerCase()
            let idx = lower.indexOf(q)
            let countOnSec = 0
            while (idx !== -1 && countOnSec < 3 && hits.length < 80) {
              const start = Math.max(0, idx - 45)
              const end = Math.min(text.length, idx + q.length + 65)
              const snippet = `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
              hits.push({
                id: `sec_hit_${i}_${idx}`,
                label: `Section ${i + 1}`,
                snippet,
                target: `sec:${i}`,
              })
              countOnSec++
              idx = lower.indexOf(q, idx + q.length)
            }
            if (hits.length >= 80) break
          } catch {
            // skip section if unreadable
          }
        }
        return hits
      },
    }))

    // Load entire book spine via foliate-js makeBook
    useEffect(() => {
      let cancelled = false
      const init = async () => {
        setLoading(true)
        setError(null)
        restoredRef.current = false
        try {
          const modPath = new URL('foliate-js/view.js', document.baseURI).href
          const mod = await import(/* @vite-ignore */ modPath)
          if (cancelled) return
          const ext = book.format.toLowerCase()
          const file = new File([buffer.slice(0)], `${book.title}.${ext}`)
          const fb: FoliateBook = await mod.makeBook(file)
          if (cancelled) {
            fb?.destroy?.()
            return
          }
          foliateBookRef.current = fb
          const allSections = fb.sections || []
          const linearEntries = allSections
            .map((s, origIdx) => ({ s, origIdx }))
            .filter(({ s }) => s.linear !== 'no')
          const usedEntries =
            linearEntries.length > 0
              ? linearEntries
              : allSections.map((s, origIdx) => ({ s, origIdx }))
          const idxMap = new Map<number, number>()
          usedEntries.forEach((entry, renderedIdx) => idxMap.set(entry.origIdx, renderedIdx))
          sectionIndexMapRef.current = idxMap
          const list = usedEntries.map((e) => e.s)
          setSections(list)

          // Resolve initial chapter from saved locator
          let startIdx = 0
          if (book.locator?.startsWith('scroll:')) {
            const parts = book.locator.split(':')
            const idx = parseInt(parts[2] || '0', 10)
            if (!Number.isNaN(idx)) startIdx = Math.max(0, Math.min(list.length - 1, idx))
          } else if (book.progress > 0 && list.length > 1) {
            startIdx = Math.floor(book.progress * (list.length - 1))
          }

          const initialSet = new Set<number>()
          for (let i = Math.max(0, startIdx - 1); i <= Math.min(list.length - 1, startIdx + 3); i++) {
            initialSet.add(i)
          }
          setNearSet(initialSet)

          if (fb.toc) {
            onTocLoaded(fb.toc)
            const flat: { label: string; index: number }[] = []
            const flatten = async (items: TocItem[]) => {
              for (const item of items) {
                try {
                  const res = await fb.resolveHref?.(item.href)
                  if (res && typeof res.index === 'number') {
                    const mapped = idxMap.get(res.index) ?? res.index
                    flat.push({ label: item.label, index: mapped })
                  }
                } catch {
                  // ignore
                }
                if (item.subitems?.length) await flatten(item.subitems)
              }
            }
            flatten(fb.toc).then(() => {
              if (!cancelled) {
                flat.sort((a, b) => a.index - b.index)
                setTocFlat(flat)
              }
            })
          }

          setLoading(false)
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to open book')
            setLoading(false)
          }
        }
      }
      init()
      return () => {
        cancelled = true
        try {
          foliateBookRef.current?.destroy?.()
        } catch {
          // ignore
        }
        foliateBookRef.current = null
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [book.id, buffer])

    // Restore saved scroll position once sections render
    useEffect(() => {
      if (loading || restoredRef.current || sections.length === 0) return
      restoredRef.current = true
      const el = scrollRef.current
      if (!el) return
      if (book.locator?.startsWith('scroll:')) {
        const parts = book.locator.split(':')
        const idx = parseInt(parts[2] || '0', 10)
        if (!Number.isNaN(idx) && idx > 0) {
          setTimeout(() => scrollToSection(idx, false), 150)
          return
        }
      }
      if (book.progress > 0.01) {
        setTimeout(() => {
          const max = Math.max(0, el.scrollHeight - el.clientHeight)
          el.scrollTop = book.progress * max
        }, 200)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, sections.length])

    // Track scroll via requestAnimationFrame to keep CPU low & smooth
    const scrollRafRef = useRef<number | null>(null)
    const handleScroll = () => {
      if (scrollRafRef.current !== null) return
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null
        const el = scrollRef.current
        if (!el || sections.length === 0) return
        const max = Math.max(1, el.scrollHeight - el.clientHeight)
        const ratio = Math.min(1, Math.max(0, el.scrollTop / max))
        lastRatioRef.current = ratio

        // Find which section is currently at the top third of the viewport
        const viewportMid = el.scrollTop + Math.min(220, el.clientHeight * 0.25)
        let activeIdx = 0
        sectionRefs.current.forEach((node, idx) => {
          if (node.offsetTop <= viewportMid) {
            if (idx >= activeIdx) activeIdx = idx
          }
        })
        currentIndexRef.current = activeIdx
        const activeNode = sectionRefs.current.get(activeIdx)
        if (activeNode && activeNode.offsetHeight > 0) {
          sectionOffsetRef.current = Math.max(
            0,
            Math.min(1, (el.scrollTop - activeNode.offsetTop) / activeNode.offsetHeight)
          )
        }

        // Preload nearby chapters ahead and behind seamlessly
        setNearSet((prev) => {
          let changed = false
          const next = new Set(prev)
          for (let i = Math.max(0, activeIdx - 1); i <= Math.min(sections.length - 1, activeIdx + 2); i++) {
            if (!next.has(i)) {
              next.add(i)
              changed = true
            }
          }
          return changed ? next : prev
        })

        // Match active chapter title from flattened TOC
        let activeChapter = ''
        for (const item of tocFlat) {
          if (item.index <= activeIdx) activeChapter = item.label
          else break
        }

        onRelocate({
          locator: `scroll:${ratio.toFixed(5)}:${activeIdx}`,
          progress: ratio,
          chapter: activeChapter || `Section ${activeIdx + 1} of ${sections.length}`,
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
        el.scrollTop += (settings.autoScrollSpeed * 28 * dt) / 1000
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(raf)
    }, [settings.autoScrollSpeed])

    const mountRef = (index: number, el: HTMLDivElement | null) => {
      if (el) sectionRefs.current.set(index, el)
      else sectionRefs.current.delete(index)
    }

    const maxWidth = settings.fullWidth
      ? '100%'
      : settings.columns === 2
        ? '1120px'
        : `${Math.max(580, 920 - settings.marginX * 2)}px`

    const sidePadding = settings.fullWidth ? Math.max(16, Math.min(80, settings.marginX)) : 24

    return (
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="relative h-full w-full overflow-y-auto scroll-smooth"
        style={{
          background: theme.bg,
          color: theme.fg,
        }}
      >
        {loading && (
          <div className="flex h-full items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div
                className="h-9 w-9 animate-spin rounded-full border-2 border-t-transparent"
                style={{ borderColor: theme.accent, borderTopColor: 'transparent' }}
              />
              <span className="text-sm font-medium opacity-75">
                Preparing full book for smooth scroll…
              </span>
            </div>
          </div>
        )}

        {error && (
          <div className="flex h-full items-center justify-center p-8">
            <div className="max-w-md rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center">
              <p className="font-semibold text-red-400">Could not render this book</p>
              <p className="mt-2 text-xs opacity-80">{error}</p>
            </div>
          </div>
        )}

        {!loading && !error && (
          <div
            className="mx-auto w-full pt-12 pb-32"
            style={{
              maxWidth,
              paddingLeft: `${sidePadding}px`,
              paddingRight: `${sidePadding}px`,
            }}
          >
            {/* Subtle book opening header */}
            <div className="mb-12 text-center">
              <div className="text-[11px] font-semibold tracking-[0.2em] uppercase opacity-45">
                {book.format} · {sections.length} Sections
              </div>
              <h1 className="mt-3 font-serif text-3xl font-bold tracking-tight sm:text-4xl">
                {book.title}
              </h1>
              <p className="mt-2 text-sm opacity-65">{book.author}</p>
              <div
                className="mx-auto mt-6 h-px w-20 opacity-25"
                style={{ background: theme.fg }}
              />
            </div>

            {sections.map((section, idx) => (
              <ChapterBlock
                key={`${book.id}_sec_${idx}`}
                section={section}
                index={idx}
                isNear={nearSet.has(idx)}
                isFirst={idx === 0}
                settings={settings}
                themeBg={theme.bg}
                themeFg={theme.fg}
                themeAccent={theme.accent}
                themeIsDark={theme.isDark}
                onMountRef={mountRef}
                onSelection={onSelection}
                onLinkClick={handleHref}
                onLinkContextMenu={(href, isExternal, x, y, sectionIndex) => {
                  onLinkContextMenu?.({ href, isExternal, x, y, sectionIndex })
                }}
                onHeightChange={() => {
                  const pj = pendingJumpRef.current
                  if (pj && pj.index === idx) {
                    requestAnimationFrame(() => scrollToHashInSection(pj.index, pj.hash, false))
                  }
                }}
              />
            ))}

            {/* End of book marker */}
            <div className="mt-16 flex flex-col items-center gap-2 py-12 text-center opacity-50">
              <span className="font-serif text-xl">❦</span>
              <span className="text-xs font-medium tracking-widest uppercase">
                End of {book.title}
              </span>
            </div>
          </div>
        )}
      </div>
    )
  }
)

ContinuousBookReader.displayName = 'ContinuousBookReader'
