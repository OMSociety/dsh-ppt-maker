import {
  addSlideLayout,
  addSlideLayoutPlaceholder,
  addSlideMaster,
  groupShapes,
  setShapeAnimation,
  setSlideBackground,
  setSlideBackgroundGradientFill,
  setSlideBackgroundPatternFill,
  setSlideBackgroundImage,
  setSlideLayoutName,
  setSlideMasterName,
  setSlideTransition,
  type Color,
  type ColorTransform,
  type PresentationData,
  type SlideData,
  type SlideLayoutData,
  type SlideShapeData,
  type TransitionOptions
} from '@office-kit/pptx'
import type { Animation, ElementBase, MasterSpec, Page, PageTransition } from '../../pptd/schema.js'
import type { BuildContext } from '../types.js'
import { ThemeResolver, patternOptionsOf, toEmu } from './style.js'
import { preloadImageBytes, preloadFillBytes, buildShape, buildLine } from './elements.js'
import { buildText } from './text.js'

/**
 * Element groups (spec §6.0): elements sharing `group[d]` are combined into
 * one group shape, innermost level first, so nested groups wrap their inner
 * groups. A level with a single member stays ungrouped.
 */
export function applyElementGroups(
  elements: readonly Record<string, unknown>[],
  shapeMap: Map<string, SlideShapeData>,
  warnings: string[],
  pageLabel: string
): void {
  const levels: { id: string; depth: number }[] = []
  const seen = new Set<string>()
  for (const el of elements) {
    const path = Array.isArray(el.group) ? (el.group as unknown[]) : []
    path.forEach((id, depth) => {
      if (typeof id === 'string' && !seen.has(id)) {
        seen.add(id)
        levels.push({ id, depth })
      }
    })
  }
  if (levels.length === 0) return
  const top = new Map<string, SlideShapeData>()
  for (const [id, shape] of shapeMap) top.set(id, shape)
  levels.sort((a, b) => b.depth - a.depth)
  for (const { id, depth } of levels) {
    const memberIds = elements
      .filter((el) => Array.isArray(el.group) && (el.group as unknown[])[depth] === id && top.has(String(el.elementId)))
      .map((el) => String(el.elementId))
    const shapes = [...new Set(memberIds.map((m) => top.get(m)!))]
    if (shapes.length < 2) continue
    try {
      const group = groupShapes(shapes, { name: id })
      for (const m of memberIds) top.set(m, group)
    } catch (err) {
      warnings.push(`${pageLabel}：组合 ${id} 未能还原（${(err as Error).message}），成员按独立元素落盘`)
    }
  }
}

/**
 * Spec §3.2 `export.transition: "auto"` 的策展词表：逐页轮换，避免 AI 生成
 * 的 deck 页与页之间全是同一种淡入。页级 `Page.transition` 记录（逆向方言）
 * 仍然以页级为准，不受此表影响。
 */
const AUTO_TRANSITION_CURATED: ReadonlyArray<{ effect: string; direction?: string }> = [
  { effect: 'fade' },
  { effect: 'push', direction: 'r' },
  { effect: 'wipe', direction: 'r' }
]

/** deck 级转场的时长（毫秒）：`export.transitionMs` 优先；缺省时平滑为 2000，其余转场为 700。 */
export function transitionDurationOf(effect: string, configured: number | undefined): number {
  if (configured !== undefined) return configured
  return effect === 'morph' ? 2000 : 700
}

/** deck 级转场的取值：`morph` 平滑、`fade` 淡入淡出、`auto` 按策展词表轮换。 */
export function deckTransitionOf(mode: 'morph' | 'fade' | 'auto', pageIndex: number): { effect: string; direction?: string } {
  if (mode === 'auto') return AUTO_TRANSITION_CURATED[pageIndex % AUTO_TRANSITION_CURATED.length]
  return { effect: mode }
}

