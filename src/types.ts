export type BookFormat = 'EPUB' | 'PDF' | 'MOBI' | 'AZW3' | 'FB2' | 'CBZ' | 'CBR' | 'TXT' | 'MD'

export type ReadingStatus = 'unread' | 'reading' | 'finished'

export interface BookRecord {
  id: string
  title: string
  author: string
  format: BookFormat
  filePath?: string
  fileSize: number
  coverDataUrl?: string
  addedAt: number
  lastOpenedAt?: number
  progress: number // 0 to 1
  locator?: string // EPUB CFI or PDF page number string
  currentChapter?: string
  totalPages?: number
  currentPage?: number
  status: ReadingStatus
  favorite: boolean
  shelfIds: string[]
  readingSeconds: number
}

export interface ShelfRecord {
  id: string
  name: string
  icon: string
  createdAt: number
}

export interface BookmarkRecord {
  id: string
  bookId: string
  locator: string
  label: string
  progress: number
  createdAt: number
}

export interface HighlightRecord {
  id: string
  bookId: string
  locator: string
  text: string
  note?: string
  color: 'amber' | 'green' | 'blue' | 'pink' | 'purple'
  chapter?: string
  type?: 'text' | 'area'
  imageDataUrl?: string
  createdAt: number
}

export interface ReadingSessionRecord {
  date: string // YYYY-MM-DD
  seconds: number
}

export interface CustomFontRecord {
  id: string
  name: string
  family: string
  dataUrl: string
  createdAt: number
}

export interface StudyNoteRecord {
  bookId: string
  markdown: string
  excalidrawJson?: string
  updatedAt: number
}

export interface SearchHit {
  id: string
  label: string
  snippet: string
  target: string | number
}

export type AppThemeId = 'pop-dark' | 'midnight-oled' | 'pop-light' | 'warm-paper' | 'forest-slate'

export interface AppTheme {
  id: AppThemeId
  name: string
  swatch: string
  isDark: boolean
}

export type BookThemeId =
  | 'cotton-rag'
  | 'laid-paper'
  | 'parchment'
  | 'oatmeal'
  | 'kozo-washi'
  | 'archival-blue'
  | 'cotton-rag-dark'
  | 'laid-paper-dark'
  | 'parchment-dark'
  | 'oatmeal-dark'
  | 'kozo-washi-dark'
  | 'archival-blue-dark'
  | 'custom'

export interface BookTheme {
  id: BookThemeId
  name: string
  bg: string
  fg: string
  accent: string
  isDark: boolean
  texture?: 'grain' | 'laid' | 'washi' | 'speckle'
}

export interface ReaderSettings {
  bookThemeId: BookThemeId
  customBg: string
  customFg: string
  fontFamily: string
  fontSize: number
  fontWeight: 400 | 500 | 600
  fontColorOverride: string // empty string = use active book theme fg
  lineHeight: number
  paragraphSpacing: number // em
  paragraphIndent: boolean
  marginX: number
  marginY: number
  letterSpacing: number
  textAlign: 'left' | 'justify'
  flow: 'paginated' | 'scrolled'
  columns: 1 | 2
  dimOverlay: number // 0 to 0.7
  warmth: number // 0 to 0.65 (blue-light filter)
  readingRuler: boolean
  autoScrollSpeed: number // 0 (off) to 5
  fullWidth: boolean // fill whole window horizontally
  lampVignette: boolean // warm reading-lamp radial lighting
  pageEdges: boolean // stacked physical book edge thickness
  paperSound: boolean // subtle Web Audio page-turn rustle
  pdfZoom: number // 0.6 to 5.0
}

export interface ElectronAPI {
  isElectron: boolean
  openBooks: () => Promise<{ path: string; name: string; size: number }[]>
  openFolder: () => Promise<{ folder: string; files: { path: string; name: string; size: number }[] } | null>
  readFile: (filePath: string) => Promise<ArrayBuffer>
  fileExists: (filePath: string) => Promise<boolean>
  saveExport: (defaultName: string, content: string) => Promise<boolean>
  toggleFullscreen: () => Promise<boolean>
  openExternal: (url: string) => Promise<boolean>
  getPathForFile: (file: File) => string
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI
  }
}
