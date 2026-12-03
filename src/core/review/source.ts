/** 无需渲染即可发现、且导出后难以补救的源工程问题。 */
import imageSize from 'image-size'
import { hasUsableFontFamily } from '../pptd/typography.js'
import type { Page, Presentation } from '../pptd/parse.js'
import { parseRichText } from '../engine/richtext.js'
import type { DeckBuildResult } from '../engine/types.js'
import type { ReviewIssue } from './index.js'

const asRecord = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}

export async function reviewSource(
  deck: Presentation,
  pages: Page[],
  options: { built?: DeckBuildResult; pages?: number[]; loadMedia: (src: string) => Promise<Uint8Array>; imageSize?: (bytes: Uint8Array) => { width?: number; height?: number } }

): Promise<ReviewIssue[]> {
  const selected = new Set(options.pages ?? pages.map((_, index) => index + 1))
  const issues: ReviewIssue[] = []
  const styles = asRecord(asRecord(deck.theme).textStyles)
  const body = asRecord(styles.body).fontFamily
  for (const [pageIndex, page] of pages.entries()) {
    if (!selected.has(pageIndex + 1) || options.built?.sourceReview?.restoredPages.includes(pageIndex + 1)) continue
    for (const raw of page.elements ?? []) {
      const element = asRecord(raw)
      const elementId = String(element.elementId ?? '')
      const content = asRecord(element.content)
      if (typeof content.text === 'string' && content.text.length > 0) {
        const key = typeof content.style === 'string' && content.style.startsWith('$') ? content.style.slice(1) : ''
        const inherited = content.fontFamily ?? asRecord(styles[key]).fontFamily ?? body
        const missing = !options.built?.sourceReview?.archiveHasBodyFont && !hasUsableFontFamily(inherited) && !hasUsableFontFamily(body) &&
          parseRichText(content.text).paragraphs.some(p => p.runs.some(run => run.text.trim() && !hasUsableFontFamily(run.style.fontFamily)))
        if (missing) {
          const inheritedUsable = hasUsableFontFamily(inherited)
          issues.push({
            page: pageIndex + 1, severity: 'warning', category: 'font', elementId,
            description: !inheritedUsable && inherited !== undefined
              ? 'fontFamily 没有可用字体名，构建将使用 latin=Calibri、ea=Microsoft YaHei 兜底'
              : '文本没有可继承的 fontFamily，构建将为每个 run 写入 latin=Calibri、ea=Microsoft YaHei',
            suggestion: '建议为元素或对应主题样式显式声明 fontFamily；当前兜底可保证导出字体槽位完整。'
          })
        }
      }
      if (element.elementType !== 'image' || element.fit !== 'fill') continue
      try {
        const bytes = await options.loadMedia(String(element.src ?? ''))
        const size = (options.imageSize ?? imageSize)(bytes)
        if (!size.width || !size.height) throw new Error('图片像素尺寸为空')
        const crop = asRecord(element.crop)
        const number = (key: string) => typeof crop[key] === 'number' ? crop[key] as number : 0
        const sourceWidth = size.width * (1 - number('left') - number('right'))
        const sourceHeight = size.height * (1 - number('top') - number('bottom'))
        const bounds = Array.isArray(element.bounds) ? element.bounds : []
        const boxWidth = Number(bounds[2])
        const boxHeight = Number(bounds[3])
        if (!(sourceWidth > 0 && sourceHeight > 0 && boxWidth > 0 && boxHeight > 0)) continue
        const sourceRatio = sourceWidth / sourceHeight
        const boxRatio = boxWidth / boxHeight
        const scale = boxRatio / sourceRatio
        if (scale >= 0.99 && scale <= 1.01) continue
        const distortion = Math.abs(scale - 1) * 100
        issues.push({
          page: pageIndex + 1, severity: 'warning', category: 'image', elementId,
          description: `fill 将可见图片从宽高比 ${sourceRatio.toFixed(2)} 拉至 ${boxRatio.toFixed(2)}，变形约 ${distortion.toFixed(1)}%`,
          suggestion: '若这是刻意的艺术拉伸可保留；否则改用 cover 等比裁切或 contain 完整留白。'
        })
      } catch (error) {
        issues.push({
          page: pageIndex + 1, severity: 'warning', category: 'image', elementId,
          description: `无法读取图片尺寸，未判断 fill 是否拉伸：${(error as Error).message}`,
          suggestion: '使用可识别尺寸的 PNG/JPEG/WebP 等图片，或改为 cover/contain。'
        })
      }
    }
  }
  return issues
}
