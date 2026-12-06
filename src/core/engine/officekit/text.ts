import {
  addSlideTextBox,
  setParagraphBullet,
  setParagraphIndent,
  setParagraphLineSpacing,
  setShapeParagraphs,
  setShapeTextAnchor,
  setShapeTextDirection,
  setShapeTextMargins,
  setShapeTextWrap,
  setTableCellText,
  setShapeText,
  type Color,
  type GradientFillOptions,
  type ParagraphSpec,
  type SlideData,
  type SlideShapeData,
  type TableCellData,
  type ShadowOptions,
  type TextFormat,
  type TextOutline
} from '@office-kit/pptx'
import type { ElementBase, Theme } from '../../pptd/schema.js'
import { hasUsableFontFamily } from '../../pptd/typography.js'
import { parseRichText, type RichParagraph, type RichRun } from '../richtext.js'
import type { BuildContext } from '../types.js'
import { ThemeResolver, gradientOptionsOf, shadowOptionsOf, toEmu, PX_TO_EMU, applyCommonGeometry } from './style.js'

interface ResolvedContent {
  fontSize?: number
  color?: Color
  font: { font?: string; fontEastAsian?: string }
  bold?: boolean
  italic?: boolean
  backgroundColor?: string
  lineHeight?: number
  lineHeightPx?: number
  letterSpacing?: number
  marginTop?: number
  align: [string, string]
  wrap: boolean
  textDirection?: string
  padding?: [number, number, number, number]
  gradient?: GradientFillOptions
  shadow?: ShadowOptions
  outline?: TextOutline
}

export const ALIGN_MAP: Record<string, 'left' | 'center' | 'right' | 'justify' | 'distribute'> = {
  left: 'left',
  center: 'center',
  right: 'right',
  justify: 'justify',
  distributed: 'distribute'
}

export function resolveContent(
  content: Record<string, unknown>,
  theme: Theme | undefined,
  resolver: ThemeResolver,
  fonts: Set<string>,
  warnings: string[],
  where: string
): ResolvedContent {
  const styleKey = typeof content.style === 'string' && content.style.startsWith('$') ? content.style.slice(1) : null
  const styleRef = (styleKey ? (theme?.textStyles?.[styleKey] as Record<string, unknown> | undefined) : undefined) ?? {}

  const pick = <T>(key: string): T | undefined =>
    (content[key] !== undefined ? content[key] : styleRef[key]) as T | undefined

  const fontFamily = pick<unknown>('fontFamily')
  if (fontFamily !== undefined) ThemeResolver.collectFont(fonts, fontFamily)
  const colorRaw = pick<unknown>('color')
  const out: ResolvedContent = {
    fontSize: pick<number>('fontSize'),
    color: resolver.color(colorRaw),
    font: resolver.fontFamily(fontFamily, styleKey ?? undefined),
    bold: pick<boolean>('bold'),
    italic: pick<boolean>('italic'),
    lineHeight: pick<number>('lineHeight'),
    lineHeightPx: pick<number>('lineHeightPx'),
    letterSpacing: pick<number>('letterSpacing'),
    marginTop: pick<number>('marginTop'),
    align: (pick<[string, string]>('align') ?? ['left', 'top']),
    wrap: pick<boolean>('wrap') ?? true,
    textDirection: pick<string>('textDirection')
  }
  const padding = pick<unknown>('padding')
  if (Array.isArray(padding) && padding.length === 4 && padding.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) {
    out.padding = padding as [number, number, number, number]
  }
  const bgRaw = pick<unknown>('backgroundColor')
  if (bgRaw !== undefined) {
    const resolved = resolver.color(bgRaw)
    if (resolved !== undefined) out.backgroundColor = String(resolved)
  }
  const gradient = content.gradient ?? styleRef.gradient
  if (gradient !== undefined) {
    const options = gradient && typeof gradient === 'object' ? gradientOptionsOf(gradient as Record<string, unknown>, resolver) : null
    if (options) out.gradient = options
    else warnings.push(`${where}：文字渐变（gradient）至少需要 2 个色标，按纯色处理`)
  }
  const shadow = content.shadow ?? styleRef.shadow
  if (shadow && typeof shadow === 'object') out.shadow = shadowOptionsOf(shadow as Record<string, unknown>, resolver)
  const outline = content.outline ?? styleRef.outline
  if (outline && typeof outline === 'object') {
    const o = outline as Record<string, unknown>
    const color = resolver.color(o.color)
    if (typeof o.width === 'number' && o.width > 0 && color !== undefined) {
      out.outline = { color: String(color) as Color, widthEmu: toEmu(o.width) as unknown as number }
    } else {
      warnings.push(`${where}：文字描边（outline）需要正数 width 与 color，已忽略`)
    }
  }
  if (content.textDirection === 'vertical') {
    // handled by caller via setShapeTextDirection
  }
  return out
}

