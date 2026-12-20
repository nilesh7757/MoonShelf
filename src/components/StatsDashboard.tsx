import React, { useMemo } from 'react'
import { Award, BookOpen, Clock, Flame, Highlighter } from 'lucide-react'
import type { BookRecord, ReadingSessionRecord } from '../types'
import { formatReadingTime } from '../lib/bookUtils'

interface Props {
  books: BookRecord[]
  sessions: ReadingSessionRecord[]
  totalHighlights: number
  onOpenBook: (book: BookRecord) => void
}

function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export const StatsDashboard: React.FC<Props> = ({
  books,
  sessions,
  totalHighlights,
  onOpenBook,
}) => {
  const sessionMap = useMemo(() => {
    const m = new Map<string, number>()
    for (const s of sessions) m.set(s.date, s.seconds)
    return m
  }, [sessions])

  const totalSeconds = useMemo(
    () => books.reduce((sum, b) => sum + (b.readingSeconds || 0), 0),
    [books]
  )
  const finishedCount = books.filter((b) => b.status === 'finished').length
  const readingCount = books.filter((b) => b.status === 'reading').length

  const streak = useMemo(() => {
    let count = 0
    const d = new Date()
    for (let i = 0; i < 365; i++) {
      const k = dateKey(d)
      if ((sessionMap.get(k) || 0) >= 60) {
        count++
      } else if (i > 0) {
        break
      }
      d.setDate(d.getDate() - 1)
    }
    return count
  }, [sessionMap])

  // Build last 98 days (14 weeks) heatmap
  const heatmapDays = useMemo(() => {
    const days: { date: string; seconds: number; label: string }[] = []
    const today = new Date()
    for (let i = 97; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(today.getDate() - i)
      const k = dateKey(d)
      days.push({
        date: k,
        seconds: sessionMap.get(k) || 0,
        label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      })
    }
    return days
  }, [sessionMap])

  const maxSession = Math.max(600, ...heatmapDays.map((d) => d.seconds))

  const topBooks = useMemo(
    () =>
      [...books]
        .filter((b) => b.readingSeconds > 0)
        .sort((a, b) => b.readingSeconds - a.readingSeconds)
        .slice(0, 6),
    [books]
  )
  const maxBookSec = Math.max(60, ...topBooks.map((b) => b.readingSeconds))

  const cards = [
    { label: 'Total Reading Time', value: formatReadingTime(totalSeconds), icon: Clock, color: '#6366f1' },
    { label: 'Current Streak', value: `${streak} ${streak === 1 ? 'day' : 'days'}`, icon: Flame, color: '#f59e0b' },
    { label: 'Finished / Reading', value: `${finishedCount} / ${readingCount}`, icon: Award, color: '#10b981' },
    { label: 'Saved Highlights', value: String(totalHighlights), icon: Highlighter, color: '#ec4899' },
  ]

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {cards.map((c) => {
          const Icon = c.icon
          return (
            <div
              key={c.label}
              className="rounded-2xl border p-5"
              style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
            >
              <div
                className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl"
                style={{ background: `${c.color}22`, color: c.color }}
              >
                <Icon size={18} />
              </div>
              <div className="text-2xl font-bold tracking-tight tabular-nums">{c.value}</div>
              <div className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
                {c.label}
              </div>
            </div>
          )
        })}
      </div>

      {/* 14-Week Activity Heatmap */}
      <section
        className="rounded-2xl border p-6"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold">Reading Activity (Last 14 Weeks)</h3>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              Tracked automatically while any book is open
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
            <span>Less</span>
            {[0.08, 0.3, 0.55, 0.8, 1].map((op) => (
              <span
                key={op}
                className="h-3 w-3 rounded-[3px]"
                style={{ background: op < 0.15 ? 'var(--bg-elevated)' : `rgba(99,102,241,${op})` }}
              />
            ))}
            <span>More</span>
          </div>
        </div>
        <div className="grid grid-flow-col grid-rows-7 gap-1.5 overflow-x-auto pb-1">
          {heatmapDays.map((d) => {
            const ratio = d.seconds / maxSession
            const bg =
              d.seconds <= 0
                ? 'var(--bg-elevated)'
                : ratio < 0.25
                  ? 'rgba(99, 102, 241, 0.32)'
                  : ratio < 0.55
                    ? 'rgba(99, 102, 241, 0.58)'
                    : ratio < 0.8
                      ? 'rgba(99, 102, 241, 0.8)'
                      : 'var(--accent)'
            return (
              <div
                key={d.date}
                title={`${d.label}: ${formatReadingTime(d.seconds)}`}
                className="h-4 w-4 rounded-[4px] transition hover:scale-110"
                style={{ background: bg }}
              />
            )
          })}
        </div>
      </section>

      {/* Top Books by Reading Time */}
      <section
        className="rounded-2xl border p-6"
        style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
      >
        <h3 className="mb-4 flex items-center gap-2 text-sm font-semibold">
          <BookOpen size={15} /> Most Read Books
        </h3>
        {topBooks.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Open a book and read for a minute to start building your reading chart.
          </p>
        ) : (
          <div className="space-y-3">
            {topBooks.map((b) => (
              <button
                key={b.id}
                onClick={() => onOpenBook(b)}
                className="block w-full cursor-pointer text-left group"
              >
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="truncate pr-4 font-medium group-hover:text-[var(--accent)]">
                    {b.title}
                  </span>
                  <span className="shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {formatReadingTime(b.readingSeconds)} · {Math.round(b.progress * 100)}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: 'var(--bg-elevated)' }}>
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(4, Math.round((b.readingSeconds / maxBookSec) * 100))}%`,
                      background: 'var(--accent)',
                    }}
                  />
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
