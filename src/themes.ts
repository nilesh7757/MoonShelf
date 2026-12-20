import type { AppTheme, BookTheme, ReaderSettings } from './types'

export const APP_THEMES: AppTheme[] = [
  { id: 'pop-dark', name: 'Pop! Dark', swatch: '#14161f', isDark: true },
  { id: 'midnight-oled', name: 'Midnight OLED', swatch: '#050507', isDark: true },
  { id: 'forest-slate', name: 'Forest Slate', swatch: '#121a18', isDark: true },
  { id: 'pop-light', name: 'Daylight', swatch: '#f5f6f9', isDark: false },
  { id: 'warm-paper', name: 'Warm Paper', swatch: '#f3ede2', isDark: false },
]

export const BOOK_THEMES: BookTheme[] = [
  { id: 'cotton-rag', name: 'Cotton Rag', bg: '#faf6ee', fg: '#26211c', accent: '#92400e', isDark: false, texture: 'grain' },
  { id: 'laid-paper', name: 'Laid Paper', bg: '#f6f1e6', fg: '#2c251d', accent: '#7c2d12', isDark: false, texture: 'laid' },
  { id: 'parchment', name: 'Parchment', bg: '#ede2cb', fg: '#2f2419', accent: '#854d0e', isDark: false, texture: 'grain' },
  { id: 'oatmeal', name: 'Oatmeal', bg: '#e8e0d0', fg: '#2d2922', accent: '#6b4c35', isDark: false, texture: 'speckle' },
  { id: 'kozo-washi', name: 'Kozo Washi', bg: '#f4eee2', fg: '#2a241e', accent: '#9f1239', isDark: false, texture: 'washi' },
  { id: 'archival-blue', name: 'Archival', bg: '#e4e9ee', fg: '#1e2730', accent: '#1d4ed8', isDark: false, texture: 'grain' },
  { id: 'sepia', name: 'Sepia', bg: '#f4ecd8', fg: '#3f3021', accent: '#a16207', isDark: false, texture: 'grain' },
  { id: 'soft-green', name: 'Eye Comfort', bg: '#cce8cf', fg: '#1c2b1e', accent: '#15803d', isDark: false },
  { id: 'day', name: 'Crisp Day', bg: '#ffffff', fg: '#1c1e26', accent: '#3b82f6', isDark: false },
  { id: 'e-ink', name: 'E-Ink Paper', bg: '#e8e8e4', fg: '#111111', accent: '#111111', isDark: false, texture: 'grain' },
  { id: 'solarized-light', name: 'Solar Light', bg: '#fdf6e3', fg: '#586e75', accent: '#268bd2', isDark: false },
  { id: 'solarized-dark', name: 'Solar Dark', bg: '#002b36', fg: '#93a1a1', accent: '#2aa198', isDark: true },
  { id: 'night-oled', name: 'Night OLED', bg: '#000000', fg: '#b8bec9', accent: '#60a5fa', isDark: true },
]

export const FONT_OPTIONS = [
  { label: 'Serif (Georgia)', value: 'Georgia, "Noto Serif", "Liberation Serif", serif' },
  { label: 'Literata / Book', value: '"Literata", "Charter", "Bitstream Charter", Georgia, serif' },
  { label: 'Clean Sans', value: '"Inter", "Fira Sans", "Ubuntu", system-ui, sans-serif' },
  { label: 'Humanist Sans', value: '"Atkinson Hyperlegible", "Cantarell", "Noto Sans", sans-serif' },
  { label: 'Monospace', value: '"JetBrains Mono", "Fira Code", "Ubuntu Mono", monospace' },
]

export const HIGHLIGHT_COLORS = {
  amber: { label: 'Amber', bg: 'rgba(251, 191, 36, 0.35)', stroke: '#f59e0b', dot: '#f59e0b' },
  green: { label: 'Green', bg: 'rgba(52, 211, 153, 0.32)', stroke: '#10b981', dot: '#10b981' },
  blue: { label: 'Blue', bg: 'rgba(96, 165, 250, 0.32)', stroke: '#3b82f6', dot: '#3b82f6' },
  pink: { label: 'Pink', bg: 'rgba(244, 114, 182, 0.32)', stroke: '#ec4899', dot: '#ec4899' },
  purple: { label: 'Purple', bg: 'rgba(167, 139, 250, 0.35)', stroke: '#8b5cf6', dot: '#8b5cf6' },
} as const

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  bookThemeId: 'sepia',
  customBg: '#f6f1e7',
  customFg: '#22201c',
  fontFamily: 'Georgia, "Noto Serif", "Liberation Serif", serif',
  fontSize: 18,
  lineHeight: 1.65,
  marginX: 48,
  marginY: 40,
  letterSpacing: 0,
  textAlign: 'justify',
  flow: 'scrolled',
  columns: 1,
  dimOverlay: 0,
  warmth: 0,
  readingRuler: false,
  autoScrollSpeed: 0,
  fullWidth: true,
  lampVignette: true,
  pageEdges: true,
  paperSound: false,
  pdfZoom: 1.25,
}

export function resolveBookTheme(settings: ReaderSettings): BookTheme {
  if (settings.bookThemeId === 'custom') {
    const hex = settings.customBg.replace('#', '')
    const r = parseInt(hex.slice(0, 2) || 'ff', 16)
    const g = parseInt(hex.slice(2, 4) || 'ff', 16)
    const b = parseInt(hex.slice(4, 6) || 'ff', 16)
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    return {
      id: 'custom',
      name: 'Custom',
      bg: settings.customBg,
      fg: settings.customFg,
      accent: '#3b82f6',
      isDark: lum < 0.5,
    }
  }
  return BOOK_THEMES.find((t) => t.id === settings.bookThemeId) ?? BOOK_THEMES[1]
}
