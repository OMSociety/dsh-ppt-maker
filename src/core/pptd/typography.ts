/** Shared PPTD font-stack normalization for the engine and source QA. */

export interface FontSlots {
  font: string
  fontEastAsian: string
}

export const DEFAULT_FONT_SLOTS: FontSlots = { font: 'Calibri', fontEastAsian: 'Microsoft YaHei' }

const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'default'])

function fontName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/^["']+|["']+$/g, '')
  return name === '' || GENERIC_FAMILIES.has(name.toLowerCase()) ? null : name
}

/** Split the CSS-style latin,ea pair used by PPTD into concrete family names. */
export function splitFontStack(value: string): string[] {
  return value.split(',').map(fontName).filter((name): name is string => name !== null)
}

export function hasUsableFontFamily(value: unknown): boolean {
  if (typeof value === 'string') return splitFontStack(value).length > 0
  if (!value || typeof value !== 'object') return false
  const rec = value as { latin?: unknown; ea?: unknown }
  return fontName(rec.latin) !== null || fontName(rec.ea) !== null
}

/** Resolve both OOXML typeface slots, using the supplied inherited/default slots for omissions. */
export function normalizeFontFamily(value: unknown, fallback: FontSlots = DEFAULT_FONT_SLOTS): FontSlots {
  if (typeof value === 'string') {
    const parts = splitFontStack(value)
    if (parts.length > 0) return { font: parts[0], fontEastAsian: parts[1] ?? parts[0] }
  } else if (value && typeof value === 'object') {
    const rec = value as { latin?: unknown; ea?: unknown }
    const latin = fontName(rec.latin)
    const ea = fontName(rec.ea)
    if (latin !== null || ea !== null) {
      return { font: latin ?? fallback.font, fontEastAsian: ea ?? latin ?? fallback.fontEastAsian }
    }
  }
  return { ...fallback }
}
