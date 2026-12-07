import { addSlideChart, type ChartSpec, type SlideData, type SlideShapeData } from '@office-kit/pptx'
import type { ChartPatch, GradientPaint, PatternPaint, PointLabelPatch } from '../chart-patch.js'
import { patternFallbackColor } from '../../pptd/pattern-ink.js'
import type { ElementBase } from '../../pptd/schema.js'
import type { BuildContext } from '../types.js'
import { ThemeResolver, toEmu, applyCommonGeometry, gradientOptionsOf } from './style.js'
import { buildPlaceholder } from './elements.js'

export function buildChart(
  slide: SlideData,
  element: Record<string, unknown>,
  resolver: ThemeResolver,
  ctx: BuildContext,
  recordPatch: (patch: ChartPatch) => void
): SlideShapeData | null {
  const where = `元素 ${String(element.elementId)}`
  const data = element.data as { cols?: string[]; rows?: Array<Array<number | string | null>> } | undefined
  const series = Array.isArray(element.series) ? (element.series as Array<Record<string, unknown>>) : []
  if (!data?.cols || !Array.isArray(data.rows) || series.length === 0) {
    ctx.warnings.push(`${where}：图表缺 data/series，已跳过`)
    return null
  }
  const [x, y, w, h] = (element.bounds as number[]) ?? [0, 0, 400, 300]

  const supported = new Set(['bar', 'line', 'area', 'pie', 'scatter', 'bubble', 'radar', 'candlestick'])
  const firstType = String(series[0]?.type ?? '')
  if (!supported.has(firstType)) {
    ctx.warnings.push(`${where}：图表类型 ${firstType} 无原生图表写法（原生支持 bar/line/area/pie/scatter/bubble/radar/candlestick），落为占位；需要时改用 SVG 页`)
    return buildPlaceholder(slide, { ...element, originalType: 'chart' }, resolver, ctx, new Set())
  }
  if (SINGLE_KIND_CHARTS.has(firstType) && series.some((s) => s.type !== firstType)) {
    ctx.warnings.push(`${where}：${firstType} 图表不能与其他系列类型混排，落为占位`)
    return buildPlaceholder(slide, { ...element, originalType: 'chart' }, resolver, ctx, new Set())
  }

  const patch: ChartPatch = { slide, elementId: String(element.elementId), series: [] }
  const spec = chartSpecOf(element, data as { cols: string[]; rows: Array<Array<number | string | null>> }, series, resolver, ctx, where, patch)
  if (!spec) return null
  const containerColor = applyChartContainerFill(element.fill as Record<string, unknown> | undefined, resolver, patch, ctx, where)
  if (containerColor !== undefined) (spec as Record<string, unknown>).chartAreaFill = containerColor
  const shape = addSlideChart(slide, { spec: spec as ChartSpec, x: toEmu(x), y: toEmu(y), w: toEmu(w), h: toEmu(h) })
  applyCommonGeometry(shape, element as ElementBase, ctx, where)
  if (patch.container || patch.series.length > 0 || patch.pointLabels) recordPatch(patch)
  return shape
}

/**
 * 图表容器背景。返回库规格可用的实色（实色填充、图案与渐变的回落色）；
 * 图案与渐变另记入补丁，保存时写成真实填充。
 */
function applyChartContainerFill(
  fill: Record<string, unknown> | undefined,
  resolver: ThemeResolver,
  patch: ChartPatch,
  ctx: BuildContext,
  where: string
): string | undefined {
  if (fill === undefined) return undefined
  if (fill.type === 'solid') {
    const color = resolver.color(fill.color)
    if (color === undefined) ctx.warnings.push(`${where}：solid 填充缺 color`)
    return color === undefined ? undefined : String(color)
  }
  if (fill.type === 'pattern') {
    const paint = patternPaintOf(fill, resolver)
    if (!paint) {
      ctx.warnings.push(`${where}：pattern 填充缺 preset、foreground 或 background`)
      return undefined
    }
    patch.container = paint
    return patternFallbackOf(paint)
  }
  if (fill.type === 'gradient') {
    const options = gradientOptionsOf(fill, resolver)
    if (!options) {
      ctx.warnings.push(`${where}：gradient 填充至少需要 2 个色标`)
      return undefined
    }
    const stops = options.stops.map((s) => ({
      position: s.offset,
      color: String(s.color).slice(1, 7).toUpperCase(),
      ...(s.opacity !== undefined ? { opacity: s.opacity } : {})
    }))
    const gradient: GradientPaint = { stops, angleDeg: options.angleDeg ?? 0 }
    patch.container = gradient
    return String(options.stops[0].color)
  }
  ctx.warnings.push(`${where}：图表背景不支持 ${String(fill.type)} 填充，已跳过`)
  return undefined
}

