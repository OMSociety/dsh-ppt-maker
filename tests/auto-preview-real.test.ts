import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAutoPreviewRenderer } from '../src/core/auto-preview.js'
import * as pipeline from '../src/core/export-pipeline.js'
import { readPreviewIndex, renderProjectPreviews } from '../src/core/preview.js'
import { createProject, editProject } from '../src/core/project/store.js'
import { decodePng } from './__fixtures__/png.js'

let cwd: string | undefined
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

afterEach(async () => {
  vi.restoreAllMocks()
  if (cwd) await rm(cwd, { recursive: true, force: true })
  cwd = undefined
})

async function fixture(pageCount: number) {
  cwd = await mkdtemp(path.join(tmpdir(), 'ppt-auto-preview-real-'))
  await createProject(cwd, { dir: 'deck', title: 'Anonymous preview geometry', size: [960, 540] })
  const result = await editProject(cwd, {
    dir: 'deck', baseRevision: 0,
    ops: Array.from({ length: pageCount }, (_, index) => ({
      op: 'add_page', page: `pages/${index + 1}.page`,
      content: { elements: [
        { elementId: 'rectangle', elementType: 'shape', shapeName: 'rect', bounds: [45 + index * 10, 60, 380, 420], fill: { type: 'solid', color: '#2456c4' } },
        { elementId: 'triangle', elementType: 'shape', shapeName: 'triangle', bounds: [535, 60 + index * 5, 380, 420], fill: { type: 'solid', color: '#c8102e' } },
      ] },
    })),
  })
  return { root: cwd, revision: result.revision }
}

async function evidence(name: string, value: unknown, images: Record<string, Uint8Array> = {}) {
  const output = process.env.PPT_AUTO_PREVIEW_OUT
  if (!output) return
  await mkdir(output, { recursive: true })
  await writeFile(path.join(output, `${name}.json`), JSON.stringify(value, null, 2) + '\n')
  for (const [file, bytes] of Object.entries(images)) await writeFile(path.join(output, `${name}-${file}.png`), bytes)
}

describe('自动预览真实 PPTX → PDF → PNG 管线', () => {
  it.each([3, 8])('%i 页匿名工程：指定末页与手动 96dpi 渲染逐像素一致', async pageCount => {
    const { root, revision } = await fixture(pageCount)
    const service = createAutoPreviewRenderer()
    try {
      const autoStart = performance.now()
      const auto = await service.render(root, 'deck', { page: pageCount, revision })
      const autoMs = performance.now() - autoStart
      expect(auto.preview.images.map(image => image.page)).toEqual([pageCount])
      const imagePath = path.join(root, 'deck', auto.preview.images[0].path)
      const autoPng = await readFile(imagePath)
      const manualStart = performance.now()
      const built = await pipeline.buildProjectDeck(root, 'deck')
      const manual = await renderProjectPreviews(root, built, await pipeline.saveRawProjectPptx(built), { pages: [pageCount], dpi: 96 })
      const manualMs = performance.now() - manualStart
      expect(manual.preview.fingerprint).toBe(auto.preview.fingerprint)
      expect(manual.preview.revision).toBe(auto.preview.revision)
      expect(manual.images.map(image => image.page)).toEqual([pageCount])
      const manualPng = await readFile(imagePath)
      const a = decodePng(autoPng)
      const b = decodePng(manualPng)
      expect([a.width, a.height]).toEqual([b.width, b.height])
      expect(a.width / a.height).toBeCloseTo(16 / 9, 2)
      expect(new Set(a.data).size).toBeGreaterThan(3)
      let differentPixels = 0
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data.subarray(i, i + 4).some((value, channel) => value !== b.data[i + channel])) differentPixels++
      }
      const report = { pageCount, page: pageCount, dpi: 96, autoMs, manualMs, width: a.width, height: a.height, differentPixels, autoSha256: sha256(autoPng), manualSha256: sha256(manualPng) }
      console.info('auto-preview-real', JSON.stringify(report))
      await evidence(`geometry-${pageCount}`, report, { auto: autoPng, manual: manualPng })
      expect(differentPixels).toBe(0)
    } finally { service.dispose() }
  }, 120_000)

  it('真实转换结束时取消或工程改动：排空转换但不发布过期图片及索引', async () => {
    const { root, revision } = await fixture(3)
    const service = createAutoPreviewRenderer()
    const render = pipeline.renderPptxImages
    const controller = new AbortController()
    let cleanupFinished!: () => void
    const cleaned = new Promise<void>(resolve => { cleanupFinished = resolve })
    const spy = vi.spyOn(pipeline, 'renderPptxImages')
    spy.mockImplementationOnce(async (...args) => {
      const rendered = await render(...args)
      controller.abort()
      return { ...rendered, cleanup: async () => { try { await rendered.cleanup() } finally { cleanupFinished() } } }
    })
    try {
      await expect(service.render(root, 'deck', { page: 1, revision, signal: controller.signal })).rejects.toMatchObject({ code: 'PreviewCancelled' })
      await cleaned
      expect(await readPreviewIndex(root, 'deck')).toBeNull()
      await expect(readFile(path.join(root, 'deck', '.previews', 'page-01.png'))).rejects.toMatchObject({ code: 'ENOENT' })

      spy.mockImplementationOnce(async (...args) => {
        const rendered = await render(...args)
        try {
          await editProject(root, { dir: 'deck', baseRevision: revision, ops: [{ op: 'update_element', page: 'pages/1.page', elementId: 'rectangle', patch: { fill: { type: 'solid', color: '#f2b705' } } }] })
          return rendered
        } catch (error) { await rendered.cleanup(); throw error }
      })
      await expect(service.render(root, 'deck', { page: 1, revision })).rejects.toMatchObject({ code: 'StalePreview' })
      expect(await readPreviewIndex(root, 'deck')).toBeNull()
      await expect(readFile(path.join(root, 'deck', '.previews', 'page-01.png'))).rejects.toMatchObject({ code: 'ENOENT' })
      expect(spy).toHaveBeenCalledTimes(2)
      await evidence('race', { actualConversions: spy.mock.calls.length, cancelled: 'PreviewCancelled', stale: 'StalePreview', cancelledCleanupFinished: true, publishedIndex: null, publishedImage: false })
    } finally { service.dispose() }
  }, 120_000)
})
