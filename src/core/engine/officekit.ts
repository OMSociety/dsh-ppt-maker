/**
 * @office-kit/pptx implementation of the deck engine.
 *
 * This entry point and its officekit/ modules own the @office-kit/pptx API.
 * PPTD types and tool code depend only on the DeckEngine interface.
 *
 * Mapping rules worth knowing:
 *  - PPTD px → EMU: 1 px = 1 pt = 12700 EMU (spec §1.2); fontSize passes
 *    through as pt unchanged; letterSpacing px → 1/100 pt (×100).
 *  - Slides are created via `addBlankSlide` + `clearSlideShapes`, so layout
 *    placeholders never leak into generated output.
 *  - `theme.colors` `$key` references are resolved by this adapter (the engine
 *    owns the theme tables); `scheme:` references pass through as engine
 *    scheme tokens.
 *  - Element order = z-order: the library appends in document order, which
 *    matches PPTD's "later elements are higher" rule without extra work.
 */
import {
  addBlankSlide,
  clearSlideShapes,
  copyShape,
  createPresentation,
  getPresentationFonts,
  getGroupChildren,
  getShapeId,
  getShapeKind,
  getSlideIndex,
  getSlideLayoutPartName,
  getSlideLayouts,
  getSlideShapes,
  getSlides,
  importSlide,
  loadPresentation,
  moveSlide,
  removeSlide,
  savePresentation,
  setShapeBounds,
  setSlideBackgroundGraphicsHidden,
  setSlideHidden,
  setSlideLayout,
  setSlideNotes,
  setSlideSize,
  setSlideTransition,
  ungroupShapes,
  type PresentationData,
  type SlideData,
  type SlideLayoutData,
  type SlideShapeData
} from '@office-kit/pptx'
import { pruneUnreachableParts } from './package-prune.js'
import { applyChartPatches, chartPatchesOf, recordChartPatch } from './chart-patch.js'
import type { Page } from '../pptd/schema.js'
import { hasUsableFontFamily } from '../pptd/typography.js'
import { SVG_PAGE_TYPE } from '../pptd/schema-v2.js'
import { compileSvgPage, themeHashOf } from '../svg/compiler.js'
import { planSourceRestore } from '../reverse/restore.js'
import type { BuildContext, DeckBuildResult, DeckEngine } from './types.js'
import { applyCustomImageGeometry } from './image-geometry.js'
import { toEmu, ThemeResolver, applyDeckTheme } from './officekit/style.js'
import {
  buildMasters,
  deckTransitionOf,
  transitionDurationOf,
  applyBackground,
  applyElementGroups,
  applyTransition,
  applyAnimations
} from './officekit/slide.js'
import {
  preloadFillBytes,
  buildShape,
  preloadImageBytes,
  buildImage,
  buildPlaceholder,
  buildLine,
  InvalidImageInputError,
  MediaLoadError
} from './officekit/elements.js'
import { buildText } from './officekit/text.js'
import { buildTable } from './officekit/table.js'
import { buildChart } from './officekit/chart.js'
export { arcToCubics } from './svg-path.js'

/** Depth-first search for a shape by id, descending into groups. */
function findShapeById(shapes: readonly SlideShapeData[], id: number): SlideShapeData | null {
  for (const shape of shapes) {
    if (getShapeId(shape) === id) return shape
    if (getShapeKind(shape) === 'group') {
      const hit = findShapeById(getGroupChildren(shape), id)
      if (hit) return hit
    }
  }
  return null
}

/**
 * Placeholder passthrough (spec §10.4): a reverse placeholder whose source
 * shape is still in the archive is replaced by a copy of that original object
 * (chart, SmartArt, OLE, media …) at the placeholder's bounds. Group wrappers
 * kept by `preserveGroupTransform` are dissolved so the copy lands in slide
 * coordinates, exactly as the importer flattened it.
 */