/** PPTD PatternFill → 补丁用图案（6 位十六进制无 #）；缺字段时 null。 */
function patternPaintOf(fill: unknown, resolver: ThemeResolver): PatternPaint | null {
  const rec = chartRecordOf(fill)
  const fg = resolver.color(rec.foreground)
  const bg = resolver.color(rec.background)
  if (typeof rec.preset !== 'string' || fg === undefined || bg === undefined) return null
  return { preset: rec.preset, foreground: String(fg).slice(1, 7).toUpperCase(), background: String(bg).slice(1, 7).toUpperCase() }
}

/** 图案回落成的实色：前景 / 背景按图案油墨占比混合。 */
function patternFallbackOf(paint: PatternPaint): string {
  return patternFallbackColor(paint.preset, `#${paint.foreground}`, `#${paint.background}`)
}

function chartRecordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function chartTextStyleOf(value: unknown, resolver: ThemeResolver): Record<string, unknown> | undefined {
  const style = chartRecordOf(value)
  const out: Record<string, unknown> = {}
  if (typeof style.fontFamily === 'string') out.font = style.fontFamily
  if (typeof style.fontSize === 'number' && Number.isFinite(style.fontSize)) out.sizePt = style.fontSize
  if (typeof style.color === 'string') {
    const color = resolver.color(style.color)
    if (color !== undefined) out.color = String(color)
  }
  return Object.keys(out).length ? out : undefined
}

function chartDataLabelsOf(
  chartValue: unknown,
  seriesValue: unknown,
  resolver: ThemeResolver
): Record<string, unknown> | undefined {
  const chart = chartRecordOf(chartValue)
  const series = chartRecordOf(seriesValue)
  if (!Object.keys(chart).length && !Object.keys(series).length) return undefined
  const config = { ...chart, ...series }
  const show = config.show === true
  const content = config.content
  const out: Record<string, unknown> = {
    showValue: show && (content === undefined || content === 'value'),
    showCategory: show && content === 'category',
    showSeriesName: false,
    showPercent: show && content === 'percentage',
  }
  if (typeof config.numberFormat === 'string') out.numberFormat = config.numberFormat
  const textStyle = chartTextStyleOf(config, resolver)
  if (textStyle) out.textStyle = textStyle
  return out
}

/** 与图表类型无关的容器级设置：图例显隐、绘图区手动位置。 */
function applyChartFrameOptions(spec: Record<string, unknown>, element: Record<string, unknown>): void {
  const legend = element.legend
  if (legend === false || chartRecordOf(legend).show === false) spec.legend = { position: null }
  else {
    const side = chartRecordOf(legend).position
    const position = side === 'top' ? 't' : side === 'left' ? 'l' : side === 'right' ? 'r' : 'b'
    spec.legend = { position }
  }

  const plotLayout = chartRecordOf(element.plotLayout)
  if (['x', 'y', 'w', 'h'].every((k) => typeof plotLayout[k] === 'number')) {
    spec.plotAreaLayout = {
      x: plotLayout.x as number,
      y: plotLayout.y as number,
      w: plotLayout.w as number,
      h: plotLayout.h as number,
      ...(plotLayout.target === 'inner' || plotLayout.target === 'outer' ? { target: plotLayout.target } : {})
    }
  }
}

