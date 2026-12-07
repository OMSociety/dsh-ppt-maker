/**
 * Rule-based quality review: runs against a built native deck,
 * so the object under review is always the final pptx — never an intermediate
 * approximation.
 *
 * Checks (rule layer, blocking by severity):
 *  - text overflow:      @office-kit/pptx-preview auditTextLayout
 *  - out of canvas:      @office-kit/pptx findShapesOutsideCanvas
 *  - shape overlap:      @office-kit/pptx findOverlappingShapePairs
 *  - contrast:           resolveDeckBodyTextColor + getShapeFillColorResolved,
 *                        WCAG relative-luminance ratio against a threshold
 *  - structural sanity:  @office-kit/pptx validatePresentation
 *
 * The check layer is pure: it takes a native deck handle and returns issues.
 * Tool code (ppt_check / ppt_export) owns IO and the blocker gate.
 */
import {
  findOverlappingShapePairs,
  findShapesOutsideCanvas,
  getShapeId,
  getShapeName,
  getShapeParagraphCount,
  getShapeRunCount,
  getShapeRunFormatEffective,
  getShapeRunFormat,
  getShapeRunText,
  getShapeText,
  getSlideShapes,
  getSlides,
  resolveDeckBodyTextColor,
  validatePresentation
} from '@office-kit/pptx'
import type { PresentationData, SlideData, SlideShapeData } from '@office-kit/pptx'
import { auditTextLayout, type TextAuditIssue, type TextMeasurer } from '@office-kit/pptx-preview'
import { shapeContexts, textBackground, type Background } from './background.js'

export interface ReviewIssue {
  page: number
  severity: 'blocker' | 'warning'
  category: 'text-overflow' | 'out-of-canvas' | 'overlap' | 'contrast' | 'structure' | 'font' | 'image' | 'ai-visual'
  elementId?: string
  description: string
  suggestion?: string
}

export interface ReviewResult {
  pass: boolean
  issues: ReviewIssue[]
}

/** WCAG relative luminance of #RRGGBB. */
export function relativeLuminance(hex: string): number | null {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  const channel = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * channel((n >> 16) & 0xff) + 0.7152 * channel((n >> 8) & 0xff) + 0.0722 * channel(n & 0xff)
}

/** WCAG contrast ratio in [1, 21]; null when either color is unparseable. */
export function contrastRatio(foreground: string, background: string): number | null {
  const l1 = relativeLuminance(foreground)
  const l2 = relativeLuminance(background)
  if (l1 === null || l2 === null) return null
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1]
  return (hi + 0.05) / (lo + 0.05)
}

/** Body text on a shape must clear this ratio (WCAG AA large text). */
export const CONTRAST_THRESHOLD = 3

function textAuditCategory(issue: ReportedTextAudit): 'text-overflow' {
  return 'text-overflow'
}

/** 溢出与自行换行是质检关心的两类；可选的排版提示类（折词、孤字行、小字号）默认不开启，这里也不上报。 */
type ReportedTextAudit = Extract<TextAuditIssue, { kind: 'overflow-x' | 'overflow-y' | 'soft-wrap' }>

function isReportedTextAudit(issue: TextAuditIssue): issue is ReportedTextAudit {
  return issue.kind === 'overflow-x' || issue.kind === 'overflow-y' || issue.kind === 'soft-wrap'
}

function describeTextAudit(issue: ReportedTextAudit): string {
  if (issue.kind === 'soft-wrap') {
    return `段落 ${issue.paragraphIndex + 1} 自行换行 ${issue.extraLines} 行（超出显式换行意图）`
  }
  const axis = issue.kind === 'overflow-x' ? '水平' : '垂直'
  return `文字${axis}溢出 ${issue.overflowPx.toFixed(1)}px`
}

