/** 规则质检对比度：无填充文本框回落到页面生效背景色。 */
import { describe, expect, it } from 'vitest'
import { addBlankSlide, addSlideTextBox, addSlideImage, createPresentation, emu, getSlides, getSlideShapes, setShapeParagraphs, setSlideBackground, setSlideBackgroundGradientFill, setShapeFill, setShapePreset, type Color } from '@office-kit/pptx'
import { reviewDeck } from '../src/core/review/index.js'

import { reviewSource } from '../src/core/review/source.js'

it('源质检按具体 run、命名样式与裁剪后的宽高比检查', async () => {
  const elements = [
    { elementType: 'text', elementId: 'rich', content: { text: '<span style="font-family:Arial">A</span> 中' } },
    { elementType: 'text', elementId: 'styled', content: { text: '中文', style: '$title' } },
    { elementType: 'image', elementId: 'square', fit: 'fill', bounds: [0, 0, 100, 100], crop: { right: 0.5 } },
    { elementType: 'image', elementId: 'stretch', fit: 'fill', bounds: [0, 0, 100, 100] }
  ]
  const issues = await reviewSource({ theme: { textStyles: { title: { fontFamily: 'Arial' } } } } as never,
    [{ elements }] as never, { loadMedia: async () => new Uint8Array(), imageSize: () => ({ width: 200, height: 100 }) })
  expect(issues.map(i => [i.page, i.elementId, i.severity])).toEqual([[1, 'rich', 'warning'], [1, 'stretch', 'warning']])
  expect(issues[1].description).toContain('50.0%')
})

const PT = 12700

function deckWith(background: Color, color: Color) {
  const pres = createPresentation({ size: '16:9' })
  const slide = addBlankSlide(pres)
  setSlideBackground(slide, background)
  const box = addSlideTextBox(slide, { x: emu(40 * PT), y: emu(40 * PT), w: emu(400 * PT), h: emu(60 * PT), text: '' })
  setShapeParagraphs(box, [{ runs: [{ text: '看得清吗', format: { size: 20, color } }] }])
  return pres
}

describe('reviewDeck 对比度', () => {
  it('页面渐变取保守背景范围', () => {
    const pres = deckWith('#FFFFFF', '#FFFFFF')
    setSlideBackgroundGradientFill(getSlides(pres)[0], { stops: [{ offset: 0, color: '#163C38' }, { offset: 1, color: '#32645D' }] })
    expect(reviewDeck(pres).issues.filter(i => i.category === 'contrast')).toEqual([])
  })

  it('自身半透明填充与复杂几何如实报告无法定量', () => {
    for (const variant of ['transparent', 'geometry', 'text-alpha']) {
      const pres = deckWith('#FFFFFF', '#FFFFFF')
      const shape = getSlideShapes(getSlides(pres)[0])[0]
      setShapeFill(shape, { color: '#163C38', ...(variant === 'transparent' ? { opacity: 0.4 } : {}) })
      if (variant === 'geometry') setShapePreset(shape, 'ellipse')
      if (variant === 'text-alpha') setShapeParagraphs(shape, [{ runs: [{ text: 'Alpha', format: { color: '#FFFFFF', colorTransforms: [{ kind: 'alpha', value: 0.2 }] } }] }])
      expect(reviewDeck(pres).issues.find(i => i.category === 'contrast')?.description, variant).toContain('无法定量')
    }
  })

  it('图片位于文字背景时不能当作页面纯色', () => {
    const pres = createPresentation({ size: '16:9' })
    const slide = addBlankSlide(pres)
    setSlideBackground(slide, '#FFFFFF')
    addSlideImage(slide, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'), { x: emu(0), y: emu(0), w: emu(500 * PT), h: emu(100 * PT), format: 'png' })
    const box = addSlideTextBox(slide, { x: emu(40 * PT), y: emu(20 * PT), w: emu(400 * PT), h: emu(60 * PT), text: 'Image background' })
    setShapeParagraphs(box, [{ runs: [{ text: 'Image background', format: { color: '#000000' } }] }])
    expect(reviewDeck(pres).issues.find(i => i.category === 'contrast')?.description).toContain('无法定量')
  })

  it('无填充文本框与页面背景对比不足 → contrast 警告', () => {
    const issues = reviewDeck(deckWith('#FFFFFF', '#EEEEEE')).issues.filter((i) => i.category === 'contrast')
    expect(issues).toHaveLength(1)
  })

  it('无填充文本框与页面背景对比充足 → 无警告', () => {
    const issues = reviewDeck(deckWith('#FFFFFF', '#111111')).issues.filter((i) => i.category === 'contrast')
    expect(issues).toEqual([])
  })
})
