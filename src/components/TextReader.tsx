import React, { useEffect, useMemo, useRef } from 'react'
import type { BookRecord, ReaderSettings } from '../types'
import { resolveBookTheme } from '../themes'

interface Props {
  book: BookRecord
  buffer: ArrayBuffer
  settings: ReaderSettings
  onRelocate: (payload: { locator: string; progress: number }) => void
}

export const TextReader: React.FC<Props> = ({ book, buffer, settings, onRelocate }) => {
  const scrollRef = useRef<HTMLDivElement>(null)
  const theme = resolveBookTheme(settings)

  const content = useMemo(() => {
    const decoder = new TextDecoder('utf-8')
    return decoder.decode(buffer)
  }, [buffer])

  const paragraphs = useMemo(() => {
    return content.split(/\n{2,}/).filter((p) => p.trim().length > 0)
  }, [content])

  useEffect(() => {
    const el = scrollRef.current
    if (!el || !book.locator) return
    const ratio = parseFloat(book.locator)
    if (!Number.isNaN(ratio) && ratio > 0) {
      requestAnimationFrame(() => {
        el.scrollTop = ratio * Math.max(0, el.scrollHeight - el.clientHeight)
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id])

  useEffect(() => {
    if (settings.autoScrollSpeed <= 0) return
    const el = scrollRef.current
    if (!el) return
    const id = window.setInterval(() => {
      el.scrollTop += settings.autoScrollSpeed * 0.8
    }, 24)
    return () => window.clearInterval(id)
  }, [settings.autoScrollSpeed])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const max = Math.max(1, el.scrollHeight - el.clientHeight)
    const ratio = Math.min(1, Math.max(0, el.scrollTop / max))
    onRelocate({ locator: ratio.toFixed(4), progress: ratio })
  }

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="h-full w-full overflow-y-auto"
      style={{
        background: theme.bg,
        color: settings.fontColorOverride || theme.fg,
      }}
    >
      <article
        className="mx-auto py-12"
        style={{
          maxWidth: settings.fullWidth ? '100%' : settings.columns === 2 ? '1100px' : '760px',
          paddingLeft: `${settings.marginX}px`,
          paddingRight: `${settings.marginX}px`,
          fontFamily: settings.fontFamily,
          fontSize: `${settings.fontSize}px`,
          fontWeight: settings.fontWeight || 400,
          lineHeight: settings.lineHeight,
          letterSpacing: `${settings.letterSpacing}em`,
          textAlign: settings.textAlign,
          columnCount: settings.columns,
          columnGap: '48px',
        }}
      >
        <h1 className="mb-8 text-3xl font-bold tracking-tight" style={{ color: settings.fontColorOverride || theme.fg }}>
          {book.title}
        </h1>
        {paragraphs.map((p, idx) => {
          if (book.format === 'MD' && p.startsWith('#')) {
            const match = p.match(/^(#{1,4})\s+(.*)/)
            if (match) {
              return (
                <h2
                  key={idx}
                  className="mt-8 mb-3 font-semibold tracking-tight"
                  style={{ fontSize: `${settings.fontSize * (1.5 - match[1].length * 0.1)}px` }}
                >
                  {match[2]}
                </h2>
              )
            }
          }
          return (
            <p
              key={idx}
              className="whitespace-pre-wrap"
              style={{
                marginBottom: `${settings.paragraphSpacing ?? 0.9}em`,
                textIndent: settings.paragraphIndent ? '1.6em' : undefined,
              }}
            >
              {p}
            </p>
          )
        })}
      </article>
    </div>
  )
}
