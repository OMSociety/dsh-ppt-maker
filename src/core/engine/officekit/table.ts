import {
  addSlideTable,
  getTableCell,
  mergeTableCells,
  setTableCellAnchor,
  setTableCellBorders,
  setTableStyleId,
  setTableCellFill,
  setTableCellParagraphs,
  type Color,
  type SlideData,
  type SlideShapeData
} from '@office-kit/pptx'
import type { ElementBase, Theme } from '../../pptd/schema.js'
import { parseRichText } from '../richtext.js'
import type { BuildContext } from '../types.js'
import { ThemeResolver, toEmu, applyCommonGeometry } from './style.js'
import { resolveContent, richRunsToSpecs, writeLineBreaks, applyParagraphBullets } from './text.js'

interface CellData {
  text?: string
  textStyle?: string
  rowSpan?: number
  colSpan?: number
  fill?: Record<string, unknown>
  border?: unknown
  align?: [string, string]
  [key: string]: unknown
}

export function buildTable(
  slide: SlideData,
  element: Record<string, unknown>,
  resolver: ThemeResolver,
  theme: Theme | undefined,
  ctx: BuildContext,
  fonts: Set<string>
): SlideShapeData | null {
  const where = `元素 ${String(element.elementId)}`
  const rowsRaw = Array.isArray(element.rows) ? (element.rows as CellData[][]) : []
  if (rowsRaw.length === 0) {
    ctx.warnings.push(`${where}：表格无行，已跳过`)
    return null
  }
  const columnWidths = Array.isArray(element.columnWidths) ? (element.columnWidths as number[]) : null
  const rowHeights = Array.isArray(element.rowHeights) ? (element.rowHeights as number[]) : null
  const cols = columnWidths?.length ?? Math.max(...rowsRaw.map((r) => r.length))
  const [x, y, w, h] = (element.bounds as number[]) ?? [0, 0, 400, 200]

  const tableStyle = resolveTableStyle(element.style, theme)
  const placed = placeTableCells(rowsRaw, cols, ctx, where)

  const shape = addSlideTable(slide, {
    x: toEmu(x),
    y: toEmu(y),
    w: toEmu(w),
    h: toEmu(h),
    rows: placed.grid.map((row) => row.map((cell) => cellTextOf(cell))),
    colWidths: (columnWidths ?? new Array(cols).fill(1 / cols)).map((f) => toEmu(w * f)),
    rowHeights: (rowHeights ?? new Array(rowsRaw.length).fill(1 / rowsRaw.length)).map((f) => toEmu(h * f)),
    firstRow: tableStyle?.firstRowStyle !== undefined,
    bandRow: tableStyle?.bandRow === true
  })
  // PPTD 表格样式全部按单元格显式写出；OOXML 表格样式必须是「无样式、无网格」，
  // 否则 PowerPoint / WPS 会把内置样式的白色网格线与填充叠到未写线条的边上。
  setTableStyleId(shape, 'No Style, No Grid')

  applyTableCells(shape, placed, tableStyle, resolver, theme, ctx, fonts, where)
  // Native tables cannot rotate (spec §6.6): geometry is applied without rotation.
  const { rotation, ...unrotated } = element as ElementBase
  applyCommonGeometry(shape, unrotated as ElementBase, ctx, where)
  if (typeof rotation === 'number' && rotation !== 0) {
    ctx.warnings.push(`${where}：PPT 原生表格不支持旋转，已忽略 rotation`)
  }
  return shape
}

function cellTextOf(cell: CellData | null | undefined): string {
  if (!cell) return ''
  return typeof cell.text === 'string' ? cell.text : ''
}

interface ResolvedTableStyle {
  firstRowStyle?: Record<string, unknown>
  lastRowStyle?: Record<string, unknown>
  firstColumnStyle?: Record<string, unknown>
  lastColumnStyle?: Record<string, unknown>
  bodyStyles?: Array<Record<string, unknown>>
  cellStyle?: Record<string, unknown>
  rowOverColumn?: boolean
  bandRow?: boolean
}

