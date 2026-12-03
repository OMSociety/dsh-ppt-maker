import type { BuildContext } from './types.js'

export type GeomCommand =
  | { kind: 'moveTo' | 'lnTo'; pt: { x: number; y: number } }
  | { kind: 'quadBezTo'; pts: [{ x: number; y: number }, { x: number; y: number }] }
  | { kind: 'cubicBezTo'; pts: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }] }
  | { kind: 'arcTo'; wR: number; hR: number; stAng: number; swAng: number }
  | { kind: 'close' }

export interface CustomGeometryInput {
  paths: Array<{
    w: number; h: number; fill?: 'norm' | 'none' | 'lighten' | 'lightenLess' | 'darken' | 'darkenLess';
    stroke?: boolean; commands: GeomCommand[]
  }>
}

const PATH_SCALE = 1000
const TOKEN_RE = /[MmLlHhVvCcSsQqZzAa]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g

/** Convert the PPTD SVG path dialect to DrawingML custom geometry. */
export function svgPathToCustomGeometry(
  path: string,
  viewBox: [number, number],
  ctx: BuildContext,
  where: string,
  strict = false
): CustomGeometryInput | null {
  if (!viewBox.every((value) => Number.isFinite(value) && value > 0)) {
    if (strict) throw new Error(`${where}：viewBox 必须是两个正数`)
    ctx.warnings.push(`${where}：viewBox 必须是两个正数，已按 rect 处理`)
    return null
  }
  const tokens = path.match(TOKEN_RE)
  if (!tokens) {
    if (strict) throw new Error(`${where}：path 为空或没有有效命令`)
    return null
  }
  const residue = path.replace(TOKEN_RE, '').replace(/[\s,]/g, '')
  if (residue !== '') {
    if (strict) throw new Error(`${where}：path 含不支持的命令或字符 ${JSON.stringify(residue)}`)
    ctx.warnings.push(`${where}：path 含不支持的命令或字符，已按 rect 处理`)
    return null
  }

  const paths: CustomGeometryInput['paths'][number][] = []
  let commands: GeomCommand[] = []
  let cx = 0
  let cy = 0
  let startX = 0
  let startY = 0
  let lastCubic: { x: number; y: number } | null = null
  let nextCubic: { x: number; y: number } | null = null
  let i = 0
  let cmd = ''
  const num = () => {
    const token = tokens[i++]
    const value = Number(token)
    if (token === undefined || !Number.isFinite(value)) throw new Error('路径命令缺少有效数值')
    return value
  }
  const pushMove = (x: number, y: number) => commands.push({ kind: 'moveTo', pt: { x, y } })
  const pushLine = (x: number, y: number) => commands.push({ kind: 'lnTo', pt: { x, y } })
  const pushCubic = (x1: number, y1: number, x2: number, y2: number, x: number, y: number) =>
    commands.push({ kind: 'cubicBezTo', pts: [{ x: x1, y: y1 }, { x: x2, y: y2 }, { x, y }] })
  const scalePt = (point: { x: number; y: number }) => ({
    x: Math.round(point.x * PATH_SCALE), y: Math.round(point.y * PATH_SCALE)
  })
  const flush = () => {
    if (commands.length === 0) return
    const scaled = commands.map((command): GeomCommand => {
      if (command.kind === 'moveTo' || command.kind === 'lnTo') return { kind: command.kind, pt: scalePt(command.pt) }
      if (command.kind === 'cubicBezTo') {
        return { kind: 'cubicBezTo', pts: [scalePt(command.pts[0]), scalePt(command.pts[1]), scalePt(command.pts[2])] }
      }
      return command
    })
    paths.push({ w: Math.round(viewBox[0] * PATH_SCALE), h: Math.round(viewBox[1] * PATH_SCALE), commands: scaled })
    commands = []
  }

  while (i < tokens.length) {
    const token = tokens[i]
    if (/^[A-Za-z]$/.test(token)) {
      cmd = token
      i++
      if (cmd === 'Z' || cmd === 'z') {
        commands.push({ kind: 'close' })
        cx = startX
        cy = startY
        lastCubic = null
        continue
      }
    }
    const rel = cmd === cmd.toLowerCase()
    const op = cmd.toUpperCase()
    nextCubic = null
    try {
      if (op === 'M') {
        const x = num()
        const y = num()
        cx = rel ? cx + x : x
        cy = rel ? cy + y : y
        pushMove(cx, cy)
        startX = cx
        startY = cy
        cmd = rel ? 'l' : 'L'
      } else if (op === 'L') {
        const x = num()
        const y = num()
        cx = rel ? cx + x : x
        cy = rel ? cy + y : y
        pushLine(cx, cy)
      } else if (op === 'H') {
        const x = num()
        cx = rel ? cx + x : x
        pushLine(cx, cy)
      } else if (op === 'V') {
        const y = num()
        cy = rel ? cy + y : y
        pushLine(cx, cy)
      } else if (op === 'C') {
        const x1 = num()
        const y1 = num()
        const x2 = num()
        const y2 = num()
        const x = num()
        const y = num()
        const p1 = rel ? { x: cx + x1, y: cy + y1 } : { x: x1, y: y1 }
        const p2 = rel ? { x: cx + x2, y: cy + y2 } : { x: x2, y: y2 }
        const point = rel ? { x: cx + x, y: cy + y } : { x, y }
        pushCubic(p1.x, p1.y, p2.x, p2.y, point.x, point.y)
        cx = point.x
        cy = point.y
        nextCubic = p2
      } else if (op === 'S') {
        const x2 = num()
        const y2 = num()
        const x = num()
        const y = num()
        const p1 = lastCubic ? { x: 2 * cx - lastCubic.x, y: 2 * cy - lastCubic.y } : { x: cx, y: cy }
        const p2 = rel ? { x: cx + x2, y: cy + y2 } : { x: x2, y: y2 }
        const point = rel ? { x: cx + x, y: cy + y } : { x, y }
        pushCubic(p1.x, p1.y, p2.x, p2.y, point.x, point.y)
        cx = point.x
        cy = point.y
        nextCubic = p2
      } else if (op === 'Q') {
        const x1 = num()
        const y1 = num()
        const x = num()
        const y = num()
        const q = rel ? { x: cx + x1, y: cy + y1 } : { x: x1, y: y1 }
        const point = rel ? { x: cx + x, y: cy + y } : { x, y }
        pushCubic(cx + (2 / 3) * (q.x - cx), cy + (2 / 3) * (q.y - cy),
          point.x + (2 / 3) * (q.x - point.x), point.y + (2 / 3) * (q.y - point.y), point.x, point.y)
        cx = point.x
        cy = point.y
      } else if (op === 'A') {
        const rx = num()
        const ry = num()
        const rotation = num()
        const large = num() !== 0
        const sweep = num() !== 0
        const x = num()
        const y = num()
        const point = rel ? { x: cx + x, y: cy + y } : { x, y }
        for (const segment of arcToCubics(cx, cy, rx, ry, rotation, large, sweep, point.x, point.y)) pushCubic(...segment)
        cx = point.x
        cy = point.y
      } else {
        throw new Error('路径必须以 M/m 开始，且只含支持的命令')
      }
      lastCubic = nextCubic
    } catch (error) {
      if (strict) throw new Error(`${where}：${(error as Error).message}`)
      ctx.warnings.push(`${where}：SVG 路径解析中断`)
      break
    }
  }
  if (strict && i < tokens.length) throw new Error(`${where}：path 未完整解析`)
  flush()
  if (paths.length === 0) {
    if (strict) throw new Error(`${where}：path 没有可绘制轮廓`)
    return null
  }
  if (strict && paths.some((entry) => entry.commands[0]?.kind !== 'moveTo')) {
    throw new Error(`${where}：每个轮廓都必须以 M/m 开始`)
  }
  return { paths }
}