function applyCartesianChartOptions(
  spec: Record<string, unknown>,
  element: Record<string, unknown>,
  series: Array<Record<string, unknown>>,
  horizontal: boolean,
  resolver: ThemeResolver
): void {
  const categoryAxis = chartRecordOf(horizontal ? element.yAxis : element.xAxis)
  const valueAxis = chartRecordOf(horizontal ? element.xAxis : element.yAxis)
  const valueLabel = chartRecordOf(valueAxis.label)
  const scaling: Record<string, unknown> = {}
  if (typeof valueAxis.min === 'number' && Number.isFinite(valueAxis.min)) scaling.min = valueAxis.min
  if (typeof valueAxis.max === 'number' && Number.isFinite(valueAxis.max)) scaling.max = valueAxis.max
  if (typeof valueLabel.numberFormat === 'string') scaling.numberFormat = valueLabel.numberFormat
  if (Object.keys(scaling).length) spec.valueAxis = scaling

  if (categoryAxis.show === false) spec.categoryAxisHidden = true
  if (valueAxis.show === false) spec.valueAxisHidden = true
  if (categoryAxis.label === false) spec.categoryAxisTickLabelPos = 'none'
  if (valueAxis.label === false) spec.valueAxisTickLabelPos = 'none'
  if (categoryAxis.axisLine === false) spec.categoryAxisLineHidden = true
  if (valueAxis.axisLine === false) spec.valueAxisLineHidden = true
  if (categoryAxis.gridLine === false) spec.categoryAxisMajorGridlines = false
  spec.valueAxisMajorGridlines = valueAxis.gridLine !== false

  const categoryLabelStyle = chartTextStyleOf(categoryAxis.label, resolver)
  const valueLabelStyle = chartTextStyleOf(valueAxis.label, resolver)
  if (categoryLabelStyle) spec.categoryAxisLabelStyle = categoryLabelStyle
  if (valueLabelStyle) spec.valueAxisLabelStyle = valueLabelStyle
  if (horizontal || categoryAxis.reverse === true) {
    spec.categoryAxisOrientation = horizontal
      ? (categoryAxis.reverse === true ? 'minMax' : 'maxMin')
      : 'maxMin'
  }
  if (valueAxis.reverse === true) spec.valueAxisOrientation = 'maxMin'

  applyChartFrameOptions(spec, element)

  const stack = series.find((item) => item.type === 'bar' && (item.stack === 'value' || item.stack === 'percent'))?.stack
  if (stack) {
    spec.grouping = stack === 'percent' ? 'percentStacked' : 'stacked'
    spec.overlapPct = 100
  }
  const barWidth = element.barWidth
  if (typeof barWidth === 'number' && Number.isFinite(barWidth) && barWidth > 0 && barWidth <= 1) {
    spec.gapWidthPct = Math.round((1 - barWidth) / barWidth * 100)
  }

  const dataLabels = chartDataLabelsOf(element.dataLabels, undefined, resolver)
  if (dataLabels) spec.dataLabels = dataLabels
}