export function applyAnimations(
  slide: SlideData,
  page: Page,
  shapes: Map<string, SlideShapeData>,
  animationsMode: 'auto' | 'off',
  ctx: BuildContext,
  pageLabel: string
): { written: number; skipped: number } {
  if (animationsMode === 'off' || !Array.isArray(page.animations)) return { written: 0, skipped: 0 }
  let written = 0
  let skipped = 0
  const triggerMap = { onClick: 'click', withPrevious: 'withPrevious', afterPrevious: 'afterPrevious' } as const
  for (const anim of page.animations as Animation[]) {
    if (anim.effect === null || anim.effect === undefined) {
      skipped++
      ctx.warnings.push(`${pageLabel}：未建模动画步骤（${String(anim.originalEffect ?? 'unknown')}）导出时跳过`)
      continue
    }
    const shape = shapes.get(anim.elementId)
    if (!shape) {
      skipped++
      ctx.warnings.push(`${pageLabel}：动画目标 ${anim.elementId} 未建出形状，跳过`)
      continue
    }
    try {
      setShapeAnimation(shape, {
        effect: anim.effect as never,
        start: triggerMap[anim.trigger ?? 'onClick'],
        ...(anim.durationMs != null ? { durationMs: anim.durationMs } : {}),
        ...(anim.delayMs != null ? { delayMs: anim.delayMs } : {}),
        ...(anim.build !== undefined ? { build: anim.build } : {}),
        ...(anim.direction !== undefined ? { direction: anim.direction as never } : {}),
        ...(anim.orientation !== undefined ? { orientation: anim.orientation as never } : {}),
        ...(anim.inOut !== undefined ? { inOut: anim.inOut as never } : {}),
        ...(anim.shape !== undefined ? { shape: anim.shape as never } : {}),
        ...(anim.spokes !== undefined ? { spokes: anim.spokes } : {}),
        ...(anim.spinDirection !== undefined ? { spinDirection: anim.spinDirection as never } : {}),
        ...(anim.spinDegrees !== undefined ? { spinDegrees: anim.spinDegrees } : {}),
        ...(anim.scaleDirection !== undefined ? { scaleDirection: anim.scaleDirection as never } : {}),
        ...(anim.scalePercent !== undefined ? { scalePercent: anim.scalePercent } : {}),
        ...(anim.transparencyPercent !== undefined ? { transparencyPercent: anim.transparencyPercent } : {}),
        ...(anim.color !== undefined ? { color: animColorOf(anim.color) as never } : {})
      })
      written++
    } catch (err) {
      skipped++
      ctx.warnings.push(`${pageLabel}：动画 ${anim.effect}@${anim.elementId} 写入失败：${(err as Error).message}`)
    }
  }
  return { written, skipped }
}

function animColorOf(color: unknown): unknown {
  if (typeof color === 'string') return color
  if (color && typeof color === 'object' && 'color' in color) {
    const rec = color as { color: unknown; colorTransforms?: unknown }
    return { color: rec.color, ...(Array.isArray(rec.colorTransforms) ? { colorTransforms: rec.colorTransforms as ColorTransform[] } : {}) }
  }
  return undefined
}

export function applyTransition(slide: SlideData, transition: PageTransition, ctx: BuildContext, pageLabel: string): boolean {
  if (transition.unmodeled === true) {
    ctx.warnings.push(`${pageLabel}：未建模转场 ${transition.effect}，导出时跳过`)
    return false
  }
  const options: TransitionOptions = {
    effect: transition.effect as never,
    ...(transition.speed !== undefined ? { speed: transition.speed } : {}),
    ...(transition.durationMs !== undefined ? { durationMs: transition.durationMs } : {}),
    ...(transition.direction !== undefined ? { direction: transition.direction } : {}),
    ...(transition.spokes !== undefined ? { spokes: transition.spokes } : {}),
    ...(transition.orientation !== undefined ? { orientation: transition.orientation } : {}),
    ...(transition.thruBlack !== undefined ? { thruBlack: transition.thruBlack } : {}),
    ...(transition.pattern !== undefined ? { pattern: transition.pattern as 'diamond' | 'hexagon' | 'strip' | 'rectangle' } : {}),
    ...(transition.isContent !== undefined ? { isContent: transition.isContent } : {}),
    ...(transition.isInverted !== undefined ? { isInverted: transition.isInverted } : {}),
    ...(transition.hasBounce !== undefined ? { hasBounce: transition.hasBounce } : {}),
    ...(transition.preset !== undefined ? { preset: transition.preset as never } : {}),
    ...(transition.invertX !== undefined ? { invertX: transition.invertX } : {}),
    ...(transition.invertY !== undefined ? { invertY: transition.invertY } : {}),
    ...(transition.morphOption !== undefined ? { morphOption: transition.morphOption as never } : {}),
    ...(transition.advanceOnClick !== undefined ? { advanceOnClick: transition.advanceOnClick } : {}),
    ...(transition.advanceAfterMs !== undefined ? { advanceAfterMs: transition.advanceAfterMs } : {})
  }
  try {
    setSlideTransition(slide, options)
    return true
  } catch (err) {
    ctx.warnings.push(`${pageLabel}：转场 ${transition.effect} 写入失败：${(err as Error).message}`)
    return false
  }
}

