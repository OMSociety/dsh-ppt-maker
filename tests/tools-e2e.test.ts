/**
 * e2e stub：假宿主 ctx（tools/sessions/skills/webServer + logger + effect），
 * 跑全链 create → edit×3（合并窗内）→ undo → redo，外加 ppt_themes 与错误路径。
 */
import { access, mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { getShapeXmlString, getSlideShapes, getSlides, loadPresentation } from '@office-kit/pptx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, name as pluginName, inject } from '../src/index.js'
import { readPreviewImage, readPreviewIndex } from '../src/core/preview.js'
import { neverReturnedFields, toolHost } from './__fixtures__/schema-check.js'

let cwd: string
let host: ReturnType<typeof toolHost>

async function fileExists(rel: string): Promise<boolean> {
  try {
    await access(path.join(cwd, rel))
    return true
  } catch {
    return false
  }
}

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), 'ppt-e2e-'))
  host = toolHost(cwd, 's-e2e')
})

afterEach(async () => {
  host.dispose()
  await rm(cwd, { recursive: true, force: true })
})

describe('宿主入口', () => {
  it('inject 声明工具、会话、技能与路由（llm/attachments 懒取）', () => {
    // llm / attachments 一旦进 inject：Cordis 对注入但缺席的服务把 apply() 静默
    // 挂起——实测症状为技能注册成功而全部 ppt_* 工具消失（P0 事故，见 CHANGELOG）。
    expect(inject).toEqual(['tools', 'agents', 'sessions', 'skills', 'webServer'])
    expect(pluginName).toBe('dsh-ppt-maker')
  })

  it('webServer 路由要求宿主认证，非 owner 的 Peer 回 403，不进入业务', async () => {
    const { ctx } = host
    type WebServer = NonNullable<Parameters<typeof apply>[0]['webServer']>
    const register = vi.fn<WebServer['register']>(() => () => {})
    apply({
      ...ctx,
      webServer: { register },
    })
    await vi.waitFor(() => expect(register).toHaveBeenCalledWith({
      kind: 'prefix', path: '/ppt-maker/api', auth: 'required', handler: expect.any(Function),
    }))
    const [{ handler }] = register.mock.calls[0]

    const mk = () => ({
      req: {
        method: 'GET',
        url: '/ppt-maker/api/state?sessionId=s-e2e',
        headers: { host: '127.0.0.1:17507' },
        on: vi.fn(),
      },
      res: { statusCode: 200, end: vi.fn(), writeHead: vi.fn(), setHeader: vi.fn() },
    })
    for (const peer of [undefined, { principal: { kind: 'guest' } }]) {
      const { req, res } = mk()
      await handler(req, res, peer)
      expect(res.writeHead).toHaveBeenCalledWith(403, expect.anything())
      expect(req.on).not.toHaveBeenCalled()
    }
  })

  it('加载技能和展开工具时都不读取可选的 AI 服务', () => {
    const get = vi.fn()
    apply({ ...host.ctx, get })
    expect(host.skills).toMatchObject([{ name: 'ppt-maker' }])
    expect(host.ctx.tools.getAll(host.agent)).toHaveLength(0)
    host.reveal()
    expect(host.ctx.tools.getAll(host.agent)).toHaveLength(12)
    expect(get).not.toHaveBeenCalled()
  })
})