function copyArchivedOriginal(
  slide: SlideData,
  element: Record<string, unknown>,
  archiveSlides: readonly SlideData[],
  ctx: { warnings: string[] },
  pageLabel: string
): SlideShapeData | null {
  const ref = element.sourceRef as { slideIndex?: unknown; shapeId?: unknown } | undefined
  if (!ref || typeof ref.slideIndex !== 'number' || typeof ref.shapeId !== 'number') return null
  const sourceSlide = archiveSlides[ref.slideIndex - 1]
  if (!sourceSlide) return null
  const source = findShapeById(getSlideShapes(sourceSlide), ref.shapeId)
  if (!source) return null
  try {
    let copied = copyShape(slide, source, { preserveGroupTransform: true })
    while (getShapeKind(copied) === 'group' && getShapeKind(source) !== 'group') {
      const children = ungroupShapes(copied)
      if (children.length !== 1) break
      copied = children[0]
    }
    const [x, y, w, h] = element.bounds as [number, number, number, number]
    setShapeBounds(copied, { x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h) })
    return copied
  } catch (err) {
    ctx.warnings.push(`${pageLabel}：占位 ${String(element.elementId)} 的源对象拷贝失败（${(err as Error).message}），按占位框落盘`)
    return null
  }
}

/**
 * SVG 页并入主 deck 时挂接的版式。
 *
 * 编成页自带完整版面（底色与全部形状都在页上），只借用主 deck 的版式，让
 * `importSlide` 不把源文档的母版/版式/主题复制进来。不指定版式时复制出的第二套
 * 母版会给 `p:sldMasterId/@id` 分配一个与既有 `p:sldLayoutId/@id` 相同的值，
 * PowerPoint 随即报「文件或目录损坏且无法读取」（0x80070570）；指定目标版式后
 * deck 内只剩原有母版，编号不会撞车。版式装饰由
 * `setSlideBackgroundGraphicsHidden` 隐藏。
 */
function svgPageLayoutOf(
  pres: PresentationData,
  page: Page,
  layoutByName: Map<string, SlideLayoutData>,
  layoutByPart: Map<string, SlideLayoutData>
): SlideLayoutData | undefined {
  const name = page.layoutRef?.name
  if (name) {
    const layout = layoutByName.get(name)
    if (layout) return layout
  }
  const part = page.layoutRef?.partName
  if (part) {
    const layout = layoutByPart.get(part)
    if (layout) return layout
  }
  // 没有声明版式时借用主 deck 的第一个版式：它属于已存在的母版，不会多出母版。
  return getSlideLayouts(pres)[0]
}

