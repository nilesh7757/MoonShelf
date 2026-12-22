import type { BookFormat, BookRecord } from '../types'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

export function detectFormat(fileName: string): BookFormat | null {
  const lower = fileName.toLowerCase()
  if (lower.endsWith('.epub')) return 'EPUB'
  if (lower.endsWith('.pdf')) return 'PDF'
  if (lower.endsWith('.mobi') || lower.endsWith('.prc')) return 'MOBI'
  if (lower.endsWith('.azw3') || lower.endsWith('.azw') || lower.endsWith('.kf8')) return 'AZW3'
  if (lower.endsWith('.fb2') || lower.endsWith('.fb2.zip')) return 'FB2'
  if (lower.endsWith('.cbz')) return 'CBZ'
  if (lower.endsWith('.cbr')) return 'CBR'
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'MD'
  if (lower.endsWith('.txt')) return 'TXT'
  return null
}

export function cleanFileName(fileName: string): string {
  return fileName
    .replace(/\.(epub|pdf|mobi|azw3|azw|kf8|prc|fb2\.zip|fb2|cbz|cbr|txt|md|markdown)$/i, '')
    .replace(/[_]+/g, ' ')
    .trim()
}

export async function sha256Short(buf: ArrayBuffer): Promise<string> {
  const slice = buf.byteLength > 2_000_000 ? buf.slice(0, 2_000_000) : buf
  const hash = await crypto.subtle.digest('SHA-256', slice)
  const bytes = new Uint8Array(hash)
  return Array.from(bytes.slice(0, 12))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function normalizeText(value: unknown): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeText(item))
      .filter(Boolean)
      .join(', ')
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    if (typeof obj.name === 'string') return obj.name
    if (obj.name && typeof obj.name === 'object') return normalizeText(obj.name)
    const vals = Object.values(obj).filter((v): v is string => typeof v === 'string')
    if (vals.length > 0) return vals[0]
  }
  return ''
}

export async function blobToDataUrl(blob: Blob, maxWidth = 360): Promise<string> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      try {
        const scale = Math.min(1, maxWidth / (img.width || maxWidth))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(img.width * scale))
        canvas.height = Math.max(1, Math.round(img.height * scale))
        const ctx = canvas.getContext('2d')
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/webp', 0.82))
      } catch {
        resolve('')
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve('')
    }
    img.src = url
  })
}

async function extractPdfMeta(buf: ArrayBuffer, fallbackTitle: string) {
  const loadingTask = pdfjsLib.getDocument({ data: buf.slice(0) })
  const doc = await loadingTask.promise
  let title = fallbackTitle
  let author = 'Unknown Author'
  let coverDataUrl: string | undefined
  try {
    const meta = await doc.getMetadata()
    const info = meta?.info as Record<string, string> | undefined
    if (info?.Title?.trim()) title = info.Title.trim()
    if (info?.Author?.trim()) author = info.Author.trim()
  } catch {
    // ignore
  }
  try {
    const page = await doc.getPage(1)
    const vp = page.getViewport({ scale: 1 })
    const scale = Math.min(1.2, 340 / vp.width)
    const viewport = page.getViewport({ scale })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const ctx = canvas.getContext('2d')
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise
      coverDataUrl = canvas.toDataURL('image/webp', 0.82)
    }
  } catch {
    // ignore cover failure
  }
  const totalPages = doc.numPages
  await loadingTask.destroy()
  return { title, author, coverDataUrl, totalPages }
}

async function extractFoliateMeta(file: File, fallbackTitle: string) {
  const viewModPath = new URL('foliate-js/view.js', document.baseURI).href
  const mod = await import(/* @vite-ignore */ viewModPath)
  if (!mod?.makeBook) {
    return { title: fallbackTitle, author: 'Unknown Author', coverDataUrl: undefined }
  }
  const book = await mod.makeBook(file)
  const title = normalizeText(book?.metadata?.title) || fallbackTitle
  const author = normalizeText(book?.metadata?.author) || 'Unknown Author'
  let coverDataUrl: string | undefined
  try {
    const coverBlob = await book?.getCover?.()
    if (coverBlob instanceof Blob) {
      coverDataUrl = await blobToDataUrl(coverBlob)
    }
  } catch {
    // ignore
  }
  try {
    book?.destroy?.()
  } catch {
    // ignore
  }
  return { title, author, coverDataUrl }
}

export async function createBookFromBuffer(
  buf: ArrayBuffer,
  fileName: string,
  filePath?: string
): Promise<{ record: BookRecord; isTxt: boolean } | null> {
  const format = detectFormat(fileName)
  if (!format) return null

  const id = await sha256Short(buf)
  const fallbackTitle = cleanFileName(fileName)
  let title = fallbackTitle
  let author = 'Unknown Author'
  let coverDataUrl: string | undefined
  let totalPages: number | undefined

  try {
    if (format === 'PDF') {
      const meta = await extractPdfMeta(buf, fallbackTitle)
      title = meta.title
      author = meta.author
      coverDataUrl = meta.coverDataUrl
      totalPages = meta.totalPages
    } else if (format === 'CBR') {
      // Cover extracted lazily inside CbrReader on first open (or fallback gradient cover)
    } else if (format !== 'TXT' && format !== 'MD') {
      const file = new File([buf], fileName)
      const meta = await extractFoliateMeta(file, fallbackTitle)
      title = meta.title
      author = meta.author
      coverDataUrl = meta.coverDataUrl
    }
  } catch {
    // Fallback to filename metadata if book parser throws
  }

  return {
    isTxt: format === 'TXT' || format === 'MD',
    record: {
      id,
      title,
      author,
      format,
      filePath,
      fileSize: buf.byteLength,
      coverDataUrl,
      addedAt: Date.now(),
      progress: 0,
      status: 'unread',
      favorite: false,
      shelfIds: [],
      readingSeconds: 0,
      totalPages,
    },
  }
}

export function formatReadingTime(seconds: number): string {
  if (!seconds || seconds < 60) return seconds > 0 ? '<1m' : '0m'
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  if (hrs === 0) return `${mins}m`
  return `${hrs}h ${mins}m`
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function timeAgo(ts?: number): string {
  if (!ts) return 'Never'
  const diff = Date.now() - ts
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d ago`
  return new Date(ts).toLocaleDateString()
}

export function generateFallbackCoverGradient(title: string): string {
  const palettes = [
    ['#1e3a5f', '#3b82f6'],
    ['#3b1d4a', '#a855f7'],
    ['#1c3b35', '#10b981'],
    ['#4a2511', '#f59e0b'],
    ['#421a2d', '#ec4899'],
    ['#1f2937', '#6366f1'],
    ['#332c20', '#ca8a04'],
  ]
  let hash = 0
  for (let i = 0; i < title.length; i++) hash = (hash * 31 + title.charCodeAt(i)) | 0
  const [a, b] = palettes[Math.abs(hash) % palettes.length]
  return `linear-gradient(145deg, ${a} 0%, ${b} 100%)`
}
