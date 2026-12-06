import {
  emu,
  getShapeFill,
  getShapeFillOpacity,
  getShapeGradientFill,
  getShapeStroke,
  hasShapeImage,
  renameShape,
  setPresentationFonts,
  setPresentationTheme,
  setShapeBounds,
  setShapeFill,
  setShapeFlip,
  setShapeGradientFill,
  setShapeImageFill,
  setShapeImageOpacity,
  setShapeRotation,
  setShapeShadow,
  setShapeStroke,
  setShapeStrokeDash,
  setShapePatternFill,
  type Color,
  type Emu,
  type GradientFillOptions,
  type PatternFillOptions,
  type PresentationData,
  type PresentationFontsInput,
  type SlideShapeData,
  type ShadowOptions
} from '@office-kit/pptx'
import type { ElementBase, Theme } from '../../pptd/schema.js'
import { DEFAULT_FONT_SLOTS, hasUsableFontFamily, normalizeFontFamily, type FontSlots } from '../../pptd/typography.js'
import type { BuildContext } from '../types.js'

export const PX_TO_EMU = 12700

export function toEmu(px: number): Emu {
  return emu(Math.round(px * PX_TO_EMU))
}

export class ThemeResolver {
  private readonly colors: Record<string, string>
  private readonly theme: Theme
  private defaultFont: FontSlots

  constructor(theme: Theme | undefined) {
    this.theme = theme ?? {}
    this.colors = (this.theme.colors ?? {}) as Record<string, string>
    const body = (this.theme.textStyles as Record<string, any> | undefined)?.body?.fontFamily
    this.defaultFont = hasUsableFontFamily(body) ? normalizeFontFamily(body) : { ...DEFAULT_FONT_SLOTS }
  }

  /** Resolve a PPTD color to an engine Color; unknown $keys stay as-is (validation already flagged them). */
  color(value: unknown): Color | undefined {
    if (typeof value !== 'string') return undefined
    if (value.startsWith('$')) {
      const hit = this.colors[value.slice(1)]
      return (hit ?? value) as Color
    }
    return value as Color
  }

  /** Resolve both OOXML font slots, with style/body inheritance for omitted values. */
  fontFamily(value: unknown, styleKey?: string): FontSlots {
    let candidate = value
    if (candidate === undefined) {
      const styles = this.theme.textStyles as Record<string, any> | undefined
      candidate = styles?.[styleKey ?? 'body']?.fontFamily ?? styles?.body?.fontFamily
    }
    return normalizeFontFamily(candidate, this.defaultFont)
  }

  /** Imported archives contribute their existing minor theme as the omitted-run fallback. */
  useArchiveDefaults(fonts: { minorLatin?: string; minorEastAsian?: string }): void {
    this.defaultFont = normalizeFontFamily({ latin: fonts.minorLatin, ea: fonts.minorEastAsian })
  }

  /** Record a font family string into fontsUsed. */
  static collectFont(into: Set<string>, value: unknown): void {
    if (!hasUsableFontFamily(value)) return
    const slots = normalizeFontFamily(value)
    into.add(slots.font)
    into.add(slots.fontEastAsian)
  }
}

export function applyFill(
  shape: SlideShapeData,
  fill: Record<string, unknown> | undefined,
  resolver: ThemeResolver,
  ctx: BuildContext,
  where: string
): void {
  if (fill === undefined) return
  const type = fill.type
  if (type === 'solid') {
    const color = resolver.color(fill.color)
    if (color === undefined) { ctx.warnings.push(`${where}：solid 填充缺 color`); return }
    setShapeFill(shape, color)
  } else if (type === 'gradient') {
    const options = gradientOptionsOf(fill, resolver)
    if (!options) { ctx.warnings.push(`${where}：gradient 填充至少需要 2 个色标`); return }
    if (fill.gradientType === 'radial') {
      ctx.warnings.push(`${where}：径向渐变（radial）暂不支持，已按线性渐变处理`)
    }
    setShapeGradientFill(shape, options)
  } else if (type === 'pattern') {
    const options = patternOptionsOf(fill, resolver)
    if (!options) { ctx.warnings.push(`${where}：pattern 填充缺 preset、foreground 或 background`); return }
    setShapePatternFill(shape, options)
  } else if (type === 'image') {
    // Synchronous fill application can't await — media bytes are preloaded by the caller.
    const bytes = (fill as { __bytes?: Uint8Array }).__bytes
    if (bytes) {
      setShapeImageFill(shape, bytes)
    } else {
      ctx.warnings.push(`${where}：image 填充未能加载素材（${String(fill.src)}），已跳过填充`)
    }
  } else {
    ctx.warnings.push(`${where}：未知填充类型 ${String(type)}，已跳过`)
  }
}