function chartSpecOf(
  element: Record<string, unknown>,
  data: { cols: string[]; rows: Array<Array<number | string | null>> },
  series: Array<Record<string, unknown>>,
  resolver: ThemeResolver,
  ctx: BuildContext,
  where: string,
  patch: ChartPatch
): unknown {
  const cols = data.cols
  const colIndex = (name: unknown): number => (typeof name === 'string' ? cols.indexOf(name) : -1)

  const firstType = String(series[0]?.type ?? '')
  if (firstType === 'pie') {
    const s0 = series[0]
    const encode = (s0.encode ?? {}) as Record<string, unknown>
    const catIdx = colIndex(encode.category)
    const valIdx = colIndex(encode.value)
    if (catIdx < 0 || valIdx < 0) {
      ctx.warnings.push(`${where}：pie 图表 encode.category/value 未命中 data.cols`)
      return null
    }
    const innerRadius = typeof s0.innerRadius === 'number' ? s0.innerRadius : 0
    const fills = Array.isArray(s0.fill) ? s0.fill : s0.fill !== undefined ? [s0.fill] : []
    const patternPoints: Record<number, PatternPaint> = {}
    const pointColors = fills.length > 0
      ? data.rows.map((_r, i) => {
          const fill = fills[i % fills.length]
          if (chartRecordOf(fill).type === 'pattern') {
            const paint = patternPaintOf(fill, resolver)
            if (!paint) return null
            patternPoints[i] = paint
            return patternFallbackOf(paint)
          }
          return (resolver.color(fill) as string | undefined) ?? null
        })
      : undefined
    if (Object.keys(patternPoints).length > 0) patch.series.push({ index: 0, points: patternPoints })
    const pieLabels = chartDataLabelsOf(element.dataLabels, s0.dataLabels, resolver)
    pieLabelPatchOf(pieLabels, element.dataLabels, s0.dataLabels, resolver, patch)
    const pieSpec: Record<string, unknown> = {
      ...(pieLabels ? { dataLabels: pieLabels } : {}),
      kind: innerRadius > 0 ? 'doughnut' : 'pie',
      categories: data.rows.map((r) => String(r[catIdx] ?? '')),
      ...(innerRadius > 0 ? { holeSizePct: Math.round(Math.min(0.9, innerRadius) * 100) } : {}),
      ...(typeof s0.startAngle === 'number' ? { firstSliceAngleDeg: ((Math.round(s0.startAngle) % 360) + 360) % 360 } : {}),
      series: [
        {
          name: typeof s0.name === 'string' ? s0.name : String(encode.value ?? ''),
          values: data.rows.map((r) => numOrNull(r[valIdx])),
          ...(pointColors && pointColors.some((c) => c !== null) ? { pointColors } : {})
        }
      ]
    }
    applyChartFrameOptions(pieSpec, element)
    return pieSpec
  }

  if (firstType === 'scatter' || firstType === 'bubble') return pointChartSpecOf(element, data, series, firstType, resolver, ctx, where)
  if (firstType === 'radar') return radarChartSpecOf(element, data, series, resolver, ctx, where, patch)
  if (firstType === 'candlestick') return stockChartSpecOf(element, data, series, resolver, ctx, where)

  const horizontal = firstType === 'bar' && chartRecordOf(element.yAxis).type === 'category'
  const kind = firstType === 'bar' ? (horizontal ? 'bar' : 'column') : firstType
  const mappedSeries = series.map((s, seriesPos) => {
    const encode = (s.encode ?? {}) as Record<string, unknown>
    const xIdx = colIndex(encode.x)
    const yIdx = colIndex(encode.y)
    if (xIdx < 0 || yIdx < 0) {
      ctx.warnings.push(`${where}：系列 ${String(s.name ?? '?')} 的 encode 未命中 data.cols`)
      return null
    }
    const valueIdx = horizontal ? xIdx : yIdx
    const categoryIdx = horizontal ? yIdx : xIdx
    const out: Record<string, unknown> = {
      name: typeof s.name === 'string' ? s.name : String((horizontal ? encode.x : encode.y) ?? ''),
      values: data.rows.map((r) => numOrNull(r[valueIdx]))
    }
    const paintRaw = s.type === 'area' ? (s.areaColor ?? s.fill) : s.fill
    if (chartRecordOf(paintRaw).type === 'pattern') {
      const paint = patternPaintOf(paintRaw, resolver)
      if (paint) {
        out.color = patternFallbackOf(paint)
        patch.series.push({ index: seriesPos, fill: paint })
      }
    } else if (typeof paintRaw === 'string') {
      const fill = resolver.color(paintRaw)
      if (fill !== undefined) out.color = String(fill)
    }
    if (s.type === 'bar') out.chartKind = horizontal ? 'bar' : 'column'
    if (s.type === 'line' || s.type === 'area') {
      out.chartKind = s.type
      const line = chartColorOf(s.lineColor, resolver)
      if (line) {
        out.lineColor = line
        if (s.type === 'line') out.color = line
      }
      if (typeof s.width === 'number' && Number.isFinite(s.width) && s.width > 0) {
        out.lineWidthEmu = Math.round(s.width * 9525)
      }
    }
    if (s.dataLabels !== undefined) {
      const dataLabels = chartDataLabelsOf(element.dataLabels, s.dataLabels, resolver)
      if (dataLabels) out.dataLabels = dataLabels
    }
    return { out, categoryIdx }
  })
  if (mappedSeries.some((s) => s === null)) return null
  const categoryIdx = mappedSeries[0]!.categoryIdx
  const spec: Record<string, unknown> = {
    kind,
    categories: data.rows.map((r) => String(r[categoryIdx] ?? '')),
    series: mappedSeries.map((s) => s!.out)
  }
  applyCartesianChartOptions(spec, element, series, horizontal, resolver)
  return spec
}