export function richRunsToSpecs(
  paragraphs: RichParagraph[],
  base: ResolvedContent,
  resolver: ThemeResolver,
  fonts: Set<string>
): ParagraphSpec[] {
  const specs: ParagraphSpec[] = []
  for (const para of paragraphs) {
    // Paragraph-level align (from markup) wins; otherwise the element's
    // horizontal content.align applies to every paragraph.
    const alignToken = ALIGN_MAP[para.props.align ?? base.align[0]]
    const runs = para.runs.flatMap((run) => runToSpecs(run, base, resolver, fonts))
    const spec: ParagraphSpec = {
      ...(alignToken !== undefined ? { align: alignToken } : {}),
      runs,
      // endFormat keeps empty paragraphs' height stable.
      ...(runs.length === 0 && base.fontSize !== undefined
        ? { endFormat: { size: base.fontSize, ...base.font, ...(base.color !== undefined ? { color: base.color } : {}) } }
        : {})
    }
    specs.push(spec)
  }
  return specs
}

/**
 * UTF-16 offsets of every in-run '\n' (from `<br>`) in the text the library
 * reports for these paragraphs (paragraphs are joined by one '\n' as well).
 */
function lineBreakOffsets(specs: ReadonlyArray<ParagraphSpec>): number[] {
  const out: number[] = []
  let offset = 0
  specs.forEach((spec, index) => {
    if (index > 0) offset += 1
    for (const run of spec.runs) {
      if (!('text' in run)) continue
      for (let i = 0; i < run.text.length; i++) if (run.text[i] === '\n') out.push(offset + i)
      offset += run.text.length
    }
  })
  return out
}

/**
 * ParagraphSpec runs carry `<br>` as a literal '\n'; DrawingML needs `<a:br>`.
 * Each newline is replaced in place with a paragraph-internal break, which
 * keeps run formats and paragraph properties (alignment, spacing) intact.
 */
export function writeLineBreaks(
  target: { shape: SlideShapeData } | { cell: TableCellData },
  specs: ReadonlyArray<ParagraphSpec>
): void {
  for (const start of lineBreakOffsets(specs).reverse()) {
    const range = { start, end: start + 1 }
    if ('cell' in target) setTableCellText(target.cell, '\n', { range, newlines: 'break' })
    else setShapeText(target.shape, '\n', { range, newlines: 'break' })
  }
}

function runToSpecs(run: RichRun, base: ResolvedContent, resolver: ThemeResolver, fonts: Set<string>): ParagraphSpec['runs'] {
  // A run containing '\n' (<br/>) splits into several runs; the library keeps
  // a CR LF inside a run as a line break, which is exactly the upstream semantics.
  const format: TextFormat = {}
  const size = run.style.fontSize ?? base.fontSize
  if (size !== undefined) format.size = size
  const colorRaw = run.style.color !== undefined ? run.style.color : base.color
  const color = typeof colorRaw === 'string' ? resolver.color(colorRaw) : colorRaw
  if (color !== undefined) format.color = color
  if (hasUsableFontFamily(run.style.fontFamily)) {
    ThemeResolver.collectFont(fonts, run.style.fontFamily)
    Object.assign(format, resolver.fontFamily(run.style.fontFamily))
  } else {
    Object.assign(format, base.font)
  }
  if (run.bold === true || base.bold === true) format.bold = true
  if (run.italic === true || base.italic === true) format.italic = true
  if (run.underline) format.underline = true
  if (run.strike) format.strike = true
  if (run.superscript) format.baseline = 0.3
  if (run.subscript) format.baseline = -0.25
  if (run.style.backgroundColor !== undefined) {
    const bg = resolver.color(run.style.backgroundColor)
    if (bg !== undefined) format.highlight = bg
  } else if (base.backgroundColor !== undefined) {
    format.highlight = base.backgroundColor as Color
  }
  if (base.letterSpacing !== undefined) format.spc = Math.round(base.letterSpacing * 100)
  return [{ text: run.text, format }]
}

/** Apply paragraph-level spacing (lineHeight / marginTop) that ParagraphSpec cannot carry. */
function applyParagraphMetrics(
  shape: SlideShapeData,
  paragraphs: RichParagraph[],
  base: ResolvedContent
): void {
  paragraphs.forEach((para, index) => {
    const lh = para.props.lineHeight ?? base.lineHeight
    const lhPx = para.props.lineHeightPx ?? base.lineHeightPx
    if (lhPx !== undefined) {
      setParagraphLineSpacing(shape, index, { kind: 'pts', value: lhPx })
    } else if (lh !== undefined) {
      setParagraphLineSpacing(shape, index, { kind: 'pct', value: lh })
    }
  })
}

/**
 * Consume parsed list markup: per-paragraph bullet + hanging indent.
 * The 27px(=pt) hanging indent mirrors the reference desktop app's level-0
 * list default and is what the reverse map reads back from real decks.
 */
export function applyParagraphBullets(shape: SlideShapeData | TableCellData, paragraphs: RichParagraph[]): void {
  paragraphs.forEach((para, index) => {
    const bullet = para.props.bullet
    if (bullet === undefined || bullet === null) return
    try {
      setParagraphBullet(shape, index, bullet === 'number' ? 'number' : 'bullet')
      const left = para.props.marginLeft !== undefined ? para.props.marginLeft : 27
      setParagraphIndent(shape, index, { leftEmu: toEmu(left), firstLineEmu: toEmu(-left) })
    } catch {
      // Bullet/indent failure must not drop the paragraph text already written.
    }
  })
}

