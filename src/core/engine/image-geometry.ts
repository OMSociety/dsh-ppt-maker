import { getSlidePartName, type SlideData } from '@office-kit/pptx'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { CustomGeometryInput } from './svg-path.js'

type XmlDocument = ReturnType<DOMParser['parseFromString']>
type XmlElement = ReturnType<XmlDocument['createElementNS']>

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const P = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const pending = new WeakMap<object, Map<number, CustomGeometryInput>>()

/** The engine writes picture geometry only for p:sp; retain p:pic and patch its spPr at save time. */
export function recordCustomImageGeometry(slide: object, shapeId: number, geometry: CustomGeometryInput): void {
  const geometries = pending.get(slide) ?? new Map<number, CustomGeometryInput>()
  geometries.set(shapeId, geometry)
  pending.set(slide, geometries)
}

function element(doc: XmlDocument, namespace: string, name: string): XmlElement {
  return doc.createElementNS(namespace, `${namespace === A ? 'a' : 'p'}:${name}`)
}

function appendPoint(doc: XmlDocument, parent: XmlElement, point: { x: number; y: number }): void {
  const node = element(doc, A, 'pt')
  node.setAttribute('x', String(Math.round(point.x)))
  node.setAttribute('y', String(Math.round(point.y)))
  parent.appendChild(node)
}

function customGeometryNode(doc: XmlDocument, geometry: CustomGeometryInput): XmlElement {
  if (geometry.paths.length === 0) throw new Error('custom cropShape 至少需要一个 path')
  const root = element(doc, A, 'custGeom')
  for (const name of ['avLst', 'gdLst', 'ahLst', 'cxnLst']) root.appendChild(element(doc, A, name))
  const rect = element(doc, A, 'rect')
  for (const name of ['l', 't', 'r', 'b']) rect.setAttribute(name, name)
  root.appendChild(rect)
  const list = element(doc, A, 'pathLst')
  root.appendChild(list)
  for (const path of geometry.paths) {
    if (!Number.isFinite(path.w) || !Number.isFinite(path.h) || path.w <= 0 || path.h <= 0) {
      throw new Error('custom cropShape 的 path 尺寸无效')
    }
    if (path.commands.length === 0 || path.commands[0]?.kind !== 'moveTo') {
      throw new Error('custom cropShape 的每个 path 必须以 moveTo 开始')
    }
    const node = element(doc, A, 'path')
    node.setAttribute('w', String(Math.round(path.w)))
    node.setAttribute('h', String(Math.round(path.h)))
    if (path.fill !== undefined && path.fill !== 'norm') node.setAttribute('fill', path.fill)
    if (path.stroke === false) node.setAttribute('stroke', '0')
    for (const command of path.commands) {
      const commandNode = element(doc, A, command.kind)
      if (command.kind === 'moveTo' || command.kind === 'lnTo') appendPoint(doc, commandNode, command.pt)
      if (command.kind === 'quadBezTo' || command.kind === 'cubicBezTo') {
        for (const point of command.pts) appendPoint(doc, commandNode, point)
      }
      if (command.kind === 'arcTo') {
        commandNode.setAttribute('wR', String(command.wR))
        commandNode.setAttribute('hR', String(command.hR))
        commandNode.setAttribute('stAng', String(command.stAng))
        commandNode.setAttribute('swAng', String(command.swAng))
      }
      node.appendChild(commandNode)
    }
    list.appendChild(node)
  }
  return root
}

export function applyCustomImageGeometry(slides: readonly SlideData[], bytes: Uint8Array): Uint8Array {
  const jobs = slides.flatMap(slide => {
    const geometries = pending.get(slide)
    return geometries?.size ? [{ part: getSlidePartName(slide).replace(/^\//, ''), geometries }] : []
  })
  if (jobs.length === 0) return bytes
  const files = unzipSync(bytes)
  for (const { part, geometries } of jobs) {
    const source = files[part]
    if (!source) throw new Error(`custom cropShape 找不到 ${part}`)
    const doc = new DOMParser().parseFromString(strFromU8(source), 'application/xml')
    const pictures = Array.from(doc.getElementsByTagNameNS(P, 'pic'))
    for (const [shapeId, geometry] of geometries) {
      const matches = pictures.filter((picture) => {
        const props = Array.from(picture.getElementsByTagNameNS(P, 'cNvPr'))
        return props.some((prop) => prop.getAttribute('id') === String(shapeId))
      })
      if (matches.length !== 1) throw new Error(`custom cropShape 在 ${part} 匹配到 ${matches.length} 个图片 id=${shapeId}`)
      const spPr = matches[0].getElementsByTagNameNS(P, 'spPr')[0]
      if (!spPr) throw new Error(`custom cropShape 的图片 id=${shapeId} 缺少 p:spPr`)
      const children = Array.from(spPr.childNodes)
      const old = children.find((node) => node.nodeType === 1 &&
        (node as XmlElement).namespaceURI === A && ['prstGeom', 'custGeom'].includes((node as XmlElement).localName ?? ''))
      const replacement = customGeometryNode(doc, geometry)
      if (old) spPr.replaceChild(replacement, old)
      else {
        const transform = children.find((node) => node.nodeType === 1 &&
          (node as XmlElement).namespaceURI === A && (node as XmlElement).localName === 'xfrm')
        if (transform) spPr.insertBefore(replacement, transform.nextSibling)
        else spPr.insertBefore(replacement, spPr.firstChild)
      }
    }
    files[part] = strToU8(new XMLSerializer().serializeToString(doc))
  }
  return zipSync(files as Zippable)
}