/** 这几类图表的系列只能同类，不与柱 / 线 / 面积混排。 */
const SINGLE_KIND_CHARTS = new Set(['pie', 'scatter', 'bubble', 'radar', 'candlestick'])

/**
 * candlestick → 库的 stock：提供 `encode.open` 时写 开-高-低-收 四个系列并画涨跌柱，
 * 省略时写 高-低-收 三个系列（竖线加收盘点）。涨跌柱颜色取 upBars / downBars 的 fill。
 */
function stockChartSpecOf(
  element: Record<string, unknown>,
  data: { cols: string[]; rows: Array<Array<number | string | null>> },
  series: Array<Record<string, unknown>>,
  resolver: ThemeResolver,
  ctx: BuildContext,
  where: string
): unknown {
  const cols = data.cols
  const colIndex = (name: unknown): number => (typeof name === 'string' ? cols.indexOf(name) : -1)
  const s0 = series[0]
  const encode = chartRecordOf(s0.encode)
  const channels = typeof encode.open === 'string' ? ['open', 'high', 'low', 'close'] : ['high', 'low', 'close']
  const catIdx = colIndex(encode.x)
  if (catIdx < 0 || channels.some((c) => colIndex(encode[c]) < 0)) {
    ctx.warnings.push(`${where}：candlestick 的 encode.x / open / high / low / close 未命中 data.cols`)
    return null
  }
  const spec: Record<string, unknown> = {
    kind: 'stock',
    categories: data.rows.map((r) => String(r[catIdx] ?? '')),
    series: channels.map((c) => ({
      name: String(encode[c]),
      values: data.rows.map((r) => numOrNull(r[colIndex(encode[c])]))
    })),
    hiLowLines: true
  }
  if (channels.length === 4) {
    const up = chartColorOf(chartRecordOf(s0.upBars).fill, resolver)
    const down = chartColorOf(chartRecordOf(s0.downBars).fill, resolver)
    spec.upDownBars = { ...(up ? { upColor: up } : {}), ...(down ? { downColor: down } : {}) }
  }
  applyCartesianChartOptions(spec, element, series, false, resolver)
  // 股价图的系列是开高低收四个数据通道，图例只会列出其中一项，对读图没有意义，不画。
  spec.legend = { position: null }
  return spec
}

const MARKER_SYMBOLS: Record<string, 'circle' | 'square' | 'diamond' | 'triangle'> = {
  circle: 'circle',
  rect: 'square',
  diamond: 'diamond',
  triangle: 'triangle'
}

/** 标记大小：PPTD 的 px → 库的 pt（96dpi），限定在 OOXML 允许的 2–72。 */
function markerSizePtOf(px: unknown): number | undefined {
  if (typeof px !== 'number' || !Number.isFinite(px) || px <= 0) return undefined
  return Math.min(72, Math.max(2, Math.round(px * 0.75)))
}

function chartColorOf(value: unknown, resolver: ThemeResolver): string | undefined {
  if (value === undefined || value === null || typeof value === 'boolean') return undefined
  if (typeof value === 'object' && (value as { type?: unknown }).type !== undefined) return undefined
  const color = resolver.color(value)
  return color === undefined ? undefined : String(color)
}

