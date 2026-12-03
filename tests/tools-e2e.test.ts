/**
 * e2e stub：假宿主 ctx（tools/sessions/skills/webServer/connection + logger + effect），
 * 跑全链 create → edit×3（合并窗内）→ undo → redo，外加 ppt_themes 与错误路径。
 */
import { access, mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { getShapeXmlString, getSlideShapes, getSlides, loadPresentation } from '@office-kit/pptx'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, name as pluginName, inject } from '../src/index.js'
import type { ToolDef } from '../src/tools/shared.js'
import { readPreviewImage, readPreviewIndex } from '../src/core/preview.js'
import { neverReturnedFields, resultViolations } from './__fixtures__/schema-check.js'

interface ToolResult {
  ok: boolean
  [key: string]: unknown
}

let cwd: string
let defs: Map<string, ToolDef>

function makeCtx(cwdDir: string) {
  defs = new Map()
  const skillDefs: unknown[] = []
  const handlers = new Map<string, Array<(...args: never[]) => void>>()
  const fire = (event: string, ...args: never[]) => {
    for (const h of handlers.get(event) ?? []) h(...args)
  }
  return {
    skillDefs,
    fire,
    ctx: {
      tools: {
        register(def: ToolDef) {
          defs.set(def.name, def)
          return () => defs.delete(def.name)
        }
      },
      sessions: {
        get: (id: string) => (id === 's-e2e' ? { header: { cwd: cwdDir } } : undefined)
      },
      skills: {
        register: (def: unknown) => {
          skillDefs.push(def)
          return () => {}
        }
      },
      logger: { warn: () => {} },
      on: (event: string, handler: (...args: never[]) => void) => {
        const list = handlers.get(event) ?? []
        list.push(handler)
        handlers.set(event, list)
        return () => {
          const i = (handlers.get(event) ?? []).indexOf(handler)
          if (i >= 0) handlers.get(event)!.splice(i, 1)
        }
      },
      // 假宿主不跑 teardown：注销路径由 tests/lazy-tools.test.ts 覆盖。
      effect: (fn: () => void | (() => void)) => {
        fn()
      }
    }
  }
}

/** 模拟宿主广播：技能 invoke 成功的 tools/result → 触发懒展开。 */
function revealTools(fire: (event: string, ...args: never[]) => void): void {
  fire('tools/result', { name: 'skill', arguments: { name: 'ppt-maker' } } as never, { isError: false } as never)
}

const exec = { agent: { session: { id: 's-e2e' } } }

/** 本文件里每次真实调用的返回值都按该工具的 output.schema 做值级校验。 */
async function call(tool: string, args: Record<string, unknown>): Promise<ToolResult> {
  const def = defs.get(tool)
  expect(def, `工具 ${tool} 已注册`).toBeDefined()
  const result = (await def!.execute(args, exec)) as ToolResult
  const schema = (def as { output?: { schema?: unknown } }).output?.schema
  expect(resultViolations(result, schema), `${tool} 返回值与 output.schema 不符`).toEqual([])
  return result
}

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
})

afterEach(async () => {
  await rm(cwd, { recursive: true, force: true })
})

