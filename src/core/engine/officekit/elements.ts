import {
  addSlideImage,
  addSlideLine,
  addSlideShape,
  getShapeId,
  setShapeCustomGeometry,
  setShapeImageCrop,
  setShapeImageOpacity,
  setShapeParagraphs,
  setShapePreset,
  setShapeStrokeArrow,
  setShapeAdjustValues,
  type Color,
  type LineEndType,
  type SlideData,
  type SlideShapeData
} from '@office-kit/pptx'
import { imageSize } from 'image-size'
import { PRESET_ADJUST_GUIDES } from '../preset-adjust-guides.js'
import type { ElementBase } from '../../pptd/schema.js'
import { PLACEHOLDER_DEFAULT_LABELS } from '../../pptd/schema.js'
import type { BuildContext } from '../types.js'
import { svgPathToCustomGeometry } from '../svg-path.js'
import { recordCustomImageGeometry } from '../image-geometry.js'
import { ThemeResolver, toEmu, applyFill, applyBorder, applyShadow, applyCommonGeometry } from './style.js'
import { applyTextBodyProps, ALIGN_MAP } from './text.js'

export class MediaLoadError extends Error {}

export async function preloadImageBytes(src: unknown, ctx: BuildContext, where: string): Promise<Uint8Array> {
  if (typeof src !== 'string' || !src.trim()) throw new MediaLoadError(`${where}：缺少素材路径`)
  try {
    return await ctx.loadMedia(src)
  } catch (err) {
    throw new MediaLoadError(`${where}：${err instanceof Error ? err.message : String(err)}`, { cause: err })
  }
}

export function buildShape(
  slide: SlideData,
  element: Record<string, unknown>,
  resolver: ThemeResolver,
  ctx: BuildContext
): SlideShapeData | null {
  const where = `元素 ${String(element.elementId)}`
  const shapeName = typeof element.shapeName === 'string' ? element.shapeName : 'rect'
  const [x, y, w, h] = (element.bounds as number[]) ?? [0, 0, 100, 100]
  const shape = addSlideShape(slide, { preset: shapeName === 'custom' ? 'rect' : shapeName, x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h) })

  if (shapeName === 'custom') {
    const viewBox = element.viewBox as [number, number] | undefined
    const pathData = element.path as string | undefined
    if (viewBox && pathData) {
      const geometry = svgPathToCustomGeometry(pathData, viewBox, ctx, where)
      if (geometry) {
        try {
          setShapeCustomGeometry(shape, geometry)
        } catch (err) {
          ctx.warnings.push(`${where}：自定义几何写入失败：${(err as Error).message}`)
        }
      }
    } else {
      ctx.warnings.push(`${where}：custom 形状缺 viewBox/path，已按 rect 处理`)
    }
  } else if (Array.isArray(element.adjustments) && element.adjustments.length > 0) {
    // PPTD adjustments 按 OOXML 参数序；guide 名（adj / adj1… / hf、vf…）取自预设定义表。
    const names = PRESET_ADJUST_GUIDES[shapeName]?.map(([name]) => name)
    if (!names) {
      ctx.warnings.push(`${where}：形状 ${shapeName} 没有可调参数，adjustments 已忽略`)
    } else {
      const values: Record<string, number> = {}
      element.adjustments.slice(0, names.length).forEach((v, i) => {
        if (typeof v === 'number' && Number.isFinite(v)) values[names[i]] = Math.round(v)
      })
      if (element.adjustments.length > names.length) {
        ctx.warnings.push(`${where}：形状 ${shapeName} 只有 ${names.length} 个调整值，多余的已忽略`)
      }
      try {
        setShapeAdjustValues(shape, values)
      } catch (err) {
        ctx.warnings.push(`${where}：调整值写入失败：${(err as Error).message}`)
      }
    }
  }

  applyFill(shape, element.fill as Record<string, unknown> | undefined, resolver, ctx, where)
  applyBorder(shape, element.border as Record<string, unknown> | undefined, resolver)
  applyShadow(shape, element.shadow as Record<string, unknown> | undefined, resolver)
  applyCommonGeometry(shape, element as ElementBase, ctx, where)
  return shape
}

