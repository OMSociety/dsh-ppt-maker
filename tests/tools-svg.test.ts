/**
 * ppt_svg 工具契约测试（SVG 页面轨）。
 * ppt_svg 的 compile 动作依赖 vendor/.venv，缺席时整组 skipped（CI 无 venv 不红）。
 */
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apply } from '../src/index.js'
import { toolHost } from './__fixtures__/schema-check.js'
import { probeVenv } from './__fixtures__/venv.js'

let cwd: string
let host: ReturnType<typeof toolHost>

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), 'ppt-svg-'))
  host = toolHost(cwd, 's-svg')
  apply(host.ctx)
  host.reveal()
})

afterEach(async () => {
  host.dispose()
  await rm(cwd, { recursive: true, force: true })
})

const SVG_DOC =
  '<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">' +
  '<rect width="960" height="540" fill="#0b1f3a"/>' +
  '<text x="80" y="120" font-size="40" fill="#ffffff">封面</text></svg>'

const venvReady = probeVenv().ready

describe.skipIf(!venvReady)('ppt_svg（需要 SVG 编译器环境）', () => {
  it('put 写源 + 挂 svg 页；compile 早检通过', async () => {
    await host.call('ppt_create', { dir: 'proj-svg' })
    const add = await host.call('ppt_edit', {
      dir: 'proj-svg',
      baseRevision: 0,
      ops: [{ op: 'add_page', page: 'pages/01.page', content: { pageType: 'svg', svgSource: { ref: 'media/svg/cover.svg' }, elements: [] } }]
    })
    expect(add.ok).toBe(true)
    const put = await host.call('ppt_svg', { dir: 'proj-svg', action: 'put', name: 'cover.svg', svg: SVG_DOC, page: 'pages/01.page', baseRevision: 1 })
    expect(put.ok).toBe(true)
    expect(put.ref).toBe('media/svg/cover.svg')
    await access(path.join(cwd, 'proj-svg', 'media', 'svg', 'cover.svg'))

    const compiled = await host.call('ppt_svg', { dir: 'proj-svg', action: 'compile', ref: 'media/svg/cover.svg' })
    expect(compiled.ok).toBe(true)
    expect(compiled.compiled).toBe(true)
  }, 180_000)
})

describe('ppt_svg（不依赖编译器环境）', () => {
  it('put 挂到非 svg 页 → 409', async () => {
    await host.call('ppt_create', { dir: 'proj-svg2' })
    await host.call('ppt_edit', {
      dir: 'proj-svg2',
      baseRevision: 0,
      ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }]
    })
    await expect(host.call('ppt_svg', { dir: 'proj-svg2', action: 'put', name: 'cover.svg', svg: SVG_DOC, page: 'pages/01.page', baseRevision: 1 }))
      .rejects.toMatchObject({ code: 'SvgSourceInvalid', status: 409 })
  })
})