describe('宿主入口', () => {
  it('inject 声明工具、会话、技能、路由与统一认证服务（llm/attachments 懒取）', () => {
    // llm / attachments 一旦进 inject：Cordis 对注入但缺席的服务把 apply() 静默
    // 挂起——实测症状为技能注册成功而全部 ppt_* 工具消失（P0 事故，见 CHANGELOG）。
    expect(inject).toEqual(['tools', 'sessions', 'skills', 'webServer', 'connection'])
    expect(inject).not.toContain('llm')
    expect(inject).not.toContain('attachments')
    expect(pluginName).toBe('dsh-ppt-maker')
  })

  it('webServer 路由使用 connection.requestRejection 做统一访问检查', async () => {
    const { ctx } = makeCtx(cwd)
    let handler: ((req: unknown, res: unknown) => Promise<void>) | undefined
    const requestRejection = vi.fn(() => 401 as const)
    apply({
      ...ctx,
      connection: { requestRejection },
      webServer: {
        register: (spec: { kind: 'prefix'; path: string; handler: typeof handler }) => {
          handler = spec.handler
          return () => {}
        },
      },
    })
    await vi.waitFor(() => expect(handler).toBeTypeOf('function'))

    const req = {
      method: 'GET',
      url: '/ppt-maker/api/state?sessionId=s-e2e',
      headers: { host: '127.0.0.1:17507' },
      on: vi.fn(),
    }
    const res = { statusCode: 200, end: vi.fn(), writeHead: vi.fn() }
    await handler!(req, res)
    expect(requestRejection).toHaveBeenCalledWith(req)
    expect(res.statusCode).toBe(401)
    expect(res.end).toHaveBeenCalledOnce()
    expect(req.on).not.toHaveBeenCalled()
  })

  it('新宿主无 requestRejection：非 owner 的 Peer 回 403，不进入业务', async () => {
    const { ctx } = makeCtx(cwd)
    let handler: ((req: unknown, res: unknown, peer?: unknown) => Promise<void>) | undefined
    apply({
      ...ctx,
      connection: {},
      webServer: {
        register: (spec: { kind: 'prefix'; path: string; handler: typeof handler }) => {
          handler = spec.handler
          return () => {}
        },
      },
    })
    await vi.waitFor(() => expect(handler).toBeTypeOf('function'))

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
      await handler!(req, res, peer)
      expect(res.statusCode === 403 || res.writeHead.mock.calls[0]?.[0] === 403).toBe(true)
      expect(req.on).not.toHaveBeenCalled()
    }
  })

  it('ctx.get 在场或缺席都不影响注册（llm/attachments 走调用时懒取）', () => {
    // 带 get 的宿主：llm/attachments 在注册期与展开后执行前都不得被读
    // （getter 必须懒）；sessions 的读是懒展开扫描的合法行为，不在此限。
    const getNames: string[] = []
    const withGet = makeCtx(cwd)
    const ctxWithGet = {
      ...withGet.ctx,
      get: (name: string) => {
        getNames.push(name)
        return { sentinel: true }
      }
    }
    apply(ctxWithGet)
    expect(defs.size).toBe(0)
    revealTools(withGet.fire)
    expect(defs.size).toBe(12)
    expect(getNames.filter((n) => n === 'llm' || n === 'attachments')).toEqual([])
    // 无 get 的宿主（默认 makeCtx）：同样必须全量注册，不抛。
    const plain = makeCtx(cwd)
    apply(plain.ctx)
    revealTools(plain.fire)
    expect(defs.size).toBe(12)
  })

  it('apply 常驻只注册 1 个技能；invoke ppt-maker 技能成功后懒展开 12 个工具', () => {
    const { ctx, skillDefs, fire } = makeCtx(cwd)
    apply(ctx)
    expect(skillDefs).toHaveLength(1)
    expect((skillDefs[0] as { name?: string }).name).toBe('ppt-maker')
    // 懒展开：技能未 invoke 时工具不进表
    expect(defs.size).toBe(0)
    // 别的技能被 invoke 不触发
    fire('tools/result', { name: 'skill', arguments: { name: 'fishpai' } } as never, { isError: false } as never)
    expect(defs.size).toBe(0)
    // 技能 invoke 失败不触发
    fire('tools/result', { name: 'skill', arguments: { name: 'ppt-maker' } } as never, { isError: true } as never)
    expect(defs.size).toBe(0)
    // 成功 invoke → 整组进场（幂等：再触发不重复注册）
    revealTools(fire)
    revealTools(fire)
    expect([...defs.keys()].sort()).toEqual([
      'ppt_check',
      'ppt_create',
      'ppt_edit',
      'ppt_export',
      'ppt_import',
      'ppt_open',
      'ppt_patch',
      'ppt_redo',
      'ppt_render',
      'ppt_svg',
      'ppt_themes',
      'ppt_undo'
    ])
  })
})