/** scatter / bubble：每个系列各用自己的 x / y（/ size）列；`dataFilter` 把长表按分组筛成系列。 */
function pointChartSpecOf(
  element: Record<string, unknown>,
  data: { cols: string[]; rows: Array<Array<number | string | null>> },
  series: Array<Record<string, unknown>>,
  kind: 'scatter' | 'bubble',
  resolver: ThemeResolver,
  ctx: BuildContext,
  where: string
): unknown {
  const cols = data.cols
  const colIndex = (name: unknown): number => (typeof name === 'string' ? cols.indexOf(name) : -1)
  const mapped: Array<Record<string, unknown>> = []
  for (const s of series) {
    const encode = chartRecordOf(s.encode)
    const xIdx = colIndex(encode.x)
    const yIdx = colIndex(encode.y)
    const sizeIdx = kind === 'bubble' ? colIndex(encode.size) : 0
    if (xIdx < 0 || yIdx < 0 || sizeIdx < 0) {
      ctx.warnings.push(`${where}：系列 ${String(s.name ?? '?')} 的 encode 未命中 data.cols`)
      return null
    }
    const filter = chartRecordOf(s.dataFilter)
    const filterIdx = colIndex(filter.col)
    const rows = filterIdx >= 0 ? data.rows.filter((r) => r[filterIdx] === filter.value) : data.rows
    const out: Record<string, unknown> = {
      name: typeof s.name === 'string' ? s.name : String(encode.y ?? ''),
      values: rows.map((r) => numOrNull(r[yIdx])),
      xValues: rows.map((r) => numOrNull(r[xIdx]))
    }
    if (kind === 'bubble') out.bubbleSizes = rows.map((r) => Math.max(0, numOrNull(r[sizeIdx]) ?? 0))
    const marker = chartRecordOf(s.marker)
    const fill = chartColorOf(marker.fill, resolver) ?? chartColorOf(s.fill, resolver)
    if (fill) out.color = fill
    const line = chartColorOf(chartRecordOf(marker.border).color, resolver) ?? chartColorOf(chartRecordOf(s.border).color, resolver)
    if (line) out.markerLineColor = line
    if (kind === 'scatter') {
      out.markerSymbol = MARKER_SYMBOLS[String(marker.shape ?? 'circle')] ?? 'circle'
      const size = markerSizePtOf(marker.size)
      if (size !== undefined) out.markerSizePt = size
    }
    if (s.dataLabels !== undefined) {
      const dataLabels = chartDataLabelsOf(element.dataLabels, s.dataLabels, resolver)
      if (dataLabels) out.dataLabels = dataLabels
    }
    mapped.push(out)
  }
  const spec: Record<string, unknown> = { kind, categories: [], series: mapped }
  if (kind === 'scatter') spec.scatterStyle = 'marker'
  if (kind === 'bubble') spec.bubbleSizeRepresents = series[0]?.sizeScale === 'linear' ? 'width' : 'area'
  const xAxis = chartRecordOf(element.xAxis)
  if (typeof xAxis.min === 'number' || typeof xAxis.max === 'number') {
    ctx.warnings.push(`${where}：${kind} 图表的 xAxis.min / max 无法写入原生图表，X 轴范围由 PowerPoint 按数据自适应`)
  }
  applyCartesianChartOptions(spec, element, series, false, resolver)
  return spec
}