export type CubicSegment = [number, number, number, number, number, number]

/** SVG endpoint-parameterized elliptical arc converted to cubic Bézier segments. */
export function arcToCubics(
  x1: number, y1: number, rxIn: number, ryIn: number, rotationDeg: number,
  large: boolean, sweep: boolean, x2: number, y2: number
): CubicSegment[] {
  if (x1 === x2 && y1 === y2) return []
  let rx = Math.abs(rxIn)
  let ry = Math.abs(ryIn)
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]]
  const phi = (rotationDeg * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lambda > 1) {
    const scale = Math.sqrt(lambda)
    rx *= scale
    ry *= scale
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const denominator = rx * rx * y1p * y1p + ry * ry * x1p * x1p
  const coefficient = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator))
  const cxp = (coefficient * rx * y1p) / ry
  const cyp = (-coefficient * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const angle = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
  const theta1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!sweep && delta > 0) delta -= 2 * Math.PI
  if (sweep && delta < 0) delta += 2 * Math.PI
  const count = Math.max(1, Math.ceil(Math.abs(delta) / (Math.PI / 2) - 1e-9))
  const step = delta / count
  const k = (4 / 3) * Math.tan(step / 4)
  const point = (t: number) => ({
    x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin,
    y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos
  })
  const derivative = (t: number) => ({
    x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin,
    y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos
  })
  const out: CubicSegment[] = []
  for (let n = 0; n < count; n++) {
    const a = theta1 + n * step
    const b = a + step
    const pa = point(a)
    const pb = n === count - 1 ? { x: x2, y: y2 } : point(b)
    const da = derivative(a)
    const db = derivative(b)
    out.push([pa.x + k * da.x, pa.y + k * da.y, pb.x - k * db.x, pb.y - k * db.y, pb.x, pb.y])
  }
  return out
}