describe('ppt_* 工具全链（e2e stub）', () => {
  it('create → edit×3 → undo → redo', { timeout: 60000 }, async () => {
    const { ctx, fire } = makeCtx(cwd)
    apply(ctx)
    revealTools(fire)

    // themes：仓库内自带设计系统
    const themes = await call('ppt_themes', {})
    expect(themes.ok).toBe(true)
    expect((themes.themes as unknown[]).length).toBeGreaterThan(0)
    const family = (themes.themes as Array<{ designSystem: string }>)[0].designSystem
    const filtered = await call('ppt_themes', { designSystem: family })
    expect((filtered.themes as Array<{ designSystem: string }>).every((t) => t.designSystem === family)).toBe(true)

    // create
    const created = await call('ppt_create', { dir: 'deck', title: 'E2E 演示', designSystem: family })
    expect(created.ok).toBe(true)
    expect((created.manifest as { revision: number }).revision).toBe(0)
    expect(await fileExists('deck/deck.pptd')).toBe(true)
    expect(await fileExists('deck/.history/r0000/meta.json')).toBe(true)

    // edit ×3（同会话 30s 合并窗内：第二次起合并，revision 保持 1）
    const e1 = await call('ppt_edit', {
      dir: 'deck',
      baseRevision: 0,
      ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }]
    })
    expect(e1).toMatchObject({ ok: true, revision: 1 })
    expect(e1.warnings).toEqual([])
    const e2 = await call('ppt_edit', {
      dir: 'deck',
      baseRevision: 1,
      ops: [{ op: 'add_element', page: 'pages/01.page', element: { elementType: 'text', elementId: 't1', bounds: [0, 0, 100, 50], content: { text: 'hi' } } }]
    })
    expect(e2).toMatchObject({ ok: true, revision: 2, merged: true })
    const e3 = await call('ppt_edit', {
      dir: 'deck',
      baseRevision: 2,
      ops: [{ op: 'update_element', page: 'pages/01.page', elementId: 't1', patch: { content: { text: 'hello e2e' } } }]
    })
    expect(e3.ok).toBe(true)
    expect(await fileExists('deck/pages/01.page')).toBe(true)

    // baseRevision 过期 → 409
    const stale = await call('ppt_edit', { dir: 'deck', baseRevision: 0, ops: [{ op: 'add_page' }] })
    expect(stale).toMatchObject({ ok: false, error: { code: 'RevisionMismatch', status: 409 } })

    // undo：合并窗内的三次编辑视为一步 → 回锚点
    const undone = await call('ppt_undo', { dir: 'deck', baseRevision: 3, steps: 1 })
    expect(undone).toMatchObject({ ok: true, revision: 4 })
    expect((undone.undoneOps as string[]).length).toBe(3)
    expect(await fileExists('deck/pages/01.page')).toBe(false)

    // redo
    const redone = await call('ppt_redo', { dir: 'deck', baseRevision: 4, steps: 1 })
    expect(redone).toMatchObject({ ok: true, revision: 5 })
    expect((redone.redoneOps as string[]).length).toBe(3)
    expect(await fileExists('deck/pages/01.page')).toBe(true)

    // 导出前置门禁（v2）：未质检 → QaReportMissing 409
    const tooEarly = await call('ppt_export', { dir: 'deck', out: 'deck/out.pptx' })
    expect(tooEarly).toMatchObject({ ok: false, error: { code: 'QaReportMissing', status: 409 } })

    // 写入前校验的阻断项直接写进 message（模型只看得到摘要）
    const badFill = await call('ppt_edit', {
      dir: 'deck',
      baseRevision: redone.revision as number,
      ops: [{ op: 'add_element', page: 'pages/01.page', element: { elementType: 'shape', elementId: 'bad', shapeName: 'rect', bounds: [0, 0, 10, 10], fill: '#3366cc' } }]
    })
    expect(badFill).toMatchObject({ ok: false, error: { code: 'ValidationBlockers', status: 409 } })
    expect((badFill.error as { message: string }).message).toContain('#fill')

    // 只检部分页：摘要如实写出检了哪几页
    const checkDef = defs.get('ppt_check') as unknown as { output: { render: (a: unknown, r: unknown) => Array<{ text: string }> } }
    const partial = await call('ppt_check', { dir: 'deck', pages: [1] })
    expect(partial.pages).toEqual([1])
    expect(checkDef.output.render({}, partial)[0].text).toContain('仅检第 1 页')

    // check（规则质检：无 blocker → qaReport 落账 + 指纹绑定）
    const checked = await call('ppt_check', { dir: 'deck' })
    expect(checked.ok).toBe(true)
    expect(checked.pass).toBe(true)
    expect(checkDef.output.render({}, checked)[0].text).toContain('全页覆盖')

    // export（质检指纹匹配 → 产物落盘 + exportReport 落账 + postflight 通过）
    const exported = await call('ppt_export', { dir: 'deck', out: 'deck/out.pptx', pdf: 'deck/out.pdf' })
    expect(exported.ok).toBe(true)
    expect(await fileExists('deck/out.pptx')).toBe(true)
    expect(exported.preview).toMatchObject({ performed: true, images: [{ page: 1 }] })
    const current = await readPreviewIndex(cwd, 'deck')
    expect(current?.revision).toBe(exported.revision)
    expect((await readPreviewImage(cwd, 'deck', 1, current?.revision, current?.fingerprint))?.subarray(1, 4).toString()).toBe('PNG')
    // 同一次导出附带的 PDF：真实 PDF 字节
    expect((exported.pdf as { path: string }).path).toBe('deck/out.pdf')
    expect((await readFile(path.join(cwd, 'deck/out.pdf'))).subarray(0, 5).toString()).toBe('%PDF-')
    expect(await call('ppt_export', { dir: 'deck', out: 'deck/x.pptx', pdf: '../escape.pdf' })).toMatchObject({ ok: false, error: { code: 'PathOutsideCwd' } })
    expect((exported.check as { pass: boolean }).pass).toBe(true)
    expect(typeof exported.sha256).toBe('string')
    expect((exported.postflight as { ok: boolean; slides: number })).toMatchObject({ ok: true, slides: 1 })
    // 产物里真有编辑后的文字（不是只断言 ok）
    const outPres = await loadPresentation(await readFile(path.join(cwd, 'deck/out.pptx')))
    const outXml = getSlideShapes(getSlides(outPres)[0]).map((s) => getShapeXmlString(s)).join('\n')
    expect(outXml).toContain('<a:t>hello e2e</a:t>')
    // schema 声明的每个成功字段都真实返回（抓「schema 宣称有、实现不再返回」的漂移）
    const exportSchema = (defs.get('ppt_export') as { output: { schema: unknown } }).output.schema
    expect(neverReturnedFields(exportSchema, [exported]).filter((field) => field !== 'panelKey'), 'ppt_export schema 声明但未返回的字段').toEqual([])

    // 质检后又有改动 → 指纹 stale，导出被拒
    const afterEdit = await call('ppt_edit', {
      dir: 'deck',
      baseRevision: redone.revision as number,
      ops: [{ op: 'update_element', page: 'pages/01.page', elementId: 't1', patch: { content: { text: 'stale 测试' } } }]
    })
    expect(afterEdit.ok).toBe(true)
    expect(await readPreviewIndex(cwd, 'deck')).toBeNull()
    const staleExport = await call('ppt_export', { dir: 'deck', out: 'deck/out2.pptx' })
    expect(staleExport).toMatchObject({ ok: false, error: { code: 'StaleQaReport', status: 409 } })

    // skipCheck 可绕门禁（postflight 仍执行）
    const skipped = await call('ppt_export', { dir: 'deck', out: 'deck/out2.pptx', skipCheck: true })
    expect(skipped.ok).toBe(true)
    expect((skipped.check as { skipped: boolean }).skipped).toBe(true)
    expect((skipped.postflight as { ok: boolean }).ok).toBe(true)

    // render（最终 pptx → PNG 预览）
    const rendered = await call('ppt_render', { dir: 'deck' })
    expect(rendered.ok).toBe(true)
    const images = rendered.images as Array<{ page: number; path: string }>
    expect(images.length).toBe(1)
    expect(await fileExists(images[0].path)).toBe(true)
  })

  it('并发分页面渲染合并索引，指纹失效、索引篡改与预览故障分别处理', async () => {
    const { ctx, fire } = makeCtx(cwd)
    apply(ctx)
    revealTools(fire)
    await call('ppt_create', { dir: 'deck', open: false })
    await call('ppt_edit', { dir: 'deck', baseRevision: 0, ops: [{ op: 'add_page', page: 'pages/01.page' }, { op: 'add_page', page: 'pages/02.page' }] })
    const rendered = await Promise.all([1, 2].map(page => call('ppt_render', { dir: 'deck', pages: [page] })))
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
    const exported = await call('ppt_export', { dir: 'deck', out: 'published.pptx', skipCheck: true })
    expect(exported).toMatchObject({ ok: true, preview: { performed: false } })
    expect(await fileExists('published.pptx')).toBe(true)
    expect(JSON.stringify(defs.get('ppt_export')!.output.render({}, exported as never))).toContain('预览生成失败')
  })

  it('错误路径：缺会话 / 越界目录 / 工程不存在', async () => {
    const { ctx, fire } = makeCtx(cwd)
    apply(ctx)
    revealTools(fire)

    const noExec = (await defs.get('ppt_create')!.execute({ dir: 'x' }, {})) as ToolResult
    expect(noExec).toMatchObject({ ok: false, error: { code: 'SessionMissing' } })

    const unknownSession = (await defs.get('ppt_create')!.execute({ dir: 'x' }, { agent: { session: { id: 'ghost' } } })) as ToolResult
    expect(unknownSession).toMatchObject({ ok: false, error: { code: 'SessionCwdMissing' } })

    const outside = await call('ppt_create', { dir: '../outside' })
    expect(outside).toMatchObject({ ok: false, error: { code: 'PathOutsideCwd', status: 400 } })

    const missing = await call('ppt_undo', { dir: 'no-such-project', baseRevision: 0 })
    expect(missing).toMatchObject({ ok: false, error: { code: 'ProjectNotFound', status: 404 } })

    const badSteps = await call('ppt_undo', { dir: 'deck', baseRevision: 0, steps: 99 })
    expect(badSteps).toMatchObject({ ok: false, error: { code: 'InvalidSteps', status: 400 } })
  })
})