export function buildPlaceholder(
  slide: SlideData,
  element: Record<string, unknown>,
  resolver: ThemeResolver,
  ctx: BuildContext,
  fonts: Set<string>
): SlideShapeData | null {
  const where = `占位元素 ${String(element.elementId)}`
  const shapeName = typeof element.shapeName === 'string' ? element.shapeName : 'rect'
  const [x, y, w, h] = (element.bounds as number[]) ?? [0, 0, 100, 100]
  const shape = addSlideShape(slide, { preset: shapeName, x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h) })

  const fill = (element.fill as Record<string, unknown> | undefined) ?? { type: 'solid', color: '#E5E7EB' }
  applyFill(shape, fill, resolver, ctx, where)
  const border = (element.border as Record<string, unknown> | undefined) ?? { style: 'dash', width: 1, color: '#9CA3AF' }
  applyBorder(shape, border, resolver)

  const originalType = typeof element.originalType === 'string' ? element.originalType : 'unknown'
  const label = typeof element.label === 'string' ? element.label : PLACEHOLDER_DEFAULT_LABELS[originalType] ?? PLACEHOLDER_DEFAULT_LABELS.unknown
  const labelStyle = (element.labelStyle ?? {}) as Record<string, unknown>
  const fontSize = typeof labelStyle.fontSize === 'number' ? labelStyle.fontSize : 14
  // 默认标签色 #4B5563：对默认底 #E5E7EB 对比度约 6.1:1，过 WCAG AA 4.5:1
  const color = resolver.color(labelStyle.color) ?? ('#4B5563' as Color)
  const alignPair: [string, string] = Array.isArray(labelStyle.align) ? (labelStyle.align as [string, string]) : ['center', 'middle']

  // Text-body properties come first on purpose: `addSlideShape` gives an
  // autoshape no `<p:txBody>`, and the library only creates one through
  // setShapeTextAnchor / setShapeTextWrap (its internal ensureTxBody) — calling
  // setShapeParagraphs first throws `shape "…" has no <p:txBody>` and the whole
  // placeholder (label included) is dropped from the export.
  applyTextBodyProps(
    shape,
    { align: alignPair, wrap: true, font: {} },
    ctx.warnings,
    where
  )
  setShapeParagraphs(shape, [
    {
      align: ALIGN_MAP[alignPair[0]] ?? 'center',
      runs: [{ text: label, format: { size: fontSize, color } }]
    }
  ])
  applyCommonGeometry(shape, element as ElementBase, ctx, where)
  return shape
}

export class InvalidImageInputError extends Error {}

export function buildImage(
  slide: SlideData,
  element: Record<string, unknown>,
  resolver: ThemeResolver,
  ctx: BuildContext,
  bytes: Uint8Array
): SlideShapeData | null {
  const where = `元素 ${String(element.elementId)}`
  const [x, y, w, h] = (element.bounds as number[]) ?? [0, 0, 100, 100]
  const fit = typeof element.fit === 'string' ? element.fit : 'cover'
  let fittedBounds: [number, number, number, number] = [x, y, w, h]
  const crop = element.crop as { left?: number; top?: number; right?: number; bottom?: number } | undefined
  let combinedCrop = crop ? {
    left: crop.left ?? 0, top: crop.top ?? 0, right: crop.right ?? 0, bottom: crop.bottom ?? 0
  } : undefined
  if (fit === 'cover' || fit === 'contain') {
    const dimensions = imageSize(bytes)
    if (!dimensions.width || !dimensions.height || w <= 0 || h <= 0) {
      throw new InvalidImageInputError(`${where}：cover 需要有效的图片尺寸与目标框`)
    }
    const manual = combinedCrop ?? { left: 0, top: 0, right: 0, bottom: 0 }
    const availableWidth = 1 - manual.left - manual.right
    const availableHeight = 1 - manual.top - manual.bottom
    if (availableWidth <= 0 || availableHeight <= 0) throw new InvalidImageInputError(`${where}：crop 已裁掉整张图片`)
    const availableRatio = (dimensions.width * availableWidth) / (dimensions.height * availableHeight)
    const targetRatio = w / h
    if (fit === 'contain') {
      const width = Math.min(w, h * availableRatio)
      const height = Math.min(h, w / availableRatio)
      fittedBounds = [x + (w - width) / 2, y + (h - height) / 2, width, height]
    } else if (availableRatio > targetRatio) {
      combinedCrop = { ...manual }
      const extra = (1 - targetRatio / availableRatio) * availableWidth / 2
      combinedCrop.left += extra
      combinedCrop.right += extra
    } else if (availableRatio < targetRatio) {
      combinedCrop = { ...manual }
      const extra = (1 - availableRatio / targetRatio) * availableHeight / 2
      combinedCrop.top += extra
      combinedCrop.bottom += extra
    }
  }
  const [fx, fy, fw, fh] = fittedBounds
  const shape = addSlideImage(slide, bytes, { x: toEmu(fx), y: toEmu(fy), w: toEmu(fw), h: toEmu(fh), fit: 'fill' })
  if (combinedCrop) setShapeImageCrop(shape, combinedCrop)
  const cropShape = element.cropShape as Record<string, unknown> | undefined
  if (cropShape !== undefined) {
    if (!cropShape || typeof cropShape !== 'object' || typeof cropShape.shapeName !== 'string') {
      throw new InvalidImageInputError(`${where}：cropShape 必须包含字符串 shapeName`)
    }
    if (cropShape.shapeName === 'custom') {
      const viewBox = cropShape.viewBox
      if (!Array.isArray(viewBox) || viewBox.length !== 2 || typeof cropShape.path !== 'string') {
        throw new InvalidImageInputError(`${where}：cropShape.custom 需要 viewBox:[w,h] 与 path`)
      }
      let geometry
      try {
        geometry = svgPathToCustomGeometry(cropShape.path, viewBox as [number, number], ctx, where, true)
      } catch (error) {
        throw new InvalidImageInputError((error as Error).message)
      }
      if (!geometry) throw new InvalidImageInputError(`${where}：cropShape.custom 没有有效轮廓`)
      recordCustomImageGeometry(slide, getShapeId(shape), geometry)
    } else if (cropShape.shapeName !== 'rect') {
      try {
        setShapePreset(shape, cropShape.shapeName as never)
      } catch (error) {
        throw new InvalidImageInputError(`${where}：cropShape ${cropShape.shapeName} 不是合法预设形状：${(error as Error).message}`)
      }
    }
  }
  if (typeof element.opacity === 'number' && element.opacity < 1) {
    try {
      setShapeImageOpacity(shape, Math.max(0, Math.min(1, element.opacity)))
    } catch {
      ctx.warnings.push(`${where}：图片透明度设置失败`)
    }
  }
  applyBorder(shape, element.border as Record<string, unknown> | undefined, resolver)
  applyShadow(shape, element.shadow as Record<string, unknown> | undefined, resolver)
  applyCommonGeometry(shape, { ...element, bounds: fittedBounds } as ElementBase, ctx, where)
  return shape
}