/** PPTD PatternFill → 库的图案参数；缺字段时返回 null。 */
export function patternOptionsOf(fill: Record<string, unknown>, resolver: ThemeResolver): PatternFillOptions | null {
  const foreground = resolver.color(fill.foreground)
  const background = resolver.color(fill.background)
  if (typeof fill.preset !== 'string' || foreground === undefined || background === undefined) return null
  return { preset: fill.preset as PatternFillOptions['preset'], foreground: String(foreground), background: String(background) }
}

/** PPTD GradientFill → 库的渐变参数；有效色标不足 2 个时返回 null。 */
export function gradientOptionsOf(fill: Record<string, unknown>, resolver: ThemeResolver): GradientFillOptions | null {
  const stops = Array.isArray(fill.stops) ? fill.stops : []
  const mapped = stops
    .map((stop) => {
      const s = stop as { position?: unknown; color?: unknown }
      const color = resolver.color(s.color)
      if (typeof s.position !== 'number' || color === undefined) return null
      // HEX8 的末两位是透明度：库的色标把颜色与 opacity 分开传。
      const hex8 = /^#([0-9A-Fa-f]{6})([0-9A-Fa-f]{2})$/.exec(color)
      return hex8
        ? { offset: s.position, color: `#${hex8[1]}` as Color, opacity: parseInt(hex8[2], 16) / 255 }
        : { offset: s.position, color }
    })
    .filter((s): s is { offset: number; color: Color; opacity?: number } => s !== null)
  if (mapped.length < 2) return null
  return { stops: mapped, angleDeg: typeof fill.angle === 'number' ? fill.angle : 0 }
}

export function applyBorder(shape: SlideShapeData, border: Record<string, unknown> | undefined, resolver: ThemeResolver): void {
  if (border === undefined) return
  const color = resolver.color(border.color) ?? ('#000000' as Color)
  const width = typeof border.width === 'number' ? border.width : 1
  const gradient = border.gradient && typeof border.gradient === 'object'
    ? gradientOptionsOf(border.gradient as Record<string, unknown>, resolver)
    : null
  setShapeStroke(shape, gradient
    ? { widthEmu: toEmu(width) as unknown as number, fill: { kind: 'gradient', ...gradient } }
    : { color, widthEmu: toEmu(width) as unknown as number })
  const style = border.style
  if (style === 'dash') setShapeStrokeDash(shape, 'dash')
  else if (style === 'dot') setShapeStrokeDash(shape, 'sysDot')
}

export function applyShadow(shape: SlideShapeData, shadow: Record<string, unknown> | undefined, resolver: ThemeResolver): void {
  if (shadow === undefined) return
  setShapeShadow(shape, { ...shadowOptionsOf(shadow, resolver), alignment: 'ctr' })
}

/** PPTD Shadow → library ShadowOptions: HEX8 alpha splits into opacity, offset into distance and angle. */
export function shadowOptionsOf(shadow: Record<string, unknown>, resolver: ThemeResolver): ShadowOptions {
  const resolved = String(resolver.color(shadow.color) ?? '#000000')
  const hex8 = /^#([0-9A-Fa-f]{6})([0-9A-Fa-f]{2})$/.exec(resolved)
  const color = (hex8 ? `#${hex8[1]}` : resolved) as Color
  const blur = typeof shadow.blur === 'number' ? shadow.blur : 0
  const offset = Array.isArray(shadow.offset) ? (shadow.offset as number[]) : [0, 0]
  const [ox, oy] = [offset[0] ?? 0, offset[1] ?? 0]
  const dist = Math.sqrt(ox * ox + oy * oy)
  const angle = dist === 0 ? 0 : (Math.atan2(oy, ox) * 180) / Math.PI
  return {
    color,
    ...(hex8 ? { opacity: parseInt(hex8[2], 16) / 255 } : {}),
    blurEmu: toEmu(blur) as unknown as number,
    offsetEmu: toEmu(dist) as unknown as number,
    angleDeg: Math.round(angle)
  }
}

/** Common element geometry: bounds (required), rotation, flip, opacity. */
export function applyCommonGeometry(
  shape: SlideShapeData,
  element: ElementBase,
  ctx: BuildContext,
  where: string
): void {
  if (Array.isArray(element.bounds) && element.bounds.length === 4) {
    const [x, y, w, h] = element.bounds
    setShapeBounds(shape, { x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h) })
  }
  if (typeof element.rotation === 'number' && element.rotation !== 0) setShapeRotation(shape, element.rotation)
  if (Array.isArray(element.flip) && (element.flip[0] || element.flip[1])) {
    setShapeFlip(shape, { horizontal: element.flip[0] === true, vertical: element.flip[1] === true })
  }
  if (typeof element.opacity === 'number' && element.opacity < 1) {
    applyElementOpacity(shape, Math.max(0, element.opacity), ctx, where)
  }
  renameShape(shape, element.elementId)
}