export interface ReviewOptions {
  /** Only review these 1-based page numbers; default all. */
  pages?: number[]
  /** Contrast threshold; default CONTRAST_THRESHOLD. */
  contrastThreshold?: number
  /** Report soft-wrap findings (opt-in; body text wraps are normally fine). */
  reportSoftWraps?: boolean
  /**
   * 真实字形量测器（buildFontkitMeasurer 产物）。给了它，文字溢出判定用
   * 真实字体字形宽度；缺省退回启发式量测（reviewDeck 纯函数定位不变）。
   */
  measureText?: TextMeasurer
}

export function reviewDeck(pres: PresentationData, options: ReviewOptions = {}): ReviewResult {
  const issues: ReviewIssue[] = []
  const slides = getSlides(pres)
  const pageFilter = options.pages ? new Set(options.pages) : null
  const threshold = options.contrastThreshold ?? CONTRAST_THRESHOLD

  // Structural sanity (whole-deck, not per-page).
  for (const v of validatePresentation(pres)) {
    issues.push({
      page: 0,
      severity: v.severity === 'error' ? 'blocker' : 'warning',
      category: 'structure',
      description: v.message,
      ...(v.partName !== undefined ? { elementId: String(v.partName) } : {})
    })
  }

  // Text overflow via pptx-preview. Overflow is a blocker only when it is
  // gross; everything else is a warning so that an approximate measurement can
  // never hard-block an otherwise valid export. A caller-supplied fontkit
  // measurer (options.measureText) replaces the default heuristic one.
  const audits = auditTextLayout(pres, {
    reportSoftWraps: options.reportSoftWraps === true,
    ...(options.measureText ? { measureText: options.measureText } : {})
  })
  for (const issue of audits) {
    if (!isReportedTextAudit(issue)) continue
    const page = issue.slideIndex + 1
    if (pageFilter && !pageFilter.has(page)) continue
    const gross = issue.kind === 'soft-wrap' ? issue.extraLines >= 2 : issue.overflowPx >= 4
    issues.push({
      page,
      severity: gross ? 'blocker' : 'warning',
      category: textAuditCategory(issue),
      ...(issue.shapeName !== null ? { elementId: issue.shapeName } : {}),
      description: describeTextAudit(issue),
      suggestion: '缩短文字、加大文本框，或调小字号'
    })
  }

  slides.forEach((slide: SlideData, index: number) => {
    const page = index + 1
    if (pageFilter && !pageFilter.has(page)) return

    for (const shape of findShapesOutsideCanvas(slide, pres)) {
      issues.push({
        page,
        severity: 'blocker',
        category: 'out-of-canvas',
        elementId: getShapeName(shape),
        description: '形状超出画布边界',
        suggestion: '把元素移回画布内或调整 bounds'
      })
    }

    const contexts = shapeContexts(pres, slide)
    for (const [a, b] of findOverlappingShapePairs(slide)) {
      if (contexts.get(getShapeId(a))?.ancestors.has(getShapeId(b)) || contexts.get(getShapeId(b))?.ancestors.has(getShapeId(a))) continue
      issues.push({
        page,
        severity: 'warning',
        category: 'overlap',
        elementId: `${getShapeName(a)} / ${getShapeName(b)}`,
        description: '两个形状的包围盒重叠',
        suggestion: '确认是否为有意层叠；否则错开位置'
      })
    }

    const bodyColor = bodyTextColorOf(slide)
    for (const shape of shapesWithText(slide)) {
      const background = textBackground(pres, slide, shape, contexts)
      if ('unknown' in background) {
        issues.push({ page, severity: 'warning', category: 'contrast', elementId: getShapeName(shape),
          description: `文字对比度无法定量：${background.unknown}`,
          suggestion: '对最终渲染图做视觉复核：可用 ppt_check(ai: true)、read_image 或人工查看，核对文字背景与可读性' })
        continue
      }
      for (const run of runColorsOf(pres, shape, bodyColor)) {
        if (run.complex) {
          issues.push({ page, severity: 'warning', category: 'contrast', elementId: getShapeName(shape),
            description: `文字对比度无法定量：文字含透明、复杂填充或高亮：${run.text.slice(0, 24)}`,
            suggestion: '对最终渲染图做视觉复核：可用 ppt_check(ai: true)、read_image 或人工查看，核对文字背景与可读性' })
          continue
        }
        if (!run.color) continue
        const ratio = conservativeContrast(run.color, background)
        if (ratio !== null && ratio < threshold) {
          issues.push({
            page,
            severity: 'warning',
            category: 'contrast',
            elementId: getShapeName(shape),
            description: `文字与背景对比度${background.gradient ? '保守下界' : ''} ${ratio.toFixed(2)}（阈值 ${threshold}）：${run.text.slice(0, 24)}`,
            suggestion: '加深文字颜色或减淡填充色'
          })
        }
      }
    }
  })

  return {
    pass: !issues.some((i) => i.severity === 'blocker'),
    issues
  }
}