/** radar：`encode.category` 列放辐条标签；`areaColor: false` 只画轮廓，其余按填充雷达写。 */
function radarChartSpecOf(
  element: Record<string, unknown>,
  data: { cols: string[]; rows: Array<Array<number | string | null>> },
  series: Array<Record<string, unknown>>,
  resolver: ThemeResolver,
  ctx: BuildContext,
  where: string,
  patch: ChartPatch
): unknown {
  const cols = data.cols
  const colIndex = (name: unknown): number => (typeof name === 'string' ? cols.indexOf(name) : -1)
  const categoryIdx = colIndex(chartRecordOf(series[0]?.encode).category)
  if (categoryIdx < 0) {
    ctx.warnings.push(`${where}：radar 图表 encode.category 未命中 data.cols`)
    return null
  }
  const mapped: Array<Record<string, unknown>> = []
  let outlineOnly = true
  let anyMarker = false
  for (const s of series) {
    const encode = chartRecordOf(s.encode)
    const yIdx = colIndex(encode.y)
    if (yIdx < 0) {
      ctx.warnings.push(`${where}：系列 ${String(s.name ?? '?')} 的 encode 未命中 data.cols`)
      return null
    }
    const out: Record<string, unknown> = {
      name: typeof s.name === 'string' ? s.name : String(encode.y ?? ''),
      values: data.rows.map((r) => numOrNull(r[yIdx]))
    }
    const line = chartColorOf(s.lineColor, resolver)
    const area = chartColorOf(s.areaColor, resolver)
    if (s.areaColor !== false) outlineOnly = false
    else if (line) patch.series.push({ index: mapped.length, noFill: true })
    if (area ?? line) out.color = area ?? line
    if (line) out.lineColor = line
    if (typeof s.width === 'number' && s.width > 0) out.lineWidthEmu = Math.round(s.width * 9525)
    if (s.lineStyle === 'dash' || s.lineStyle === 'dot') out.lineDash = s.lineStyle
    const marker = s.marker
    if (marker !== undefined && marker !== false) {
      anyMarker = true
      out.markerSymbol = MARKER_SYMBOLS[String(chartRecordOf(marker).shape ?? 'circle')] ?? 'circle'
      const size = markerSizePtOf(chartRecordOf(marker).size)
      if (size !== undefined) out.markerSizePt = size
    }
    if (s.dataLabels !== undefined) {
      const dataLabels = chartDataLabelsOf(element.dataLabels, s.dataLabels, resolver)
      if (dataLabels) out.dataLabels = dataLabels
    }
    mapped.push(out)
  }
  const spec: Record<string, unknown> = {
    kind: 'radar',
    categories: data.rows.map((r) => String(r[categoryIdx] ?? '')),
    series: mapped,
    radarStyle: outlineOnly ? (anyMarker ? 'marker' : 'standard') : 'filled'
  }
  // 整图只有一个雷达样式：全部只描边时用轮廓样式；混合时按填充样式写，只描边的系列由补丁去掉填充。
  if (outlineOnly) patch.series.length = 0
  const spoke = chartRecordOf(element.spokeAxis)
  const scaling: Record<string, unknown> = {}
  if (typeof spoke.min === 'number' && Number.isFinite(spoke.min)) scaling.min = spoke.min
  if (typeof spoke.max === 'number' && Number.isFinite(spoke.max)) scaling.max = spoke.max
  const spokeLabel = chartRecordOf(spoke.label)
  if (typeof spokeLabel.numberFormat === 'string') scaling.numberFormat = spokeLabel.numberFormat
  if (Object.keys(scaling).length) spec.valueAxis = scaling
  if (spoke.show === false) spec.valueAxisHidden = true
  if (spoke.label === false) spec.valueAxisTickLabelPos = 'none'
  if (spoke.axisLine === false) spec.valueAxisLineHidden = true
  spec.valueAxisMajorGridlines = spoke.gridLine !== false
  applyChartFrameOptions(spec, element)
  const dataLabels = chartDataLabelsOf(element.dataLabels, undefined, resolver)
  if (dataLabels) spec.dataLabels = dataLabels
  return spec
}

/** 饼 / 环形图 dataLabels.points → 补丁里的逐点 dLbl。 */
function pieLabelPatchOf(
  labels: Record<string, unknown> | undefined,
  chartValue: unknown,
  seriesValue: unknown,
  resolver: ThemeResolver,
  patch: ChartPatch
): void {
  const points = chartRecordOf({ ...chartRecordOf(chartValue), ...chartRecordOf(seriesValue) }).points
  if (!Array.isArray(points)) return
  const flags = {
    showValue: labels?.showValue === true,
    showCategory: labels?.showCategory === true,
    showPercent: labels?.showPercent === true
  }
  const content = flags.showValue || flags.showCategory || flags.showPercent ? flags : { ...flags, showValue: true }
  const numberFormat = typeof labels?.numberFormat === 'string' ? labels.numberFormat : undefined
  const out: PointLabelPatch[] = []
  points.forEach((raw, index) => {
    if (raw === null || typeof raw !== 'object') return
    const p = raw as Record<string, unknown>
    const label: PointLabelPatch = { index, show: p.show !== false, ...content, ...(numberFormat ? { numberFormat } : {}) }
    const offset = chartRecordOf(p.offset)
    if (typeof offset.x === 'number' && typeof offset.y === 'number') label.offset = { x: offset.x, y: offset.y }
    const size = chartRecordOf(p.size)
    if (typeof size.w === 'number' && typeof size.h === 'number') label.size = { w: size.w, h: size.h }
    if (typeof p.fontSize === 'number') label.fontSize = p.fontSize
    if (typeof p.bold === 'boolean') label.bold = p.bold
    if (typeof p.color === 'string') {
      const color = resolver.color(p.color)
      if (color !== undefined) label.color = String(color).slice(1, 7).toUpperCase()
    }
    out.push(label)
  })
  if (out.length === 0) return
  patch.pointLabels = out
  patch.labelDefault = flags
}

function numOrNull(value: number | string | null | undefined): number | null {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return null
}
