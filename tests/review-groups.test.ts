import { describe, expect, it } from 'vitest'
import type { PresentationData } from '@office-kit/pptx'
import { createOfficeKitEngine } from '../src/core/engine/officekit.js'
import type { Page, Presentation } from '../src/core/pptd/parse.js'
import { reviewDeck } from '../src/core/review/index.js'

const deck: Presentation = { profile: 'generate', size: [960, 540], pages: ['pages/01.page'] }
async function review(elements: Page['elements']) {
  const built = await createOfficeKitEngine().buildDeck({ deck, pages: [{ background: { type: 'solid', color: '#FAF1DC' }, elements }] }, {
    projectDir: '/tmp/review-groups', loadMedia: async () => { throw new Error('No media') }, warnings: []
  })
  return reviewDeck(built.native as PresentationData).issues
}
const ribbon: Page['elements'][number] = { elementType: 'shape', elementId: 'ribbon', shapeName: 'rect', bounds: [42, 462, 272, 38], fill: { type: 'gradient', stops: [{ position: 0, color: '#163C38' }, { position: 1, color: '#32645D' }] }, group: ['badge'] }
const text: Page['elements'][number] = { elementType: 'text', elementId: 'ribbon-text', bounds: [54, 468, 248, 26], content: { text: 'A coastal ride', fontSize: 14, color: '#FFFFFF' }, group: ['badge'] }

describe('reviewDeck grouped paint', () => {
  it('excludes ancestors while retaining sibling collisions', async () => {
    const overlaps = (await review([ribbon, text])).filter(i => i.category === 'overlap').map(i => i.elementId)
    expect(overlaps).toEqual(['ribbon / ribbon-text'])
  })
  it('uses the opaque gradient behind grouped text', async () => {
    expect((await review([ribbon, text])).filter(i => i.category === 'contrast')).toEqual([])
  })
  it('excludes all nested ancestors but reports cross-group collisions', async () => {
    const overlaps = (await review([
      { ...ribbon, group: ['outer', 'inner'] }, { ...text, group: ['outer', 'other'] }
    ])).filter(i => i.category === 'overlap').map(i => i.elementId)
    expect(overlaps).toContain('ribbon / ribbon-text')
    expect(overlaps?.some(id => id?.startsWith('outer /'))).toBe(false)
    expect(overlaps).not.toContain('inner / ribbon')
    expect(overlaps).not.toContain('other / ribbon-text')
  })
  it('reports unknown contrast for transparent gradient, pattern, and partial coverage', async () => {
    for (const background of [
      { ...ribbon, fill: { type: 'gradient', stops: [{ position: 0, color: '#163C3880' }, { position: 1, color: '#32645D' }] } },
      { ...ribbon, fill: { type: 'pattern', preset: 'ltDnDiag', foreground: '#163C38', background: '#FFFFFF' } },
      { ...ribbon, bounds: [42, 462, 140, 38] }
    ] as Page['elements']) {
      const issues = (await review([background, text])).filter(i => i.category === 'contrast')
      expect(issues).toHaveLength(1)
      expect(issues[0].description).toContain('无法定量')
    }
  })
  it('uses the closest preceding opaque fill and ignores shapes in front of text', async () => {
    const white = { ...ribbon, elementId: 'white', fill: { type: 'solid', color: '#FFFFFF' } } as Page['elements'][number]
    expect((await review([white, ribbon, text])).filter(i => i.category === 'contrast')).toEqual([])
    expect((await review([ribbon, white, text])).find(i => i.category === 'contrast')?.description).toContain('1.00')
    expect((await review([ribbon, text, white])).filter(i => i.category === 'contrast')).toEqual([])
  })
  it('keeps a gradient interior luminance crossing conservative', async () => {
    const issues = await review([
      { ...ribbon, fill: { type: 'gradient', stops: [{ position: 0, color: '#000000' }, { position: 1, color: '#FFFFFF' }] } },
      { ...text, content: { text: 'Mid gray', fontSize: 14, color: '#777777' } }
    ])
    expect(issues.find(i => i.category === 'contrast')?.description).toContain('1.00')
  })
  it('reports the worst gradient stop rather than its first color', async () => {
    const issues = await review([{ ...ribbon, fill: { type: 'gradient', stops: [{ position: 0, color: '#163C38' }, { position: 1, color: '#FFFFFF' }] } }, text])
    expect(issues.filter(i => i.category === 'contrast')[0]?.description).toContain('1.00')
  })
})