function resolveTableStyle(style: unknown, theme: Theme | undefined): ResolvedTableStyle | null {
  if (typeof style === 'string' && style.startsWith('$')) {
    const hit = theme?.tableStyles?.[style.slice(1)]
    return (hit as ResolvedTableStyle | undefined) ?? null
  }
  if (style && typeof style === 'object') return style as ResolvedTableStyle
  return null
}

interface PlacedTable {
  /** Full rows × cols grid; covered positions are null. */
  grid: Array<Array<CellData | null>>
  /** Authored cells with their grid position, in reading order. */
  cells: Array<{ r: number; c: number; cell: CellData }>
  cols: number
}

/**
 * `rows` omits cells covered by a merge (spec §6.6), so a cell's grid column
 * is the next column its row has not yet filled or had covered from above.
 */
function placeTableCells(rows: CellData[][], cols: number, ctx: BuildContext, where: string): PlacedTable {
  const grid: Array<Array<CellData | null>> = rows.map(() => new Array<CellData | null>(cols).fill(null))
  const occupied = rows.map(() => new Array<boolean>(cols).fill(false))
  const cells: PlacedTable['cells'] = []
  let overflow = 0
  rows.forEach((row, r) => {
    let c = 0
    for (const cell of row) {
      while (c < cols && occupied[r][c]) c += 1
      if (c >= cols) {
        overflow += 1
        continue
      }
      const rowSpan = Math.max(1, Math.min(cell?.rowSpan ?? 1, rows.length - r))
      const colSpan = Math.max(1, Math.min(cell?.colSpan ?? 1, cols - c))
      for (let dr = 0; dr < rowSpan; dr++) for (let dc = 0; dc < colSpan; dc++) occupied[r + dr][c + dc] = true
      const normalized = cell ? { ...cell, rowSpan, colSpan } : ({ text: '' } as CellData)
      grid[r][c] = normalized
      cells.push({ r, c, cell: normalized })
      c += colSpan
    }
  })
  if (overflow > 0) {
    ctx.warnings.push(`${where}：${overflow} 个单元格超出列数（被合并覆盖的格须从 rows 省略），已忽略`)
  }
  return { grid, cells, cols }
}

function applyTableCells(
  table: SlideShapeData,
  placed: PlacedTable,
  style: ResolvedTableStyle | null,
  resolver: ThemeResolver,
  theme: Theme | undefined,
  ctx: BuildContext,
  fonts: Set<string>,
  where: string
): void {
  for (const { r, c, cell } of placed.cells) {
    if ((cell.rowSpan ?? 1) > 1 || (cell.colSpan ?? 1) > 1) {
      const merge = { row: r, col: c, rowSpan: cell.rowSpan ?? 1, colSpan: cell.colSpan ?? 1 }
      try {
        mergeTableCells(table, merge, { coveredText: 'keep' })
      } catch (err) {
        ctx.warnings.push(`${where}：合并单元格 (${r},${c}) 失败：${(err as Error).message}`)
      }
    }
  }

  const lastRow = placed.grid.length - 1
  const lastCol = placed.cols - 1
  for (const { r, c, cell } of placed.cells) {
    const handle = getTableCell(table, r, c)

    // Style chain (9 levels): category styles → cellStyle → bodyStyles → inline
    const category = categoryStyleOf(style, r, c, lastRow, lastCol)
    const baseStyle = { ...(style?.cellStyle ?? {}), ...(category ?? {}) }
    const textStyleRef =
      typeof cell.textStyle === 'string' && cell.textStyle.startsWith('$')
        ? (theme?.textStyles?.[cell.textStyle.slice(1)] as Record<string, unknown> | undefined)
        : undefined

    // fill
    const fill = (cell.fill ?? baseStyle.fill) as Record<string, unknown> | undefined
    if (fill && fill.type === 'solid') {
      const color = resolver.color(fill.color)
      if (color) setTableCellFill(handle, color)
    }

    // text paragraphs
    const text = typeof cell.text === 'string' ? cell.text : ''
    // 规格 §1.3.2：textStyle 只取文本字段；单元格 align 默认 [center, middle]。
    const { fill: _tf, border: _tb, align: _ta, ...textOnly } = textStyleRef ?? {}
    const merged: Record<string, unknown> = { align: CELL_DEFAULT_ALIGN, ...baseStyle, ...textOnly, ...cell }
    const content = resolveContent(merged, theme, resolver, fonts, ctx.warnings, `${where} 单元格(${r},${c})`)
    const parsed = parseRichText(text)
    const specs = richRunsToSpecs(parsed.paragraphs, content, resolver, fonts)
    setTableCellParagraphs(handle, specs)
    writeLineBreaks({ cell: handle }, specs)
    applyParagraphBullets(handle, parsed.paragraphs)
    const anchor = (content.align[1] ?? 'middle') as string
    setTableCellAnchor(handle, anchor === 'top' ? 'top' : anchor === 'bottom' ? 'bottom' : 'center')

    // borders
    applyCellBorders(handle, cell.border ?? baseStyle.border, resolver, ctx, `${where} 单元格(${r},${c})`)
  }
}