describe('ppt_* 工具全链（e2e stub）', () => {
  it('create → edit×3 → undo → redo', { timeout: 60000 }, async () => {
    apply(host.ctx)
    host.reveal()

    // themes：仓库内自带设计系统
    const themes = await host.call('ppt_themes', {})
    expect(themes.ok).toBe(true)
    expect((themes.themes as unknown[]).length).toBeGreaterThan(0)
    const family = (themes.themes as Array<{ designSystem: string }>)[0].designSystem
    const filtered = await host.call('ppt_themes', { designSystem: family })
    expect((filtered.themes as Array<{ designSystem: string }>).every((t) => t.designSystem === family)).toBe(true)

    // create
    const created = await host.call('ppt_create', { dir: 'deck', designSystem: family })
    expect(created.ok).toBe(true)
    expect((created.manifest as { revision: number }).revision).toBe(0)
    expect(await fileExists('deck/deck.pptd')).toBe(true)
    expect(await fileExists('deck/.history/r0000/meta.json')).toBe(true)

    // edit ×3（同会话 30s 合并窗内：第二次起合并，revision 保持 1）
    const e1 = await host.call('ppt_edit', {
      dir: 'deck',
      baseRevision: 0,
      ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }]
    })
    expect(e1).toMatchObject({ ok: true, revision: 1 })
    expect(e1.warnings).toEqual([])
    const e2 = await host.call('ppt_edit', {
      dir: 'deck',
      baseRevision: 1,
      ops: [{ op: 'add_element', page: 'pages/01.page', element: { elementType: 'text', elementId: 't1', bounds: [0, 0, 100, 50], content: { text: 'hi' } } }]
    })
    expect(e2).toMatchObject({ ok: true, revision: 2, merged: true })
    const e3 = await host.call('ppt_edit', {
      dir: 'deck',
      baseRevision: 2,
      ops: [{ op: 'update_element', page: 'pages/01.page', elementId: 't1', patch: { content: { text: 'hello e2e' } } }]
    })
    expect(e3.ok).toBe(true)
    expect(await fileExists('deck/pages/01.page')).toBe(true)

    // baseRevision 过期 → 409
    await expect(host.call('ppt_edit', { dir: 'deck', baseRevision: 0, ops: [{ op: 'add_page' }] })).rejects.toMatchObject({
      code: 'RevisionMismatch', status: 409, detail: { expected: 3, actual: 0 },
      message: expect.stringMatching(/409 RevisionMismatch.*\n.*"expected":3.*"actual":0/)
    })

    // undo：合并窗内的三次编辑视为一步 → 回锚点
    const undone = await host.call('ppt_undo', { dir: 'deck', baseRevision: 3, steps: 1 })
    expect(undone).toMatchObject({ ok: true, revision: 4 })
    expect((undone.undoneOps as string[]).length).toBe(3)
    expect(await fileExists('deck/pages/01.page')).toBe(false)

    // redo
    const redone = await host.call('ppt_redo', { dir: 'deck', baseRevision: 4, steps: 1 })
    expect(redone).toMatchObject({ ok: true, revision: 5 })
    expect((redone.redoneOps as string[]).length).toBe(3)
    expect(await fileExists('deck/pages/01.page')).toBe(true)

    // 导出前置门禁（v2）：未质检 → QaReportMissing 409
    await expect(host.call('ppt_export', { dir: 'deck', out: 'deck/out.pptx' }))
      .rejects.toMatchObject({ code: 'QaReportMissing', status: 409 })

    // 写入前校验的阻断项直接写进 message（模型只看得到摘要）
    await expect(host.call('ppt_edit', {
      dir: 'deck',
      baseRevision: redone.revision as number,
      ops: [{ op: 'add_element', page: 'pages/01.page', element: { elementType: 'shape', elementId: 'bad', shapeName: 'rect', bounds: [0, 0, 10, 10], fill: '#3366cc' } }]
    })).rejects.toMatchObject({ code: 'ValidationBlockers', status: 409, message: expect.stringContaining('#fill') })

    // 只检部分页：摘要如实写出检了哪几页
    const checkDef = host.get('ppt_check') as unknown as { output: { render: (a: unknown, r: unknown) => Array<{ text: string }> } }
    const partial = await host.call('ppt_check', { dir: 'deck', pages: [1] })
    expect(partial.pages).toEqual([1])
    expect(checkDef.output.render({}, partial)[0].text).toContain('仅检第 1 页')

    // check（规则质检：无 blocker → qaReport 落账 + 指纹绑定）
    const checked = await host.call('ppt_check', { dir: 'deck' })
    expect(checked.ok).toBe(true)
    expect(checked.pass).toBe(true)
    expect(checkDef.output.render({}, checked)[0].text).toContain('全页覆盖')

    // export（质检指纹匹配 → 产物落盘 + exportReport 落账 + postflight 通过）
    const exported = await host.call('ppt_export', { dir: 'deck', out: 'deck/out.pptx', pdf: 'deck/out.pdf' })
    expect(exported.ok).toBe(true)
    expect(await fileExists('deck/out.pptx')).toBe(true)
    expect(exported.preview).toMatchObject({ performed: true, images: [{ page: 1 }] })
    const current = await readPreviewIndex(cwd, 'deck')
    expect(current?.revision).toBe(exported.revision)
    expect((await readPreviewImage(cwd, 'deck', 1, current?.revision, current?.fingerprint))?.subarray(1, 4).toString()).toBe('PNG')
    // 同一次导出附带的 PDF：真实 PDF 字节
    expect((exported.pdf as { path: string }).path).toBe('deck/out.pdf')
    expect((await readFile(path.join(cwd, 'deck/out.pdf'))).subarray(0, 5).toString()).toBe('%PDF-')
    await expect(host.call('ppt_export', { dir: 'deck', out: 'deck/x.pptx', pdf: '../escape.pdf' }))
      .rejects.toMatchObject({ code: 'PathOutsideCwd' })
    expect((exported.check as { pass: boolean }).pass).toBe(true)
    expect(typeof exported.sha256).toBe('string')
    expect((exported.postflight as { ok: boolean; slides: number })).toMatchObject({ ok: true, slides: 1 })
    // 产物里真有编辑后的文字（不是只断言 ok）
    const outPres = await loadPresentation(await readFile(path.join(cwd, 'deck/out.pptx')))
    const outXml = getSlideShapes(getSlides(outPres)[0]).map((s) => getShapeXmlString(s)).join('\n')
    expect(outXml).toContain('<a:t>hello e2e</a:t>')
    // schema 声明的每个成功字段都真实返回（抓「schema 宣称有、实现不再返回」的漂移）
    const exportSchema = (host.get('ppt_export') as { output: { schema: unknown } }).output.schema
    expect(neverReturnedFields(exportSchema, [exported]).filter((field) => field !== 'panelKey'), 'ppt_export schema 声明但未返回的字段').toEqual([])

    // 质检后又有改动 → 指纹 stale，导出被拒
    const afterEdit = await host.call('ppt_edit', {
      dir: 'deck',
      baseRevision: redone.revision as number,
      ops: [{ op: 'update_element', page: 'pages/01.page', elementId: 't1', patch: { content: { text: 'stale 测试' } } }]
    })
    expect(afterEdit.ok).toBe(true)
    expect(await readPreviewIndex(cwd, 'deck')).toBeNull()
    await expect(host.call('ppt_export', { dir: 'deck', out: 'deck/out2.pptx' }))
      .rejects.toMatchObject({ code: 'StaleQaReport', status: 409 })

    // skipCheck 可绕门禁（postflight 仍执行）
    const skipped = await host.call('ppt_export', { dir: 'deck', out: 'deck/out2.pptx', skipCheck: true })
    expect(skipped.ok).toBe(true)
    expect((skipped.check as { skipped: boolean }).skipped).toBe(true)
    expect((skipped.postflight as { ok: boolean }).ok).toBe(true)

    // render（最终 pptx → PNG 预览）
    const rendered = await host.call('ppt_render', { dir: 'deck' })
    expect(rendered.ok).toBe(true)
    const images = rendered.images as Array<{ page: number; path: string }>
    expect(images.length).toBe(1)
    expect(await fileExists(images[0].path)).toBe(true)
  })

  it('并发分页面渲染合并索引，指纹失效、索引篡改与预览故障分别处理', async () => {
    apply(host.ctx)
    host.reveal()
    await host.call('ppt_create', { dir: 'deck', open: false })
    await host.call('ppt_edit', { dir: 'deck', baseRevision: 0, ops: [{ op: 'add_page', page: 'pages/01.page' }, { op: 'add_page', page: 'pages/02.page' }] })
    const rendered = await Promise.all([1, 2].map(page => host.call('ppt_render', { dir: 'deck', pages: [page] })))
    expect(rendered.map(r => r.ok)).toEqual([true, true])
    const idx = await readPreviewIndex(cwd, 'deck')
    expect(idx?.images.map(i => i.page)).toEqual([1, 2])
    const file = path.join(cwd, 'deck/.previews/index.json')
    await writeFile(file, JSON.stringify({ ...idx, images: [{ page: 1, path: '../deck.pptd' }] }))
    expect(await readPreviewImage(cwd, 'deck', 1)).toBeNull()
    await writeFile(file, JSON.stringify(idx))
    // 工程内容外部保存，manifest.revision 保持不变。
    await writeFile(path.join(cwd, 'deck/pages/01.page'), '\n', { flag: 'a' })
    expect(await readPreviewIndex(cwd, 'deck')).toBeNull()
    const pageTarget = path.join(cwd, 'deck/.previews/page-01.png')
    await rm(pageTarget)
    await mkdir(pageTarget)
    const exported = await host.call('ppt_export', { dir: 'deck', out: 'published.pptx', skipCheck: true })
    expect(exported).toMatchObject({ ok: true, preview: { performed: false } })
    expect(await fileExists('published.pptx')).toBe(true)
    expect(JSON.stringify(host.get('ppt_export')!.output.render({}, exported as never))).toContain('预览生成失败')
  })

  it('错误路径：缺会话 / 越界目录 / 工程不存在', async () => {
    apply(host.ctx)
    host.reveal()

    await expect(host.get('ppt_create')!.execute({ dir: 'x' }, {})).rejects.toMatchObject({ code: 'SessionMissing' })
    await expect(host.get('ppt_create')!.execute({ dir: 'x' }, { agent: { session: { id: 'ghost' } } }))
      .rejects.toMatchObject({ code: 'SessionCwdMissing' })
    await expect(host.call('ppt_create', { dir: '../outside' })).rejects.toMatchObject({ code: 'PathOutsideCwd', status: 400 })
    await expect(host.call('ppt_undo', { dir: 'no-such-project', baseRevision: 0 }))
      .rejects.toMatchObject({ code: 'ProjectNotFound', status: 404 })
    await expect(host.call('ppt_undo', { dir: 'deck', baseRevision: 0, steps: 99 }))
      .rejects.toMatchObject({ code: 'InvalidSteps', status: 400 })
  })
})
