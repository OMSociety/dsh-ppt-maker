import {
  getGroupChildren, getGroupTransform, getShapeBoundsResolved, getShapeFill, getShapeFillColorResolved,
  getShapeFillOpacity, getShapeGradientFillEffective, getShapeId, getShapeKind, getShapePreset,
  getShapeRotation, getShapeFlip, getSlideShapes, getSlideBackground, getSlideBackgroundGradientFill,
  getSlideLayout, getSlideLayoutBackground, getSlideLayoutBackgroundGradientFill,
  getSlideMasterBackground, getSlideMasterBackgroundGradientFill
} from '@office-kit/pptx'
import type { PresentationData, SlideData, SlideShapeData, ReadGradientFill, SlideBackground } from '@office-kit/pptx'

interface Rect { x: number; y: number; w: number; h: number }
interface Transform { x: number; y: number; sx: number; sy: number }
export interface ShapeContext { ancestors: Set<number>; bounds: Rect | null }
export type Background = { colors: string[]; gradient: boolean } | { unknown: string }
type Paint = Background | null

/** Public group readers return fresh handles; slide-local shape IDs identify ancestry. */
export function shapeContexts(pres: PresentationData, slide: SlideData): Map<number, ShapeContext> {
  const shapes = getSlideShapes(slide)
  const children = new Set(shapes.flatMap(s => getGroupChildren(s).map(getShapeId)))
  const result = new Map<number, ShapeContext>()
  function visit(shape: SlideShapeData, ancestors: Set<number>, transform: Transform | null) {
    const id = getShapeId(shape)
    const flip = getShapeFlip(shape)
    const safe = transform && getShapeRotation(shape) === 0 && !flip?.horizontal && !flip?.vertical
    const b = getShapeBoundsResolved(pres, shape)
    result.set(id, { ancestors, bounds: safe && b ? {
      x: transform.x + b.x * transform.sx, y: transform.y + b.y * transform.sy,
      w: b.w * transform.sx, h: b.h * transform.sy
    } : null })
    const group = getGroupTransform(shape)
    const next = safe && group && group.inner.w > 0 && group.inner.h > 0 ? {
      x: transform.x + (group.outer.x - group.inner.x * group.outer.w / group.inner.w) * transform.sx,
      y: transform.y + (group.outer.y - group.inner.y * group.outer.h / group.inner.h) * transform.sy,
      sx: transform.sx * group.outer.w / group.inner.w,
      sy: transform.sy * group.outer.h / group.inner.h
    } : null
    for (const child of getGroupChildren(shape)) visit(child, new Set([...ancestors, id]), next)
  }
  for (const shape of shapes) if (!children.has(getShapeId(shape))) visit(shape, new Set(), { x: 0, y: 0, sx: 1, sy: 1 })
  return result
}

const unknown = (reason: string): Background => ({ unknown: reason })
function solid(color: string | null, opacity = 1): Background {
  if (opacity !== 1) return unknown('半透明填充需要合成背景')
  return color && /^#[\da-f]{6}$/i.test(color) ? { colors: [color], gradient: false } : unknown('填充颜色无法解析')
}
function gradient(fill: ReadGradientFill | null): Background {
  if (!fill || fill.stops.length < 2) return unknown('渐变色标无法解析')
  const colors: string[] = []
  for (const stop of fill.stops) {
    if ((stop.opacity ?? 1) !== 1) return unknown('半透明渐变需要合成背景')
    const color = stop.resolvedColor ?? (stop.colorTransforms?.length || stop.brightness ? null : stop.color)
    if (!color || !/^#[\da-f]{6}$/i.test(color)) return unknown('渐变色标无法解析')
    colors.push(color)
  }
  return { colors, gradient: true }
}

function pageBackground(pres: PresentationData, slide: SlideData): Background {
  const read = (bg: SlideBackground, stops: () => ReadGradientFill | null): Paint => {
    if (bg.kind === 'inherit') return null
    if (bg.kind === 'solid') return solid(bg.color, bg.opacity)
    if (bg.kind === 'gradient') return gradient(stops())
    return unknown('页面包含图片或图案背景')
  }
  const own = read(getSlideBackground(slide), () => getSlideBackgroundGradientFill(slide))
  if (own) return own
  const layout = getSlideLayout(slide)
  if (!layout) return unknown('页面背景无法解析')
  return read(getSlideLayoutBackground(layout), () => getSlideLayoutBackgroundGradientFill(layout))
    ?? read(getSlideMasterBackground(pres, layout), () => getSlideMasterBackgroundGradientFill(pres, layout))
    ?? unknown('页面背景无法解析')
}

function shapePaint(pres: PresentationData, shape: SlideShapeData, page: Background): Paint {
  const kind = getShapeKind(shape)
  if (kind === 'group') return null
  if (kind !== 'shape') return unknown('背景包含图片、图表或其他复杂对象')
  const fill = getShapeFill(shape)
  if (fill.kind === 'background') return page
  const stops = getShapeGradientFillEffective(pres, shape)
  if (stops) return gradient(stops)
  const color = getShapeFillColorResolved(pres, shape)
  if (color) return solid(color, getShapeFillOpacity(shape, pres) ?? 1)
  if (fill.kind === 'none' || fill.kind === 'inherit') return null
  return unknown('背景包含无法定量的填充')
}
function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}
function contains(a: Rect, b: Rect): boolean {
  return a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h
}

/** Only a fully covering, unrotated rectangle establishes a uniform background region. */
export function textBackground(pres: PresentationData, slide: SlideData, shape: SlideShapeData, contexts: Map<number, ShapeContext>): Background {
  const page = pageBackground(pres, slide)
  const own = shapePaint(pres, shape, page)
  if (own) return getShapePreset(shape) === 'rect' ? own : unknown('文字自身填充包含复杂几何')
  const bounds = contexts.get(getShapeId(shape))?.bounds
  if (!bounds) return unknown('文字位置或旋转变换无法定量')
  const shapes = getSlideShapes(slide)
  for (let i = shapes.findIndex(s => getShapeId(s) === getShapeId(shape)) - 1; i >= 0; i--) {
    const candidate = shapes[i]
    const paint = shapePaint(pres, candidate, page)
    if (!paint) continue
    const behind = contexts.get(getShapeId(candidate))?.bounds
    if (!behind) return unknown('背景对象的旋转或坐标变换无法定量')
    if (!overlaps(behind, bounds)) continue
    if (!contains(behind, bounds) || getShapePreset(candidate) !== 'rect') return unknown('背景仅部分覆盖文字或含复杂几何')
    return paint
  }
  return page
}