function categoryStyleOf(
  style: ResolvedTableStyle | null,
  r: number,
  c: number,
  lastRow: number,
  lastCol: number
): Record<string, unknown> | null {
  if (!style) return null
  const bodyStyle = r > 0 ? style.bodyStyles?.[(r - 1) % (style.bodyStyles.length || 1)] : undefined
  const rowStyle = r === 0
    ? style.firstRowStyle
    : r === lastRow && style.lastRowStyle !== undefined
      ? style.lastRowStyle
      : bodyStyle
  const colStyle = c === 0 ? style.firstColumnStyle : c === lastCol ? style.lastColumnStyle : null
  const rowOverColumn = style.rowOverColumn !== false
  const merged: Record<string, unknown> = rowOverColumn
    ? { ...(colStyle ?? {}), ...(rowStyle ?? {}) }
    : { ...(rowStyle ?? {}), ...(colStyle ?? {}) }
  return Object.keys(merged).length > 0 ? merged : null
}

/** 规格 §1.3.2 单元格默认对齐。 */
const CELL_DEFAULT_ALIGN: [string, string] = ['center', 'middle']

/** 规格 §1.3.2 单元格默认边框；BorderSpec 里写 null 的边无线。 */
const DEFAULT_CELL_BORDER = { style: 'solid', width: 1, color: '#000000' } as const

function applyCellBorders(
  handle: unknown,
  spec: unknown,
  resolver: ThemeResolver,
  ctx: BuildContext,
  where: string
): void {
  const cell = handle as Parameters<typeof setTableCellBorders>[0]
  if (spec === null) {
    setTableCellBorders(cell, null)
    return
  }
  const one = (side: unknown): { color: string; widthEmu: number; dash: string } | null => {
    const b = side === undefined ? DEFAULT_CELL_BORDER : side
    if (!b || typeof b !== 'object') return null
    const rec = b as Record<string, unknown>
    const color = resolver.color(rec.color) ?? ('#000000' as Color)
    const width = typeof rec.width === 'number' ? rec.width : 1
    const dash = rec.style === 'dash' ? 'dash' : rec.style === 'dot' ? 'sysDot' : 'solid'
    return { color: String(color), widthEmu: toEmu(width) as unknown as number, dash }
  }
  try {
    if (Array.isArray(spec)) {
      const [tb, lr, b2, l2] = [spec[0], spec[1], spec[2], spec[3]]
      if (spec.length === 2) {
        setTableCellBorders(cell, { top: one(tb), bottom: one(tb), left: one(lr), right: one(lr) })
      } else if (spec.length === 4) {
        setTableCellBorders(cell, { top: one(tb), right: one(lr), bottom: one(b2), left: one(l2) })
      } else {
        ctx.warnings.push(`${where}：BorderSpec 数组长度须为 2 或 4`)
      }
    } else {
      const b = one(spec)
      setTableCellBorders(cell, { top: b, right: b, bottom: b, left: b })
    }
  } catch (err) {
    ctx.warnings.push(`${where}：单元格边框设置失败：${(err as Error).message}`)
  }
}