export async function applyBackground(
  slide: SlideData,
  background: unknown,
  resolver: ThemeResolver,
  ctx: BuildContext,
  where: string
): Promise<void> {
  if (background === undefined || background === null) return
  if (!background || typeof background !== 'object') {
    ctx.warnings.push(`${where}：background 必须是 Fill 对象`)
    return
  }
  const fill = background as Record<string, unknown>
  if (fill.type === 'solid') {
    const color = resolver.color(fill.color)
    if (color) setSlideBackground(slide, color)
  } else if (fill.type === 'gradient') {
    const stops = (Array.isArray(fill.stops) ? fill.stops : [])
      .map((s) => {
        const rec = s as { position?: unknown; color?: unknown }
        const color = resolver.color(rec.color)
        return typeof rec.position === 'number' && color !== undefined ? { offset: rec.position, color } : null
      })
      .filter((s): s is { offset: number; color: Color } => s !== null)
    if (stops.length >= 2) {
      if (fill.gradientType === 'radial') ctx.warnings.push(`${where}：径向渐变背景暂不支持，按线性处理`)
      setSlideBackgroundGradientFill(slide, {
        stops,
        angleDeg: typeof fill.angle === 'number' ? fill.angle : 0
      })
    } else {
      ctx.warnings.push(`${where}：渐变背景至少需要 2 个色标`)
    }
  } else if (fill.type === 'pattern') {
    const options = patternOptionsOf(fill, resolver)
    if (options) setSlideBackgroundPatternFill(slide, options)
    else ctx.warnings.push(`${where}：图案背景缺 preset、foreground 或 background`)
  } else if (fill.type === 'image') {
    const bytes = await preloadImageBytes(fill.src, ctx, where)
    setSlideBackgroundImage(slide, bytes)
  } else {
    ctx.warnings.push(`${where}：未知背景类型 ${String(fill.type)}`)
  }
}

/**
 * 从 deck.masters 建真实 OOXML 母版/版式。
 *
 * 装饰图形直接画在母版/版式上（addSlideShape 等接受 SlideData；SlideLayoutData
 * 与 SlideData 在库里同构——都是包内一张 slide-like 部件，占位框单独走
 * addSlideLayoutPlaceholder）。页侧按 layoutRef.name 挂版式（setSlideLayout），
 * 之后 clearSlideShapes 只清页自身的形状，不动版式继承来的装饰。
 *
 * 失败口径：母版/版式是显式声明的结构，建不出来要让人知道——单个装饰元素
 * 失败降级为 warning（与页内元素同口径），版式本身建不出来抛错（fail-closed）。
 */
export async function buildMasters(
  pres: PresentationData,
  masters: MasterSpec[],
  resolver: ThemeResolver,
  ctx: BuildContext
): Promise<Map<string, SlideLayoutData>> {
  const byName = new Map<string, SlideLayoutData>()
  for (const master of masters) {
    const partName = addSlideMaster(pres)
    setSlideMasterName(pres, partName, master.name)
    for (const spec of master.layouts) {
      const layout = addSlideLayout(pres, partName)
      setSlideLayoutName(layout, spec.name)
      if (byName.has(spec.name)) {
        throw new Error(`版式名重复：${spec.name}（deck.masters[*].layouts[*].name 必须唯一）`)
      }
      byName.set(spec.name, layout)
      // 装饰图形：母版级 + 版式级共用同一个绘制通道（slide-like 部件）。
      const draw = async (elements: ElementBase[] | undefined, owner: string): Promise<void> => {
        for (const el of elements ?? []) {
          const record = el as Record<string, unknown>
          await preloadFillBytes(record, ctx)
          const where = `${owner} 装饰 ${String(record.elementId)}`
          try {
            switch (record.elementType) {
              case 'shape':
                buildShape(layout as unknown as SlideData, record, resolver, ctx)
                break
              case 'text':
                buildText(layout as unknown as SlideData, record, resolver, undefined, ctx, new Set())
                break
              case 'line':
                buildLine(layout as unknown as SlideData, record, resolver, ctx)
                break
              default:
                ctx.warnings.push(`${where}：母版/版式装饰只支持 shape/text/line，${String(record.elementType)} 已跳过`)
            }
          } catch (err) {
            ctx.warnings.push(`${where}：装饰绘制失败：${(err as Error).message}`)
          }
        }
      }
      if (spec === master.layouts[0]) await draw(master.shapes, `母版 ${master.name}`)
      await draw(spec.shapes, `版式 ${spec.name}`)
      for (const ph of spec.placeholders ?? []) {
        const [x, y, w, h] = ph.bounds
        const kind = ph.kind === 'title' ? 'content' : ph.kind === 'body' ? 'text' : ph.kind
        addSlideLayoutPlaceholder(layout, kind as never, {
          x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h)
        })
      }
    }
  }
  return byName
}