export function createOfficeKitEngine(): DeckEngine {
  return {
    async buildDeck(model, ctx: BuildContext): Promise<DeckBuildResult> {
      const { deck, pages } = model
      const warnings: string[] = ctx.warnings
      const fonts = new Set<string>()
      const resolver = new ThemeResolver(deck.theme)

      const size = Array.isArray(deck.size) ? deck.size : [960, 540]
      const exportCfg = deck.export ?? {}
      const transitionMode = exportCfg.transition ?? 'morph'
    const transitionMs = typeof exportCfg.transitionMs === 'number' ? exportCfg.transitionMs : undefined
      const animationsMode = exportCfg.animations ?? 'auto'
      const profile = deck.profile ?? 'generate'

      // 逆向保真（spec §10.4）：存档可用时以 source/original.pptx 为骨架——
      // 主题、母版、版式与字体表原样沿用；指纹未变的页直接沿用源页，其余页
      // 挂回源页版式后按 PPTD 重建。存档不可用时从空白文档重建。
      const restore = await planSourceRestore(deck, pages, ctx.projectDir)
      for (const note of restore.notes) warnings.push(note)
      const archive = restore.archiveReady && restore.bytes ? restore.bytes : null

      let pres: PresentationData
      let archiveSlides: SlideData[] = []
      const layoutByPart = new Map<string, SlideLayoutData>()
      const sourceReview = { restoredPages: [] as number[], archiveHasBodyFont: false }
      if (archive) {
        pres = await loadPresentation(archive)
        archiveSlides = [...getSlides(pres)]
        for (const layout of getSlideLayouts(pres)) layoutByPart.set(getSlideLayoutPartName(layout), layout)
        let srcFonts: ReturnType<typeof getPresentationFonts> = null
        try {
          srcFonts = getPresentationFonts(pres)
          if (srcFonts) {
            for (const f of [srcFonts.majorLatin, srcFonts.majorEastAsian, srcFonts.majorComplexScript,
              srcFonts.minorLatin, srcFonts.minorEastAsian, srcFonts.minorComplexScript]) {
              if (f) fonts.add(f)
            }
          }
        } catch {
          // 字体表缺失时使用全局兜底。
        }
        const archiveFonts = {
          majorLatin: srcFonts?.majorLatin ?? undefined,
          majorEastAsian: srcFonts?.majorEastAsian ?? undefined,
          minorLatin: srcFonts?.minorLatin ?? undefined,
          minorEastAsian: srcFonts?.minorEastAsian ?? undefined
        }
        sourceReview.archiveHasBodyFont = hasUsableFontFamily({ latin: archiveFonts.minorLatin, ea: archiveFonts.minorEastAsian })
        resolver.useArchiveDefaults(archiveFonts)
        applyDeckTheme(pres, undefined, warnings, archiveFonts)
      } else {
        // createPresentation only offers 16:9 / 4:3 canvases; we immediately
        // override with the exact deck size via setSlideSize.
        const ratio = size[0] / (size[1] || 1)
        pres = createPresentation({ size: Math.abs(ratio - 4 / 3) < 0.01 ? '4:3' : '16:9' })
        setSlideSize(pres, { width: toEmu(size[0]), height: toEmu(size[1]) })
        applyDeckTheme(pres, deck.theme, warnings)
      }

      const slides: SlideData[] = []
      const shapesPerPage = new Map<number, Map<string, unknown>>()
      const reused = new Set<SlideData>()
      const stats = {
        transitionPages: 0,
        animationsWritten: 0,
        animationsSkipped: 0
      }

      // 母版/版式轨（§3.4）：页循环之前建好，页侧按 layoutRef.name 挂接。
      // 仅生成方言；逆向工程的母版与版式来自源存档骨架。
      const layoutByName =
        profile === 'generate' && Array.isArray(deck.masters) && deck.masters.length > 0
          ? await buildMasters(pres, deck.masters, resolver, ctx)
          : new Map<string, SlideLayoutData>()

      for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
        const page = pages[pageIndex]
        const pageLabel = `第 ${pageIndex + 1} 页`

        // 指纹未变的页：直接沿用存档里的源页（同一文档内，无需复制）。
        const from = restore.restoreFrom[pageIndex]
        if (archive && from !== null && from !== undefined && archiveSlides[from]) {
          const slide = archiveSlides[from]
          reused.add(slide)
          sourceReview.restoredPages.push(pageIndex + 1)
          slides.push(slide)
          shapesPerPage.set(pageIndex, new Map())
          continue
        }

        // svg 页：整页经 vendored 编译器编成单页 pptx，再 importSlide 并入主 deck。
        // 新页一律追加在末尾，页循环结束后统一按 PPTD 页序排列。
        // fail-closed：编译失败/产物异常直接抛错，不产空白占位页。
        if (page.pageType === SVG_PAGE_TYPE) {
          const svgRef = page.svgSource?.ref
          if (!svgRef) {
            throw new Error(`${pageLabel}：svg 页缺少 svgSource.ref`)
          }
          const compiled = await compileSvgPage({
            projectDir: ctx.projectDir,
            svgRef,
            themeHash: themeHashOf(deck.theme)
          })
          const srcPres = await loadPresentation(compiled.bytes)
          // 编译器按 CSS px（9525 EMU）产出页面；主 deck 按 pt（12700 EMU）。
          // importSlide 保留源坐标，因此先在源文档内等比缩放到主画布。
          setSlideSize(srcPres, { width: toEmu(size[0]), height: toEmu(size[1]) }, { content: 'fit' })
          const srcSlides = getSlides(srcPres)
          if (srcSlides.length !== 1) {
            throw new Error(`${pageLabel}：svg 编译产物页数异常（${srcSlides.length}）`)
          }
          const slide = importSlide(pres, srcSlides[0], svgPageLayoutOf(pres, page, layoutByName, layoutByPart))
          // 编成页自带完整版面（含底色与全部形状），不继承母版/版式装饰。
          setSlideBackgroundGraphicsHidden(slide, true)
          slides.push(slide)
          shapesPerPage.set(pageIndex, new Map())
          for (const family of compiled.fonts) fonts.add(family)
          if (typeof page.notes === 'string' && page.notes !== '') setSlideNotes(slide, page.notes)
          // deck 级转场对 svg 页同样生效（页内动画 svg 页不支持，见规格 §4）。
          if (transitionMode !== 'none') {
            const curated = deckTransitionOf(transitionMode, pageIndex)
            try {
              setSlideTransition(slide, {
                effect: curated.effect as never,
                ...(curated.direction !== undefined ? { direction: curated.direction } : {}),
                durationMs: transitionDurationOf(curated.effect, transitionMs),
                advanceOnClick: true
              })
              stats.transitionPages++
            } catch (err) {
              warnings.push(`${pageLabel}：deck 级转场 ${curated.effect} 写入失败：${(err as Error).message}`)
            }
          }
          continue
        }

        const slide = addBlankSlide(pres)
        // 挂版式（§3.4）：版式带来装饰图形与占位框；clearSlideShapes 只清
        // 页自身的形状，不动版式继承。未知版式名 fail-closed（与校验层一致）。
        if (profile === 'generate' && page.layoutRef?.name) {
          const layout = layoutByName.get(page.layoutRef.name)
          if (!layout) throw new Error(`${pageLabel}：未知版式 ${page.layoutRef.name}（deck.masters 里没有）`)
          setSlideLayout(slide, layout)
        }
        // 逆向重建页挂回源页所用的存档版式，母版与版式装饰随之回来。
        if (archive && page.layoutRef?.partName) {
          const layout = layoutByPart.get(page.layoutRef.partName)
          if (layout) setSlideLayout(slide, layout)
          else warnings.push(`${pageLabel}：源存档里没有版式 ${page.layoutRef.partName}，按默认版式重建`)
        }
        clearSlideShapes(slide)
        slides.push(slide)
        const shapeMap = new Map<string, SlideShapeData>()
        shapesPerPage.set(pageIndex, shapeMap)

        await applyBackground(slide, page.background, resolver, ctx, pageLabel)

        // Preload image fill bytes referenced by solid/gradient-less fills.
        for (const element of page.elements) {
          await preloadFillBytes(element as Record<string, unknown>, ctx)
        }

        for (const element of page.elements) {
          const record = element as Record<string, unknown>
          const type = record.elementType
          let shape: SlideShapeData | null = null
          try {
            switch (type) {
              case 'text':
                shape = buildText(slide, record, resolver, deck.theme, ctx, fonts)
                break
              case 'shape':
                shape = buildShape(slide, record, resolver, ctx)
                break
              case 'placeholder':
                shape = archive ? copyArchivedOriginal(slide, record, archiveSlides, ctx, pageLabel) : null
                if (!shape && typeof record.preview === 'string' && record.preview !== '') {
                  const bytes = await preloadImageBytes(record.preview, ctx, `元素 ${String(record.elementId)} 的预览图`)
                  shape = buildImage(slide, { ...record, src: record.preview, fit: 'fill' }, resolver, ctx, bytes)
                }
                if (!shape) shape = buildPlaceholder(slide, record, resolver, ctx, fonts)
                break
              case 'image': {
                const bytes = await preloadImageBytes(record.src, ctx, `元素 ${String(record.elementId)}`)
                shape = buildImage(slide, record, resolver, ctx, bytes)
                break
              }
              case 'line':
                shape = buildLine(slide, record, resolver, ctx)
                break
              case 'table':
                shape = buildTable(slide, record, resolver, deck.theme, ctx, fonts)
                break
              case 'chart':
                shape = buildChart(slide, record, resolver, ctx, (p) => recordChartPatch(pres, p))
                break
              case 'icon':
                warnings.push(`${pageLabel}：icon 元素（${String(record.iconName)}）暂不支持，落为占位`)
                shape = buildPlaceholder(slide, { ...record, originalType: 'unknown', label: `图标：${String(record.iconName)}` }, resolver, ctx, fonts)
                break
              default:
                warnings.push(`${pageLabel}：未知元素类型 ${String(type)}，已跳过`)
            }
          } catch (err) {
            if (type === 'image' || err instanceof InvalidImageInputError) {
              throw new InvalidImageInputError(`${pageLabel}：元素 ${String(record.elementId)} 的图片构建失败：${err instanceof Error ? err.message : String(err)}`, { cause: err })
            }
            if (err instanceof MediaLoadError) throw err
            warnings.push(`${pageLabel}：元素 ${String(record.elementId)}（${String(type)}）构建失败：${(err as Error).message}`)
            shape = null
          }
          if (shape) shapeMap.set(String(record.elementId), shape)
        }

        applyElementGroups(page.elements as Record<string, unknown>[], shapeMap, warnings, pageLabel)
        if (typeof page.notes === 'string' && page.notes !== '') setSlideNotes(slide, page.notes)
        if (profile === 'reverse' && page.hidden === true) setSlideHidden(slide, true)

        // Transitions: page-level record wins. Reverse decks only write the
        // transitions the source actually had — a page without one stays
        // without one, instead of being dressed up with a deck-level fade.
        if (transitionMode !== 'none') {
          if (profile === 'reverse') {
            if (page.transition && applyTransition(slide, page.transition, ctx, pageLabel)) stats.transitionPages++
          } else {
            const curated = deckTransitionOf(transitionMode, pageIndex)
            try {
              setSlideTransition(slide, {
                effect: curated.effect as never,
                ...(curated.direction !== undefined ? { direction: curated.direction } : {}),
                durationMs: transitionDurationOf(curated.effect, transitionMs),
                advanceOnClick: true
              })
              stats.transitionPages++
            } catch (err) {
              warnings.push(`${pageLabel}：deck 级转场 ${curated.effect} 写入失败：${(err as Error).message}`)
            }
          }
        }

        const anim = applyAnimations(slide, page, shapeMap, animationsMode, ctx, pageLabel)
        stats.animationsWritten += anim.written
        stats.animationsSkipped += anim.skipped
      }

      if (archive) {
        // 未被沿用的源页移除，其余按 PPTD 页序排列。
        for (const slide of archiveSlides) if (!reused.has(slide)) removeSlide(pres, slide)
        slides.forEach((slide, index) => {
          if (getSlideIndex(pres, slide) !== index) moveSlide(pres, slide, index)
        })
        const kept = reused.size
        warnings.push(
          kept === pages.length
            ? `全部 ${kept} 页内容自导入后未变，直接沿用源存档页（图表、SmartArt、动画等原样保留）`
            : `沿用源存档：${kept} 页原样保留，${pages.length - kept} 页按 PPTD 重建（主题、母版与版式来自源文件）`
        )
      }

      return {
        native: pres,
        slides,
        shapes: shapesPerPage,
        warnings,
        sourceReview,
        fontsUsed: [...fonts]
      }
    },

    async saveDeck(native: unknown): Promise<Uint8Array> {
      const pres = native as PresentationData
      const saved = await savePresentation(pres)
      const patched = applyChartPatches(saved, chartPatchesOf(pres), (slide) => getSlideIndex(pres, slide as SlideData))
      const withImageGeometry = applyCustomImageGeometry(getSlides(pres), patched)
      return pruneUnreachableParts(withImageGeometry).bytes
    }
  }
}