export function buildLine(
  slide: SlideData,
  element: Record<string, unknown>,
  resolver: ThemeResolver,
  ctx: BuildContext
): SlideShapeData | null {
  const where = `元素 ${String(element.elementId)}`
  const pointsRaw = typeof element.points === 'string' ? element.points : ''
  const pts = pointsRaw
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split(',').map(Number))
    .filter((p) => p.length === 2 && p.every(Number.isFinite))
  if (pts.length < 2) {
    ctx.warnings.push(`${where}：line 至少需要 2 个点，已跳过`)
    return null
  }
  const viewBox = (element.viewBox as [number, number] | undefined) ?? [100, 100]
  const [x, y, w, h] = (element.bounds as number[]) ?? [0, 0, viewBox[0], viewBox[1]]
  const sx = w / (viewBox[0] || 1)
  const sy = h / (viewBox[1] || 1)
  const first = pts[0]
  const last = pts[pts.length - 1]
  const shape = addSlideLine(slide, {
    from: { x: toEmu(x + first[0] * sx), y: toEmu(y + first[1] * sy) },
    to: { x: toEmu(x + last[0] * sx), y: toEmu(y + last[1] * sy) }
  })
  if (pts.length > 2) {
    ctx.warnings.push(`${where}：多段/曲线 line 暂以首尾直线近似（${pts.length} 点 → 2 点）`)
  }
  const border = element.border as Record<string, unknown> | undefined
  if (border) applyBorder(shape, border, resolver)
  const arrows = Array.isArray(element.arrow) ? (element.arrow as Array<string | null>) : null
  if (arrows) {
    // PPTD ArrowType = arrow|stealth|diamond|oval; engine LineEndType is a
    // superset (adds 'triangle' | 'none'). PPTD 'arrow' = OOXML 'triangle'.
    const map: Record<string, LineEndType> = { arrow: 'triangle', stealth: 'stealth', diamond: 'diamond', oval: 'oval' }
    const [head, tail] = [arrows[0] ?? null, arrows[1] ?? null]
    if (head && map[head]) setShapeStrokeArrow(shape, 'head', { type: map[head] })
    if (tail && map[tail]) setShapeStrokeArrow(shape, 'tail', { type: map[tail] })
  }
  applyShadow(shape, element.shadow as Record<string, unknown> | undefined, resolver)
  applyCommonGeometry(shape, element as ElementBase, ctx, where)
  return shape
}

/** Image fills carry a src, not bytes; resolve them into __bytes before applyFill runs. */
export async function preloadFillBytes(element: Record<string, unknown>, ctx: BuildContext): Promise<void> {
  const fill = element.fill as Record<string, unknown> | undefined
  if (fill?.type === 'image') {
    fill.__bytes = await preloadImageBytes(fill.src, ctx, `元素 ${String(element.elementId)} 的填充`)
  }
}