/** Vertical anchor + wrap + direction shared by text boxes and shapes. */
export function applyTextBodyProps(
  shape: SlideShapeData,
  base: ResolvedContent,
  warnings: string[],
  where: string
): void {
  const vertical = base.align[1]
  // TextAnchor is the plain-English union 'top' | 'center' | 'bottom'.
  if (vertical === 'middle') setShapeTextAnchor(shape, 'center')
  else if (vertical === 'bottom') setShapeTextAnchor(shape, 'bottom')
  else setShapeTextAnchor(shape, 'top')
  if (!base.wrap) setShapeTextWrap(shape, 'none')
  if (base.padding) {
    const [top, right, bottom, left] = base.padding.map((v) => Math.round(v * PX_TO_EMU))
    setShapeTextMargins(shape, { top, right, bottom, left })
  }
  if (base.textDirection === 'vertical') {
    try {
      setShapeTextDirection(shape, 'eaVert')
    } catch {
      warnings.push(`${where}：竖排文字设置失败，已按横排处理`)
    }
  }
}

/** Adds an alpha transform to every run that carries an explicit colour. */
/** Element-level text gradient: every run paints with the same gradient (spec §5 TextContent.gradient). */
function applyRunGradient(specs: ParagraphSpec[], gradient: GradientFillOptions): void {
  for (const spec of specs) {
    for (const run of spec.runs) {
      const { color: _color, colorTransforms: _transforms, ...rest } = (run.format ?? {}) as TextFormat
      ;(run as { format?: TextFormat }).format = { ...rest, textFill: { kind: 'gradient', ...gradient } }
    }
  }
}

/** Element-level text outline and outer shadow apply to every run (spec §5 TextContent.outline / shadow). */
function applyRunEffects(specs: ParagraphSpec[], outline: TextOutline | undefined, shadow: ShadowOptions | undefined): void {
  for (const spec of specs) {
    for (const run of spec.runs) {
      const format = (run.format ?? {}) as TextFormat
      ;(run as { format?: TextFormat }).format = { ...format, ...(outline ? { outline } : {}), ...(shadow ? { shadow } : {}) }
    }
  }
}

function applyRunOpacity(specs: ParagraphSpec[], opacity: number): number {
  let uncoloured = 0
  for (const spec of specs) {
    for (const run of spec.runs) {
      const format = run.format as TextFormat | undefined
      if (!format || format.color === undefined || format.color === null) {
        uncoloured += 1
        continue
      }
      const transforms = (format.colorTransforms ?? []).filter((t) => t.kind !== 'alpha')
      ;(run as { format?: TextFormat }).format = { ...format, colorTransforms: [...transforms, { kind: 'alpha', value: opacity }] }
    }
  }
  return uncoloured
}

export function buildText(
  slide: SlideData,
  element: Record<string, unknown>,
  resolver: ThemeResolver,
  theme: Theme | undefined,
  ctx: BuildContext,
  fonts: Set<string>
): SlideShapeData | null {
  const where = `元素 ${String(element.elementId)}`
  const content = (element.content ?? {}) as Record<string, unknown>
  const base = resolveContent(content, theme, resolver, fonts, ctx.warnings, where)
  const [x, y, w, h] = (element.bounds as number[]) ?? [0, 0, 100, 20]
  const text = typeof content.text === 'string' ? content.text : ''
  if (/\\\(([\s\S]*?)\\\)/.test(text)) {
    ctx.warnings.push(`${where}：LaTeX 公式在 TS 导出链路暂不支持，已按纯文本保留`)
  }
  const parsed = parseRichText(text)
  ctx.warnings.push(...parsed.warnings.map((m) => `${where}：${m}`))

  const shape = addSlideTextBox(slide, { x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h), text: '' })
  const specs = richRunsToSpecs(parsed.paragraphs, base, resolver, fonts)
  if (base.gradient) applyRunGradient(specs, base.gradient)
  if (base.outline || base.shadow) applyRunEffects(specs, base.outline, base.shadow)
  if (typeof element.opacity === 'number' && element.opacity < 1) {
    const uncoloured = applyRunOpacity(specs, Math.max(0, element.opacity))
    if (uncoloured > 0) {
      ctx.warnings.push(`${where}：${uncoloured} 段文字未指定颜色，opacity 无法写入，按不透明导出`)
    }
  }
  setShapeParagraphs(shape, specs)
  writeLineBreaks({ shape }, specs)
  applyParagraphMetrics(shape, parsed.paragraphs, base)
  applyParagraphBullets(shape, parsed.paragraphs)
  // marginTop → per-paragraph space-before is not exposed by the library's
  // public API; approximate with paragraph line spacing already applied and
  // record the degradation once.
  if (base.marginTop !== undefined && base.marginTop > 0) {
    ctx.warnings.push(`${where}：marginTop（段前距）暂不支持，已忽略`)
  }
  applyTextBodyProps(shape, base, ctx.warnings, where)
  applyCommonGeometry(shape, element as ElementBase, ctx, where)
  return shape
}
