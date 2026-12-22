import React, { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { createExtractorFromData } from 'node-unrar-js'
import unrarWasmUrl from 'node-unrar-js/esm/js/unrar.wasm?url'
import type { BookRecord, ReaderSettings } from '../types'
import { blobToDataUrl } from '../lib/bookUtils'
import { resolveBookTheme } from '../themes'

export interface CbrReaderHandle {
  prev: () => void
  next: () => void
  goToPage: (page: number) => void
  goToFraction: (fraction: number) => void
}

interface Props {
  book: BookRecord
  buffer: ArrayBuffer
  settings: ReaderSettings
  onRelocate: (payload: { locator: string; progress: number; currentPage: number; totalPages: number }) => void
  onCoverExtracted?: (coverDataUrl: string) => void
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|avif|bmp)$/i

function mimeForName(name: string): string {
  const lower = name.toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.avif')) return 'image/avif'
  if (lower.endsWith('.bmp')) return 'image/bmp'
  return 'image/jpeg'
}

export const CbrReader = React.forwardRef<CbrReaderHandle, Props>(
  ({ book, buffer, settings, onRelocate, onCoverExtracted }, ref) => {
    const scrollRef = useRef<HTMLDivElement>(null)
    const imgRefs = useRef<Map<number, HTMLDivElement>>(new Map())
    const [pages, setPages] = useState<{ name: string; url: string }[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [pageNum, setPageNum] = useState(Math.max(1, Number(book.locator) || 1))
    const restoredRef = useRef(false)
    const theme = resolveBookTheme(settings)

    const scrollToPage = (p: number, smooth = true) => {
      const target = Math.max(1, Math.min(pages.length || 1, p))
      setPageNum(target)
      const el = imgRefs.current.get(target)
      if (el) {
        el.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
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
      goToPage: (p) => scrollToPage(p, false),
      goToFraction: (fraction) => {
        const el = scrollRef.current
        if (!el) return
        const max = Math.max(0, el.scrollHeight - el.clientHeight)
        el.scrollTo({ top: Math.max(0, Math.min(1, fraction)) * max, behavior: 'smooth' })
      },
    }))

    useEffect(() => {
      let cancelled = false
      const createdUrls: string[] = []

      const extract = async () => {
        setLoading(true)
        setError(null)
        restoredRef.current = false
        try {
          const wasmRes = await fetch(unrarWasmUrl)
          const wasmBinary = await wasmRes.arrayBuffer()
          const extractor = await createExtractorFromData({
            wasmBinary,
            data: buffer.slice(0),
          })
          const extracted = extractor.extract()
          const files = [...extracted.files]
            .filter((f) => !f.fileHeader.flags.directory && IMAGE_EXT.test(f.fileHeader.name) && f.extraction)
            .sort((a, b) => a.fileHeader.name.localeCompare(b.fileHeader.name, undefined, { numeric: true }))

          if (files.length === 0) {
            throw new Error('No image pages found inside this CBR archive.')
          }

          const list: { name: string; url: string }[] = []
          for (const f of files) {
            if (cancelled) break
            const data = f.extraction!
            const blob = new Blob([data as unknown as BlobPart], { type: mimeForName(f.fileHeader.name) })
            const url = URL.createObjectURL(blob)
            createdUrls.push(url)
            list.push({ name: f.fileHeader.name, url })
          }

          if (cancelled) {
            createdUrls.forEach((u) => URL.revokeObjectURL(u))
            return
          }

          // Save first comic page as cover thumbnail if missing
          if (!book.coverDataUrl && onCoverExtracted && files[0]?.extraction) {
            const coverBlob = new Blob([files[0].extraction as unknown as BlobPart], {
              type: mimeForName(files[0].fileHeader.name),
            })
            blobToDataUrl(coverBlob, 360)
              .then((dataUrl) => {
                if (dataUrl && !cancelled) onCoverExtracted(dataUrl)
              })
              .catch(() => {})
          }

          setPages(list)
          setLoading(false)
        } catch (err) {
          if (!cancelled) {
            setError(err instanceof Error ? err.message : 'Failed to extract CBR archive')
            setLoading(false)
          }
        }
      }

      extract()
      return () => {
        cancelled = true
        createdUrls.forEach((u) => URL.revokeObjectURL(u))
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [book.id, buffer])

    useEffect(() => {
      if (loading || restoredRef.current || pages.length === 0) return
      restoredRef.current = true
      const startPage = Math.max(1, Math.min(pages.length, Number(book.locator) || 1))
      if (startPage > 1) {
        window.setTimeout(() => scrollToPage(startPage, false), 150)
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, pages.length])

    const scrollRafRef = useRef<number | null>(null)
    const handleScroll = () => {
      if (scrollRafRef.current !== null) return
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null
        const el = scrollRef.current
        if (!el || pages.length === 0) return
        const probe = el.scrollTop + el.clientHeight * 0.3
        let active = 1
        imgRefs.current.forEach((node, p) => {
          if (node.offsetTop <= probe && p >= active) active = p
        })
        setPageNum(active)
        const max = Math.max(1, el.scrollHeight - el.clientHeight)
        const progress = Math.min(1, Math.max(0, el.scrollTop / max))
        onRelocate({
          locator: String(active),
          progress,
          currentPage: active,
          totalPages: pages.length,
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

    return (
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={`relative flex h-full w-full flex-col items-center overflow-y-auto ${
          settings.fullWidth ? 'px-0 pt-0 pb-20' : 'px-4 pt-6 pb-24'
        }`}
        style={{ background: theme.isDark ? '#090a0d' : '#e5e7eb' }}
      >
        {loading && (
          <div className="flex h-full items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div className="h-9 w-9 animate-spin rounded-full border-2 border-indigo-400 border-t-transparent" />
              <span className="text-sm font-medium opacity-75">Extracting comic pages…</span>
            </div>
          </div>
        )}

        {error && (
          <div className="my-auto max-w-md rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-center text-red-400">
            <p className="font-semibold">Could not open CBR archive</p>
            <p className="mt-2 text-xs opacity-80">{error}</p>
          </div>
        )}

        {!loading && !error && (
          <div className={`flex w-full flex-col items-center ${settings.fullWidth ? 'gap-1' : 'gap-4'}`}>
            {pages.map((p, idx) => (
              <div
                key={p.name}
                ref={(node) => {
                  if (node) imgRefs.current.set(idx + 1, node)
                  else imgRefs.current.delete(idx + 1)
                }}
                className="flex w-full justify-center"
              >
                <img
                  src={p.url}
                  alt={`Page ${idx + 1}`}
                  loading="lazy"
                  className={settings.fullWidth ? 'w-full max-w-none h-auto' : 'max-w-4xl w-full h-auto rounded-md shadow-xl'}
                />
              </div>
            ))}
          </div>
        )}

        {!loading && !error && pages.length > 0 && (
          <div className="fixed bottom-11 right-5 z-20 rounded-full bg-black/60 px-3 py-1 text-[11px] font-medium text-white backdrop-blur-md">
            Page {pageNum} / {pages.length}
          </div>
        )}
      </div>
    )
  }
)

CbrReader.displayName = 'CbrReader'
