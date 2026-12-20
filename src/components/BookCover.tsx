import React from 'react'
import type { BookRecord } from '../types'
import { generateFallbackCoverGradient } from '../lib/bookUtils'

interface Props {
  book: BookRecord
  className?: string
  showBadge?: boolean
}

export const BookCover: React.FC<Props> = ({ book, className = '', showBadge = true }) => {
  return (
    <div
      className={`relative aspect-[2/3] w-full overflow-hidden rounded-lg select-none book-card-shadow ${className}`}
      style={{
        background: book.coverDataUrl ? '#1e212b' : generateFallbackCoverGradient(book.title),
      }}
    >
      {book.coverDataUrl ? (
        <img
          src={book.coverDataUrl}
          alt={book.title}
          className="h-full w-full object-cover"
          draggable={false}
        />
      ) : (
        <div className="flex h-full flex-col justify-between p-4 text-white">
          <div className="text-[10px] font-semibold tracking-widest uppercase opacity-70">
            {book.format}
          </div>
          <div>
            <div className="line-clamp-4 font-serif text-sm leading-snug font-bold drop-shadow">
              {book.title}
            </div>
            <div className="mt-1.5 line-clamp-1 text-[11px] opacity-80">{book.author}</div>
          </div>
        </div>
      )}

      {/* Subtle spine sheen */}
      <div
        className="pointer-events-none absolute inset-y-0 left-0 w-3"
        style={{
          background:
            'linear-gradient(90deg, rgba(0,0,0,0.32) 0%, rgba(255,255,255,0.12) 45%, rgba(0,0,0,0) 100%)',
        }}
      />

      {showBadge && (
        <span className="absolute top-2 right-2 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white backdrop-blur-sm">
          {book.format}
        </span>
      )}

      {book.progress > 0 && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/40">
          <div
            className="h-full transition-all"
            style={{
              width: `${Math.min(100, Math.round(book.progress * 100))}%`,
              background: 'var(--accent)',
            }}
          />
        </div>
      )}
    </div>
  )
}
