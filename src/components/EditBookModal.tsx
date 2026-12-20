import React, { useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import type { BookRecord, ReadingStatus } from '../types'
import { blobToDataUrl } from '../lib/bookUtils'
import { BookCover } from './BookCover'

interface Props {
  book: BookRecord
  onSave: (patch: Partial<BookRecord>) => void
  onClose: () => void
}

export const EditBookModal: React.FC<Props> = ({ book, onSave, onClose }) => {
  const [title, setTitle] = useState(book.title)
  const [author, setAuthor] = useState(book.author)
  const [status, setStatus] = useState<ReadingStatus>(book.status)
  const [coverDataUrl, setCoverDataUrl] = useState<string | undefined>(book.coverDataUrl)
  const coverInputRef = useRef<HTMLInputElement>(null)

  const handleCoverPick = async (file: File) => {
    const dataUrl = await blobToDataUrl(file, 420)
    if (dataUrl) setCoverDataUrl(dataUrl)
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl"
        style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--border-subtle)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-bold">Edit Book Details</h3>
          <button
            onClick={onClose}
            className="cursor-pointer rounded-lg p-1 hover:bg-[var(--bg-hover)]"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex gap-5">
          <div className="w-24 shrink-0">
            <BookCover book={{ ...book, title, author, coverDataUrl }} showBadge={false} />
            <input
              ref={coverInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleCoverPick(f)
                e.target.value = ''
              }}
            />
            <button
              onClick={() => coverInputRef.current?.click()}
              className="mt-2 flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <ImagePlus size={12} /> Cover
            </button>
          </div>

          <div className="min-w-0 flex-1 space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Title
              </label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Author
              </label>
              <input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full rounded-xl border px-3 py-2 text-sm outline-none focus:border-[var(--accent)]"
                style={{ background: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold" style={{ color: 'var(--text-secondary)' }}>
                Reading Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ReadingStatus)}
                className="w-full rounded-xl border px-3 py-2 text-sm outline-none"
                style={{
                  background: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="unread">Unread</option>
                <option value="reading">Reading</option>
                <option value="finished">Finished</option>
              </select>
            </div>
          </div>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="cursor-pointer rounded-xl border px-4 py-2 text-xs font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onSave({
                title: title.trim() || book.title,
                author: author.trim() || book.author,
                status,
                coverDataUrl,
                progress: status === 'finished' ? 1 : book.progress,
              })
              onClose()
            }}
            className="cursor-pointer rounded-xl px-4 py-2 text-xs font-semibold text-white"
            style={{ background: 'var(--accent)' }}
          >
            Save Changes
          </button>
        </div>
      </div>
    </div>
  )
}
