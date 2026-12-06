import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PipelineResult } from '../src/core/export-pipeline.js'

const mocks = vi.hoisted(() => ({ render: vi.fn(), fingerprint: vi.fn() }))
vi.mock('../src/core/export-pipeline.js', () => ({ renderPptxImages: mocks.render }))
vi.mock('../src/core/release/fingerprint.js', () => ({ computeProjectFingerprint: mocks.fingerprint }))
import { renderProjectPreviews } from '../src/core/preview.js'

let cwd: string
let project: string
let originalIndex: string
let cleanup: ReturnType<typeof vi.fn>
let pipeline: PipelineResult

beforeEach(async () => {
  vi.resetAllMocks()
  cwd = await mkdtemp(path.join(os.tmpdir(), 'ppt-preview-publication-'))
  project = path.join(cwd, 'project')
  await mkdir(path.join(project, '.previews'), { recursive: true })
  await writeFile(path.join(project, 'manifest.json'), JSON.stringify({ revision: 1 }))
  originalIndex = JSON.stringify({ revision: 1, fingerprint: 'fp1', generatedAt: 'existing', images: [{ page: 1, path: '.previews/page-01.png' }] })
  await writeFile(path.join(project, '.previews/index.json'), originalIndex)
  await writeFile(path.join(project, '.previews/page-01.png'), 'existing-image')
  const rendered = path.join(cwd, 'rendered.png')
  await writeFile(rendered, 'rendered-image')
  cleanup = vi.fn(async () => {})
  mocks.render.mockResolvedValue({ result: { images: [{ page: 2, index: 1, path: rendered, width: 100, height: 50 }], missingFonts: [] }, cleanup })
  mocks.fingerprint.mockResolvedValue('fp1')
  pipeline = { dir: project, revision: 1, fingerprint: 'fp1' } as PipelineResult
})
afterEach(async () => { await rm(cwd, { recursive: true, force: true }) })

describe('正式预览发布与取消', () => {
  it.each(['cancel', 'stale'] as const)('暂存完成后 %s 不替换图片或索引，清理暂存与转换资源', async mode => {
    const ac = new AbortController()
    mocks.fingerprint.mockImplementationOnce(async () => 'fp1')
      .mockImplementationOnce(async () => 'fp1')
      .mockImplementationOnce(async () => {
        expect((await readdir(path.join(project, '.previews'))).filter(file => file.endsWith('.tmp'))).toHaveLength(2)
        if (mode === 'cancel') ac.abort()
        return mode === 'stale' ? 'fp2' : 'fp1'
      })
    await expect(renderProjectPreviews(cwd, pipeline, new Uint8Array([1]), { pages: [2], signal: ac.signal }))
      .rejects.toMatchObject({ code: mode === 'cancel' ? 'PreviewCancelled' : 'StalePreview' })
    expect(await readFile(path.join(project, '.previews/index.json'), 'utf8')).toBe(originalIndex)
    expect(await readFile(path.join(project, '.previews/page-01.png'), 'utf8')).toBe('existing-image')
    expect((await readdir(path.join(project, '.previews'))).sort()).toEqual(['index.json', 'page-01.png'])
    expect(cleanup).toHaveBeenCalledOnce()
  })
  it('提交合并同指纹页索引且清理暂存，预先取消不启动转换', async () => {
    const result = await renderProjectPreviews(cwd, pipeline, new Uint8Array([1]), { pages: [2] })
    expect(result.preview.images.map(image => image.page)).toEqual([1, 2])
    expect(await readFile(path.join(project, '.previews/page-02.png'), 'utf8')).toBe('rendered-image')
    expect((await readdir(path.join(project, '.previews'))).some(file => file.endsWith('.tmp'))).toBe(false)
    expect(cleanup).toHaveBeenCalledOnce()
    const ac = new AbortController()
    ac.abort()
    await expect(renderProjectPreviews(cwd, pipeline, new Uint8Array([1]), { signal: ac.signal })).rejects.toMatchObject({ code: 'PreviewCancelled' })
    expect(mocks.render).toHaveBeenCalledOnce()
  })
})