/** Channel bounds include every interpolated gradient color, not just the stops. */
function conservativeContrast(foreground: string, background: Extract<Background, { colors: string[] }>): number | null {
  const luminance = relativeLuminance(foreground)
  if (luminance === null) return null
  if (!background.gradient) return contrastRatio(foreground, background.colors[0])
  const channels = background.colors.map(color => [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16)))
  const bound = (select: (...values: number[]) => number) => '#' + [0, 1, 2]
    .map(index => select(...channels.map(c => c[index])).toString(16).padStart(2, '0')).join('')
  const low = relativeLuminance(bound(Math.min))!
  const high = relativeLuminance(bound(Math.max))!
  if (luminance >= low && luminance <= high) return 1
  return luminance < low ? (low + 0.05) / (luminance + 0.05) : (luminance + 0.05) / (high + 0.05)
}

function bodyTextColorOf(slide: SlideData): string | null {
  // resolveDeckBodyTextColor reads the master's body style; null means the
  // deck has no theme (shouldn't happen for generated decks).
  try {
    return resolveDeckBodyTextColor(slide)
  } catch {
    return null
  }
}

function shapesWithText(slide: SlideData): SlideShapeData[] {
  try {
    return getSlideShapes(slide).filter((s) => hasText(s))
  } catch {
    return []
  }
}

function hasText(shape: SlideShapeData): boolean {
  try {
    return getShapeText(shape).trim() !== ''
  } catch {
    return false
  }
}

interface RunColorSample {
  text: string
  color: string | null
  complex: boolean
}

/**
 * Enumerate (paragraph, run) pairs of a shape and resolve each run's effective
 * text color. The deck body color is the fallback when a run carries no
 * explicit color; runs with neither are skipped by the caller.
 */
function runColorsOf(pres: PresentationData, shape: SlideShapeData, bodyColor: string | null): RunColorSample[] {
  const out: RunColorSample[] = []
  let paragraphs = 0
  try {
    paragraphs = getShapeParagraphCount(shape)
  } catch {
    return out
  }
  for (let p = 0; p < paragraphs; p += 1) {
    let runs = 0
    try {
      runs = getShapeRunCount(shape, p)
    } catch {
      continue
    }
    for (let r = 0; r < runs; r += 1) {
      let text = ''
      let color: string | null = null
      let complex = false
      try {
        text = getShapeRunText(shape, p, r)
        const fmt = getShapeRunFormatEffective(pres, shape, p, r)
        color = typeof fmt?.color === 'string' && fmt.color.trim() !== '' ? fmt.color : null
        const raw = getShapeRunFormat(shape, p, r)
        complex = !!fmt?.textFill || !!fmt?.highlight || [fmt, raw].some(format => format?.colorTransforms?.some(t => t.kind.startsWith('alpha')))
      } catch {
        continue
      }
      if (text.trim() === '') continue
      out.push({ text: text.trim(), color: color ?? bodyColor, complex })
    }
  }
  return out
}