/**
 * OOXML has no element-level opacity: alpha lives on each paint (picture,
 * solid fill, gradient stops, outline, run colour). Text runs are handled in
 * buildText; this writes the shape-level paints and reports what it skipped.
 */
function applyElementOpacity(shape: SlideShapeData, opacity: number, ctx: BuildContext, where: string): void {
  const skipped: string[] = []
  let picture = false
  try {
    picture = hasShapeImage(shape)
  } catch {
    picture = false
  }
  if (picture) {
    try {
      setShapeImageOpacity(shape, opacity)
    } catch {
      skipped.push('图片')
    }
  }
  try {
    const fill = getShapeFill(shape)
    if (fill.kind === 'solid') {
      setShapeFill(shape, { opacity: (getShapeFillOpacity(shape) ?? 1) * opacity })
    } else if (fill.kind === 'gradient') {
      const gradient = getShapeGradientFill(shape)
      if (gradient) {
        setShapeGradientFill(shape, {
          ...gradient,
          stops: gradient.stops.map(({ resolvedColor: _resolved, ...stop }) => ({
            ...stop,
            color: stop.color as Color,
            opacity: (stop.opacity ?? 1) * opacity
          }))
        })
      } else {
        skipped.push('渐变填充')
      }
    } else if (fill.kind === 'pattern' || (fill.kind === 'image' && !picture)) {
      skipped.push(fill.kind === 'pattern' ? '图案填充' : '图片填充')
    }
  } catch {
    skipped.push('填充')
  }
  try {
    const stroke = getShapeStroke(shape)
    if (stroke.kind === 'solid') setShapeStroke(shape, { opacity })
    else if (stroke.kind === 'gradient') skipped.push('渐变描边')
  } catch {
    skipped.push('描边')
  }
  if (skipped.length > 0) {
    ctx.warnings.push(`${where}：opacity 无法写入${skipped.join('、')}，这些部分保持不透明`)
  }
}

/** OOXML clrScheme slot names that may appear verbatim in theme.colors. */
const THEME_COLOR_SLOTS = [
  'dark1', 'light1', 'dark2', 'light2',
  'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6',
  'hyperlink', 'followedHyperlink'
] as const

/**
 * Brand the output package with the deck's theme instead of the library's
 * Office default (Calibri + Office palette):
 *  - title/body textStyles' fontFamily → major/minor font scheme;
 *  - theme.colors entries under canonical clrScheme slot names → clrScheme.
 * Both setters throw when the package has no theme part; failures degrade
 * to a warning, never abort the build.
 */
export function applyDeckTheme(
  pres: PresentationData,
  theme: Theme | undefined,
  warnings: string[],
  existing?: { majorLatin?: string; majorEastAsian?: string; minorLatin?: string; minorEastAsian?: string }
): void {
  const title = normalizeFontFamily(theme?.textStyles?.title?.fontFamily, normalizeFontFamily({
    latin: existing?.majorLatin, ea: existing?.majorEastAsian
  }))
  const body = normalizeFontFamily(theme?.textStyles?.body?.fontFamily, normalizeFontFamily({
    latin: existing?.minorLatin, ea: existing?.minorEastAsian
  }))
  const fontsInput: PresentationFontsInput = {
    majorLatin: title.font, majorEastAsian: title.fontEastAsian,
    minorLatin: body.font, minorEastAsian: body.fontEastAsian
  }
  try {
    setPresentationFonts(pres, fontsInput)
  } catch (err) {
    warnings.push(`主题字体方案写入失败：${(err as Error).message}`)
  }

  const colors = (theme?.colors ?? {}) as Record<string, unknown>
  const slots: Record<string, string> = {}
  for (const key of THEME_COLOR_SLOTS) {
    const value = colors[key]
    if (value === undefined) continue
    if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) slots[key] = value
    else warnings.push(`主题色 ${key} 不是 #RRGGBB，已被忽略：${JSON.stringify(value)}`)
  }
  if (Object.keys(slots).length > 0) {
    try {
      setPresentationTheme(pres, slots)
    } catch (err) {
      warnings.push(`主题色方案写入失败：${(err as Error).message}`)
    }
  }
}
