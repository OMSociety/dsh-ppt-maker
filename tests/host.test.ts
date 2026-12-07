/**
 * 宿主路由测试：
 *  - requestRejection 401/403 在会话解析与请求体读取前短路，通过后正常处理
 *  - sameOrigin 各分支（cross-site / 非环路 Host / Origin:null / Origin 不匹配 / 环路好）
 *  - 413 请求体超限（MAX_BODY 8MB 流式）
 *  - 415 写方法未带 application/json
 *  - 409 RevisionMismatch 经 ProjectError.status 归一映射
 *  - /edit op 应用与 revision 推进
 *  - undo/redo 游标
 *  - /media/upload 白名单 + 5MB 上限
 *  - /export 两种口径：默认回 pptx 二进制流；`save:true` 落到工程目录 export/ 并回相对路径
 *  - openRequest TTL 60s
 *
 * 用 vitest（沿用 tests/ 口径）；core 直接用 src/core 的真实实现，没有替身。
 */
import { createServer, request, type Server } from 'node:http'
import { mkdtemp, rm, mkdir, writeFile, readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestHttp } from './__fixtures__/http.js'

import * as sessionStore from '../plugin/host/store.mjs'
import { API_PREFIX, createApiHandler, MAX_ASSET_BYTES, sameOrigin } from '../plugin/host/routes.mjs'
import {
  createProject,
  editProject,
  listProjectHistory,
  loadProject,
  ProjectError,
  projectUndoState,
  readHistorySnapshot,
  redoProject,
  restoreProject,
  undoProject,
  writeQaReport,
} from '../src/core/project/store.js'
import { checkProject } from '../src/core/export-pipeline.js'
import { computeProjectFingerprint } from '../src/core/release/fingerprint.js'
import { releaseProject } from '../src/core/release/release.js'
import { setHistoryPolicy, DEFAULT_HISTORY_LIMIT, DEFAULT_MERGE_WINDOW_MS } from '../src/core/project/history.js'

import { readPreviewIndex, readPreviewImage } from '../src/core/preview.js'
import { createAutoPreviewRenderer } from '../src/core/auto-preview.js'

let autoPreview: ReturnType<typeof createAutoPreviewRenderer>

const core = {
  readPreviewIndex, readPreviewImage,
  renderPreview: (...args: Parameters<ReturnType<typeof createAutoPreviewRenderer>['render']>) => autoPreview.render(...args),
  loadProject,
  editProject,
  undoProject,
  redoProject,
  projectUndoState,
  listProjectHistory,
  readHistorySnapshot,
  restoreProject,
  releaseProject,
  checkProject,
  writeQaReport,
  computeProjectFingerprint,
  ProjectError,
}

// vite-node 的类型解析会投诉 .mjs；保持 plain JS 风格。

const SESSION = 's-test'
let cwd: string
let home: string
let server: Server | null = null
let port = 0

beforeEach(async () => {
  autoPreview = createAutoPreviewRenderer()
  home = await mkdtemp(path.join(tmpdir(), 'ppt-host-home-'))
  vi.stubEnv('DSH_HOME', home) // store.mjs 持久化的落点——不能碰真实 ~/.dsh
  sessionStore.__clearAllSessionsForTest()
})

interface Capture {
  status: number | undefined
  headers: Record<string, string>
  body: Buffer
}

/** Spawn a real HTTP server wrapping the routes handler, so 415 / 413 / 409 等都能过真
 * 浏览器侧的语义。 */
type ApiDeps = NonNullable<Parameters<typeof createApiHandler>[0]>

async function startServer(deps: Partial<ApiDeps> = {}) {
  // 同一用例里换桩重启时，先关掉上一个监听器，避免句柄泄漏。
  await stopServer()
  const handler = createApiHandler({
    resolveCwd: deps.resolveCwd ?? (() => cwd),
    requestRejection: deps.requestRejection ?? (() => undefined),
    core,
    log: (m: string) => console.error('[route]', m),
    ...deps,
  })
  server = createServer((req, res) => {
    // 只让 /ppt-maker/api/* 才进 handler，其余 404
    if (!String(req.url || '').startsWith(API_PREFIX)) {
      res.writeHead(404); res.end('nope'); return
    }
    void handler(req, res)
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', () => resolve()))
  const addr = server!.address()
  if (!addr || typeof addr === 'string') throw new Error('no addr')
  port = addr.port
}

async function stopServer() {
  if (!server) return
  await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = null
}

async function api(pathname: string, init?: { method?: string; headers?: Record<string, string>; body?: unknown }) {
  const method = init?.method ?? 'GET'
  const headers: Record<string, string> = { host: `127.0.0.1:${port}`, ...(init?.headers ?? {}) }
  return requestHttp(`http://127.0.0.1:${port}${pathname}`, {
    method,
    headers,
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

async function apiJson(pathname: string, init?: { method?: string; headers?: Record<string, string>; body?: unknown }) {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...(init?.headers ?? {}) }
  const res = await api(pathname, { ...init, headers })
  let json: unknown = null
  try {
    json = JSON.parse(res.body.toString('utf8'))
  } catch { /* keep as null */ }
  return { ...res, json: json as Record<string, unknown> | null }
}

/** 用冻结的项目 store 现造一个工程（返回 {key, dir} 并登记到 per-session store 里）。 */
async function seedProject(dir = 'proj') {
  const result = await createProject(cwd, { dir, sessionId: SESSION })
  const { key } = sessionStore.registerProject(SESSION, cwd, dir)
  return { key, dir, revision: result.manifest.revision }
}

beforeEach(async () => {
  cwd = await mkdtemp(path.join(tmpdir(), 'ppt-host-'))
  // 合并窗口收窄到 0：否则同 sessionId 内 30s 的连续 edit 会被合并成一个 snapshot，
  // 这不是我们要验证的「revision 推进」语义。
  setHistoryPolicy({ limit: DEFAULT_HISTORY_LIMIT, mergeWindowMs: 0 })
})

afterEach(async () => {
  autoPreview.dispose()
  setHistoryPolicy({ limit: DEFAULT_HISTORY_LIMIT, mergeWindowMs: DEFAULT_MERGE_WINDOW_MS })
  await stopServer()
  const anySS = sessionStore as unknown as { sessions?: Map<string, unknown> }
  if (anySS.sessions instanceof Map) anySS.sessions.clear()
  vi.unstubAllEnvs()
  await rm(cwd, { recursive: true, force: true })
  if (home) await rm(home, { recursive: true, force: true })
})

// ── sameOrigin 栅栏 ─────────────────────────────────────────────────

describe('sameOrigin', () => {
  it('Host 必须存在且可解析；绑定地址（环路或局域网 IP）由宿主 webServer 决定', () => {
    expect(sameOrigin({ headers: { host: '127.0.0.1:3080' } } as never)).toBe(true)
    expect(sameOrigin({ headers: { host: 'LOCALHOST:3080' } } as never)).toBe(true)
    expect(sameOrigin({ headers: { host: '[::1]:3080' } } as never)).toBe(true)
    expect(sameOrigin({ headers: { host: '127.0.0.1.' } } as never)).toBe(true)   // 尾随点归一
    expect(sameOrigin({ headers: { host: '2130706433' } } as never)).toBe(true)   // 十进制 IPv4
    expect(sameOrigin({ headers: { host: '127.0.0.2:3080' } } as never)).toBe(true) // 整段 127/8
    expect(sameOrigin({ headers: { host: '192.168.1.5:16750' } } as never)).toBe(true)
    expect(sameOrigin({ headers: { host: '192.168.1.5:16750', origin: 'http://192.168.1.5:16750' } } as never)).toBe(true)
    expect(sameOrigin({ headers: { host: '192.168.1.5:16750', origin: 'http://evil.example:16750' } } as never)).toBe(false)
    expect(sameOrigin({ headers: { host: 'bad host' } } as never)).toBe(false)
    expect(sameOrigin({ headers: {} } as never)).toBe(false)
  })
  it('sec-fetch-site: cross-site 必须拒', () => {
    expect(sameOrigin({ headers: { host: '127.0.0.1:1', 'sec-fetch-site': 'cross-site' } } as never)).toBe(false)
    expect(sameOrigin({ headers: { host: '127.0.0.1:1', 'sec-fetch-site': 'Cross-Site' } } as never)).toBe(false)
  })
  it('Origin 缺失视为同源；Origin:null 一律拒；Origin.host 必须与 Host.host 同', () => {
    expect(sameOrigin({ headers: { host: '127.0.0.1:3080' } } as never)).toBe(true)
    expect(sameOrigin({ headers: { host: '127.0.0.1:3080', origin: 'null' } } as never)).toBe(false)
    expect(sameOrigin({ headers: { host: '127.0.0.1:3080', origin: 'http://127.0.0.1:3080' } } as never)).toBe(true)
    expect(sameOrigin({ headers: { host: '127.0.0.1:3080', origin: 'http://localhost:3080' } } as never)).toBe(false)
    expect(sameOrigin({ headers: { host: '127.0.0.1:3080', origin: 'not a url' } } as never)).toBe(false)
  })
})

// ── HTTP 层 ───────────────────────────────────────────────────────

describe('host 路由', () => {
  it.each([401, 403] as const)('统一访问检查返回 %i 时在解析与读请求体前结束', async (code) => {
    const resolveCwd = vi.fn(() => {
      throw new Error('认证拒绝时不得解析会话工作目录')
    })
    const handler = createApiHandler({
      resolveCwd,
      requestRejection: (req: { headers: Record<string, string> }) =>
        req.headers['x-test-rejection'] === 'yes' ? code : undefined,
      core,
    })
    const req = {
      method: 'POST',
      url: `${API_PREFIX}/edit`,
      headers: { host: '127.0.0.1:3080', 'x-test-rejection': 'yes' },
      on: vi.fn(() => {
        throw new Error('认证拒绝时不得订阅请求体')
      }),
    }
    const res = { statusCode: 200, end: vi.fn(), writeHead: vi.fn() }
    await handler(req as never, res as never)

    expect(res.statusCode).toBe(code)
    expect(res.end).toHaveBeenCalledOnce()
    expect(res.writeHead).not.toHaveBeenCalled()
    expect(resolveCwd).not.toHaveBeenCalled()
    expect(req.on).not.toHaveBeenCalled()
  })

  it('统一访问检查通过时正常处理 GET /state', async () => {
    const requestRejection = vi.fn(() => undefined)
    await startServer({ requestRejection })
    const r = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect(r.status).toBe(200)
    expect(r.json!.ok).toBe(true)
    expect(requestRejection).toHaveBeenCalledOnce()
  })

  it('跨站请求被 403 拦下', async () => {
    await startServer()
    const r = await api(`${API_PREFIX}/state?sessionId=${SESSION}`, {
      headers: { 'sec-fetch-site': 'cross-site' },
    })
    expect(r.status).toBe(403)
  })

  it('GET /state 缺 sessionId 回 400', async () => {
    await startServer()
    const r = await api(`${API_PREFIX}/state`)
    expect(r.status).toBe(400)
  })

  it('GET /state 在没注册工程时回空 projects 与 null activeKey', async () => {
    await startServer()
    const r = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect(r.status).toBe(200)
    expect(r.json!.ok).toBe(true)
    expect(r.json!.projects).toEqual([])
    expect(r.json!.activeKey).toBeNull()
    expect(r.json!.openRequests).toEqual([])
    expect(r.json!.manifest).toBeNull()
  })

  it('GET /state 带活动工程时回 canUndo/canRedo（工作台撤销重做按钮态）', async () => {
    await startServer()
    const { key } = await seedProject()
    sessionStore.setActive(SESSION, key)

    // 新工程 revision 0：不可撤销、不可重做
    let r = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    let manifest = r.json!.manifest as Record<string, unknown>
    expect(manifest.canUndo).toBe(false)
    expect(manifest.canRedo).toBe(false)

    // edit 一次后 revision 1：可撤销、不可重做
    await apiJson(`${API_PREFIX}/edit`, {
      method: 'POST',
      body: { sessionId: SESSION, key, baseRevision: 0, ops: [{ op: 'add_page', content: { elements: [] } }] },
    })
    r = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    manifest = r.json!.manifest as Record<string, unknown>
    expect(manifest.canUndo).toBe(true)
    expect(manifest.canRedo).toBe(false)

    // undo 后游标回到 0：不可撤销、可重做
    await apiJson(`${API_PREFIX}/undo`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 1 } })
    r = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    manifest = r.json!.manifest as Record<string, unknown>
    expect(manifest.canUndo).toBe(false)
    expect(manifest.canRedo).toBe(true)
  })

  it('GET /state 触发磁盘恢复：宿主重启后面板拿回上次打开的工程', async () => {
    await startServer()
    const { key } = await seedProject()
    // 模拟重启：进程内会话全清（磁盘 state.json 仍在临时 DSH_HOME 里）
    sessionStore.__clearAllSessionsForTest()

    const r = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect(r.status).toBe(200)
    expect(r.json!.activeKey).toBe(key)
    expect(r.json!.projects).toEqual([{ key, dir: 'proj', preview: null }])
    // manifest 也能正常加载（工程目录还在 cwd 临时区里）
    const manifest = r.json!.manifest as Record<string, unknown>
    expect(manifest).not.toHaveProperty('title')
    expect(manifest.revision).toBe(0)
  })

  it('历史格式错误通过 HTTP 返回定位与处理建议，当前工程保持原样', async () => {
    await startServer()
    const { key, dir } = await seedProject()
    await editProject(cwd, { dir, baseRevision: 0, ops: [{ op: 'add_page' }] })
    const snapshot = path.join(cwd, dir, '.history/r0000/deck.pptd')
    await writeFile(snapshot, `${await readFile(snapshot, 'utf8')}title: invalid\n`)
    const manifest = await readFile(path.join(cwd, dir, 'manifest.json'), 'utf8')
    const result = await apiJson(`${API_PREFIX}/undo`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 1 } })
    expect(result.status).toBe(409)
    expect(result.json!.code).toBe('ValidationBlockers')
    expect(result.json!.detail).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: '.history/r0000/deck.pptd#title' }),
    ]))
    expect(JSON.stringify(result.json)).toContain('仅移除')
    expect(JSON.stringify(result.json)).toContain('保留页面正文和图表标题')
    expect(await readFile(path.join(cwd, dir, 'manifest.json'), 'utf8')).toBe(manifest)
  })

  it('写方法没 content-type: application/json → 415', async () => {
    await startServer()
    await seedProject()
    const key = sessionStore.activeKey(SESSION)!
    const r = await api(`${API_PREFIX}/edit`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: { sessionId: SESSION, key, baseRevision: 0, ops: [] } as unknown,
    })
    expect(r.status).toBe(415)
  })

  it('请求体超过 MAX_BODY(8MB) → 413', async () => {
    await startServer()
    await seedProject()
    const key = sessionStore.activeKey(SESSION)!
    // 9MB 的 JSON 字符串（很长的 base64-like 字段）
    const big = { sessionId: SESSION, key, baseRevision: 0, ops: [], filler: 'x'.repeat(9 * 1024 * 1024) }
    const r = await api(`${API_PREFIX}/edit`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: big as unknown,
    })
    expect(r.status).toBe(413)
  }, 30_000)

  it('/edit 缺 baseRevision → 400；baseRevision 不是数字 → 400；baseRevision 不匹配 → 409 RevisionMismatch', async () => {
    await startServer()
    const { key } = await seedProject()

    let r = await apiJson(`${API_PREFIX}/edit`, { method: 'POST', body: { sessionId: SESSION, key, ops: [] } })
    expect(r.status).toBe(400)

    r = await apiJson(`${API_PREFIX}/edit`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 'junk', ops: [] } })
    expect(r.status).toBe(400)

    r = await apiJson(`${API_PREFIX}/edit`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 99, ops: [] } })
    expect(r.status).toBe(409)
  })

  it('/edit 应用 update_page（顶层浅合并）/ move_page / remove_element / remove_page', async () => {
    await startServer()
    const { key } = await seedProject()
    const edit = (baseRevision: number, ops: unknown[]) =>
      apiJson(`${API_PREFIX}/edit`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision, ops } })
    const pageOf = async (page: string) =>
      (await apiJson(`${API_PREFIX}/page?sessionId=${SESSION}&key=${key}&page=${page}`)).json!.page as Record<string, unknown>

    const r1 = await edit(0, [
      { op: 'add_page', page: 'pages/01.page', content: { notes: '旧备注', elements: [] } },
      { op: 'add_page', page: 'pages/02.page', content: { elements: [] } },
      { op: 'add_element', page: 'pages/01.page', element: { elementType: 'text', elementId: 'a', bounds: [0, 0, 100, 50], content: { text: '甲' } } },
      { op: 'add_element', page: 'pages/01.page', element: { elementType: 'text', elementId: 'b', bounds: [0, 60, 100, 50], content: { text: '乙' } } },
    ])
    expect(r1.json!.revision).toBe(1)

    // update_page：只覆盖顶层给出的键，elements 等未给出的键原样保留
    const r2 = await edit(1, [{ op: 'update_page', page: 'pages/01.page', patch: { notes: '新备注' } }])
    expect(r2.status).toBe(200)
    const p1 = await pageOf('pages/01.page')
    expect(p1.notes).toBe('新备注')
    expect((p1.elements as unknown[]).length).toBe(2)

    // move_page：把第 2 页移到最前
    const r3 = await edit(2, [{ op: 'move_page', page: 'pages/02.page', toIndex: 0 }])
    expect(r3.status).toBe(200)
    const state = await apiJson(`${API_PREFIX}/project?sessionId=${SESSION}&key=${key}`)
    expect((state.json!.deck as { pages: string[] }).pages).toEqual(['pages/02.page', 'pages/01.page'])

    // remove_element：只删指定元素
    const r4 = await edit(3, [{ op: 'remove_element', page: 'pages/01.page', elementId: 'a' }])
    expect(r4.status).toBe(200)
    expect(((await pageOf('pages/01.page')).elements as Array<{ elementId: string }>).map((e) => e.elementId)).toEqual(['b'])

    // remove_page：页从 deck.pages 消失，revision 继续推进
    const r5 = await edit(4, [{ op: 'remove_page', page: 'pages/02.page' }])
    expect(r5.status).toBe(200)
    expect(r5.json!.revision).toBe(5)
    const after = await apiJson(`${API_PREFIX}/project?sessionId=${SESSION}&key=${key}`)
    expect((after.json!.deck as { pages: string[] }).pages).toEqual(['pages/01.page'])

    // 删不存在的元素 → 400，不推进 revision
    const bad = await edit(5, [{ op: 'remove_element', page: 'pages/01.page', elementId: 'nope' }])
    expect(bad.status).toBe(400)
  })

  it('/edit 应用 add_page / add_element / update_element，revision 推进', async () => {
    await startServer()
    const { key } = await seedProject()

    const r1 = await apiJson(`${API_PREFIX}/edit`, {
      method: 'POST',
      body: {
        sessionId: SESSION,
        key,
        baseRevision: 0,
        ops: [
          { op: 'add_page', page: 'pages/01.page', content: { elements: [] } },
          { op: 'add_element', page: 'pages/01.page', element: { elementType: 'text', elementId: 't1', bounds: [0, 0, 100, 50], content: { text: '第一页标题' } } },
        ],
      },
    })
    expect(r1.status).toBe(200)
    expect(r1.json!.ok).toBe(true)
    expect(r1.json!.revision).toBe(1)
    expect((r1.json!.appliedOps as string[]).length).toBe(2)

    const r2 = await apiJson(`${API_PREFIX}/edit`, {
      method: 'POST',
      body: {
        sessionId: SESSION, key, baseRevision: 1,
        ops: [{ op: 'update_element', page: 'pages/01.page', elementId: 't1', patch: { content: { text: '改过的标题' } } }],
      },
    })
    expect(r2.status).toBe(200)
    expect(r2.json!.revision).toBe(2)

    const r3 = await apiJson(`${API_PREFIX}/page?sessionId=${SESSION}&key=${key}&page=pages/01.page`)
    expect(r3.status).toBe(200)
    const page = r3.json!.page as { elements: Array<{ elementId: string; content?: string }> }
    expect(page.elements[0].elementId).toBe('t1')
    expect(page.elements[0].content).toEqual({ text: '改过的标题' })
  })

  it('op 词表外面的 op 一律 400（冻结词表口径，不接受未知 op）', async () => {
    await startServer()
    const { key } = await seedProject()
    const r = await apiJson(`${API_PREFIX}/edit`, {
      method: 'POST',
      body: { sessionId: SESSION, key, baseRevision: 0, ops: [{ op: 'explode' }] },
    })
    expect(r.status).toBe(400)
    expect(String(r.json!.error)).toContain('未知 op')
  })

  it('undo/redo 游标：撤销与重做各推进编辑版本', async () => {
    await startServer()
    const { key } = await seedProject()

    await apiJson(`${API_PREFIX}/edit`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 0, ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }] } })
    await apiJson(`${API_PREFIX}/edit`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 1, ops: [{ op: 'add_page', page: 'pages/02.page', content: { elements: [] } }] } })

    const u = await apiJson(`${API_PREFIX}/undo`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 2, steps: 1 } })
    expect(u.status).toBe(200)
    expect(u.json!.revision).toBe(3)

    const r = await apiJson(`${API_PREFIX}/redo`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 3, steps: 1 } })
    expect(r.status).toBe(200)
    expect(r.json!.revision).toBe(4)

    const missingBase = await apiJson(`${API_PREFIX}/undo`, { method: 'POST', body: { sessionId: SESSION, key, steps: 2 } })
    expect(missingBase.status).toBe(400)
    const stale = await apiJson(`${API_PREFIX}/undo`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 1, steps: 2 } })
    expect(stale.status).toBe(409)
    expect(stale.json!.conflict).toEqual({ revision: 4 })

    const uu = await apiJson(`${API_PREFIX}/undo`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 4, steps: 2 } })
    expect(uu.status).toBe(200)
    expect(uu.json!.revision).toBe(5)
  })

  it('/export：默认回 pptx 二进制流，save 模式落到工程目录 export/ 并回相对路径', async () => {
    await startServer()
    const { key } = await seedProject()
    await apiJson(`${API_PREFIX}/edit`, {
      method: 'POST',
      body: { sessionId: SESSION, key, baseRevision: 0, ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }] },
    })

    // 面板质检（与 ppt_check 同规则链，落账 qaReport + 指纹绑定）
    const check = await apiJson(`${API_PREFIX}/check`, { method: 'POST', body: { sessionId: SESSION, key } })
    expect(check.status).toBe(200)
    expect(check.json!.pass).toBe(true)
    expect(typeof check.json!.fingerprint).toBe('string')

    // 默认口径：二进制流 + attachment（工作台导出后由 /export/open-menu 打开成品）
    const bin = await api(`${API_PREFIX}/export`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { sessionId: SESSION, key },
    })
    expect(bin.status).toBe(200)
    expect(bin.contentType).toContain('presentationml.presentation')
    expect(String(bin.headers['content-disposition'] || '')).toContain('attachment')
    // pptx 是 zip：PK 魔数。
    expect(bin.body.subarray(0, 2).toString('latin1')).toBe('PK')
    expect(bin.body.length).toBeGreaterThan(1000)

    // 面板口径：落盘 + 相对路径
    const saved = await apiJson(`${API_PREFIX}/export`, { method: 'POST', body: { sessionId: SESSION, key, save: true } })
    expect(saved.status).toBe(200)
    const rel = String(saved.json!.relativePath || '')
    expect(rel).toContain('export/')
    expect(rel.endsWith('.pptx')).toBe(true)
    expect(saved.json!.filename).toBe('proj-第1版.pptx')
    expect(Number(saved.json!.revision)).toBe(1)
    expect(saved.json!.historyCursor).toBe(1)
    expect(Number(saved.json!.bytes)).toBe(bin.body.length)
    const onDisk = await readFile(path.join(cwd, rel))
    expect(onDisk.subarray(0, 2).toString('latin1')).toBe('PK')

    // 落账到 manifest.exportReport（kind 区分面板导出与浏览器导出）
    const proj = await apiJson(`${API_PREFIX}/project?sessionId=${SESSION}&key=${key}`)
    const manifest = proj.json!.manifest as Record<string, unknown>
    expect(manifest.exportReport).toMatchObject({ revision: 1, historyCursor: 1, kind: 'panel-export' })
  })

  it('/export：同一历史版再次导出覆盖原文件，不产生副本', async () => {
    await startServer()
    const { key, dir } = await seedProject()
    setHistoryPolicy({ limit: DEFAULT_HISTORY_LIMIT, mergeWindowMs: 60_000 })
    await editProject(cwd, { dir, baseRevision: 0, sessionId: SESSION,
      ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [], notes: 'first export' } }] })
    const request = { method: 'POST', body: { sessionId: SESSION, key, save: true } }
    const first = await apiJson(`${API_PREFIX}/export`, request)
    expect(first.status).toBe(200)
    const output = String(first.json!.absolutePath)
    const before = await readFile(output)

    await editProject(cwd, { dir, baseRevision: 1, sessionId: SESSION,
      ops: [{ op: 'update_page', page: 'pages/01.page', patch: { notes: 'second export with changed content' } }] })
    const second = await apiJson(`${API_PREFIX}/export`, request)
    expect(second.status).toBe(200)
    expect(second.json).toMatchObject({ absolutePath: output, filename: 'proj-第1版.pptx', revision: 2, historyCursor: 1 })
    const after = await readFile(output)
    expect(after.equals(before)).toBe(false)
    expect(createHash('sha256').update(after).digest('hex')).toBe(second.json!.sha256)
    expect(await readdir(path.dirname(output))).toEqual(['proj-第1版.pptx'])
  })

  it('/export：初始锚点按 historyCursor 0 命名为第0版', async () => {
    await startServer()
    const { key, dir } = await seedProject()
    const saved = await apiJson(`${API_PREFIX}/export`, { method: 'POST', body: { sessionId: SESSION, key, save: true } })
    expect(saved.status).toBe(200)
    expect(saved.json).toMatchObject({ filename: 'proj-第0版.pptx', revision: 0, historyCursor: 0 })
    expect((await loadProject(cwd, dir)).manifest.exportReport).toMatchObject({ revision: 0, historyCursor: 0 })
  })

  it('/export：revision 13 的构建快照按 historyCursor 4 命名并落账', async () => {
    const { key, dir } = await seedProject()
    setHistoryPolicy({ limit: DEFAULT_HISTORY_LIMIT, mergeWindowMs: 60_000 })
    for (let revision = 1; revision <= 13; revision += 1) {
      await editProject(cwd, {
        dir,
        baseRevision: revision - 1,
        sessionId: `export-group-${Math.ceil(revision / 4)}`,
        ops: revision === 1
          ? [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }]
          : [{ op: 'update_page', page: 'pages/01.page', patch: { notes: `edit ${revision}` } }],
      })
    }
    expect((await loadProject(cwd, dir)).manifest).toMatchObject({ revision: 13, historyCursor: 4 })
    await startServer({
      core: {
        ...core,
        releaseProject: async (...args: Parameters<typeof releaseProject>) => {
          const result = await releaseProject(...args)
          expect(result).toMatchObject({ revision: 13, historyCursor: 4 })
          await editProject(cwd, {
            dir, baseRevision: 13, sessionId: 'concurrent-export-edit',
            ops: [{ op: 'update_page', page: 'pages/01.page', patch: { notes: 'concurrent edit' } }],
          })
          return result
        },
      },
    })

    const saved = await apiJson(`${API_PREFIX}/export`, { method: 'POST', body: { sessionId: SESSION, key, save: true } })
    expect(saved.status).toBe(200)
    expect(saved.json).toMatchObject({
      filename: 'proj-第4版.pptx', relativePath: 'proj/export/proj-第4版.pptx',
      revision: 13, historyCursor: 4,
    })
    const onDisk = await readFile(String(saved.json!.absolutePath))
    expect(onDisk.subarray(0, 2).toString('latin1')).toBe('PK')
    const { manifest } = await loadProject(cwd, dir)
    expect(manifest).toMatchObject({ revision: 14, historyCursor: 5 })
    expect(manifest.exportReport).toMatchObject({ revision: 13, historyCursor: 4, kind: 'panel-export' })
  })

  it('/export：落账缺失或过期时就地跑全页规则质检；无阻断直接导出，有阻断 409 并列出问题', async () => {
    await startServer()
    const { key } = await seedProject()
    await apiJson(`${API_PREFIX}/edit`, {
      method: 'POST',
      body: { sessionId: SESSION, key, baseRevision: 0, ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }] },
    })

    // 从未质检：导出自动补检并成功，qaReport 记为 panel-check、全页覆盖
    const first = await apiJson(`${API_PREFIX}/export`, { method: 'POST', body: { sessionId: SESSION, key, save: true } })
    expect(first.status).toBe(200)
    const proj = await apiJson(`${API_PREFIX}/project?sessionId=${SESSION}&key=${key}`)
    const qa = (proj.json!.manifest as Record<string, unknown>).qaReport as Record<string, unknown>
    expect(qa.tool).toBe('panel-check')
    expect(qa.pass).toBe(true)
    expect(qa.pages).toBeNull()

    // 改出一个越界文本框（blocker）后再导出：409 QaBlocked，消息带页码与问题描述，且未落盘新文件
    await apiJson(`${API_PREFIX}/edit`, {
      method: 'POST',
      body: {
        sessionId: SESSION,
        key,
        baseRevision: 1,
        ops: [{ op: 'add_element', page: 'pages/01.page', element: { elementId: 'bleed', elementType: 'text', bounds: [900, 500, 300, 100], content: { text: '越界' } } }],
      },
    })
    const blocked = await apiJson(`${API_PREFIX}/export`, { method: 'POST', body: { sessionId: SESSION, key, save: true } })
    expect(blocked.status).toBe(409)
    expect(String(blocked.json!.error ?? blocked.json!.message ?? '')).toMatch(/阻断.*第 1 页/)
    const after = await apiJson(`${API_PREFIX}/project?sessionId=${SESSION}&key=${key}`)
    const qa2 = (after.json!.manifest as Record<string, unknown>).qaReport as Record<string, unknown>
    expect(qa2.pass).toBe(false)
  })

  describe('/export/open-menu 与 /export/open（打开方式 / 显示文件位置）', () => {
    function nativeStub(over: Record<string, unknown> = {}) {
      const calls: Array<{ fn: string; path: string; app?: string }> = []
      const stub = {
        canOpenNativePath: () => true,
        nativeFileApplications: async (p: string) => {
          calls.push({ fn: 'apps', path: p })
          return [{ id: 'app-a', name: 'App A', default: true, icon: null }]
        },
        openNativeAssociatedPath: async (p: string) => {
          calls.push({ fn: 'open', path: p })
        },
        openNativeFileApplication: async (p: string, app: string) => {
          calls.push({ fn: 'openApp', path: p, app })
        },
        revealNativePath: async (p: string) => {
          calls.push({ fn: 'reveal', path: p })
        },
        ...over,
      }
      return { stub, calls }
    }

    async function exportOne(): Promise<{ key: string; abs: string }> {
      const { key } = await seedProject()
      await apiJson(`${API_PREFIX}/edit`, {
        method: 'POST',
        body: { sessionId: SESSION, key, baseRevision: 0, ops: [{ op: 'add_page', page: 'pages/01.page', content: { elements: [] } }] },
      })
      // v2 门禁：面板导出前先过 /check（qaReport + 指纹落账）
      const check = await apiJson(`${API_PREFIX}/check`, { method: 'POST', body: { sessionId: SESSION, key } })
      expect(check.status).toBe(200)
      const saved = await apiJson(`${API_PREFIX}/export`, { method: 'POST', body: { sessionId: SESSION, key, save: true } })
      expect(saved.status).toBe(200)
      const abs = String(saved.json!.absolutePath || '')
      expect(abs.length).toBeGreaterThan(0)
      return { key, abs }
    }

    it('open-menu：枚举关联应用；open：reveal / 指定应用 / 默认打开三路分发', async () => {
      const { stub, calls } = nativeStub()
      await startServer({ nativeCommand: stub })
      const { key, abs } = await exportOne()

      const menu = await apiJson(
        `${API_PREFIX}/export/open-menu?sessionId=${SESSION}&key=${key}&file=${encodeURIComponent(abs)}`,
      )
      expect(menu.status).toBe(200)
      expect(menu.json!.canOpen).toBe(true)
      expect((menu.json!.applications as unknown[]).length).toBe(1)
      // 传给 native 层的是工程目录内的规范化绝对路径
      expect(calls[0]).toEqual({ fn: 'apps', path: abs })

      const reveal = await apiJson(`${API_PREFIX}/export/open`, {
        method: 'POST', body: { sessionId: SESSION, key, file: abs, action: 'reveal' },
      })
      expect(reveal.status).toBe(200)

      const withApp = await apiJson(`${API_PREFIX}/export/open`, {
        method: 'POST', body: { sessionId: SESSION, key, file: abs, application: 'app-a' },
      })
      expect(withApp.status).toBe(200)

      const dft = await apiJson(`${API_PREFIX}/export/open`, { method: 'POST', body: { sessionId: SESSION, key, file: abs } })
      expect(dft.status).toBe(200)

      expect(calls.slice(1)).toEqual([
        { fn: 'reveal', path: abs },
        { fn: 'openApp', path: abs, app: 'app-a' },
        { fn: 'open', path: abs },
      ])
    })

    it('open-menu：无桌面打开能力 → canOpen=false；查询失败 → 降级空列表', async () => {
      const none = nativeStub({ canOpenNativePath: () => false })
      await startServer({ nativeCommand: none.stub })
      const { key, abs } = await exportOne()
      const menu = await apiJson(
        `${API_PREFIX}/export/open-menu?sessionId=${SESSION}&key=${key}&file=${encodeURIComponent(abs)}`,
      )
      expect(menu.json!.canOpen).toBe(false)
      expect(menu.json!.applications).toEqual([])

      const boom = nativeStub({
        nativeFileApplications: async () => {
          throw new Error('registry gone')
        },
      })
      await startServer({ nativeCommand: boom.stub })
      const menu2 = await apiJson(
        `${API_PREFIX}/export/open-menu?sessionId=${SESSION}&key=${key}&file=${encodeURIComponent(abs)}`,
      )
      expect(menu2.json!.canOpen).toBe(true)
      expect(menu2.json!.applications).toEqual([])
    })

    it('file 参数守卫：工程目录外 400、不存在 404', async () => {
      const { stub } = nativeStub()
      await startServer({ nativeCommand: stub })
      const { key, abs } = await exportOne()

      const outside = await apiJson(
        `${API_PREFIX}/export/open-menu?sessionId=${SESSION}&key=${key}&file=${encodeURIComponent(path.join(cwd, '..', 'evil.pptx'))}`,
      )
      expect(outside.status).toBe(400)

      // 不存在的文件：给工程目录内、但磁盘上没有的路径
      const missing = await apiJson(
        `${API_PREFIX}/export/open-menu?sessionId=${SESSION}&key=${key}&file=${encodeURIComponent(path.join(path.dirname(abs), 'nope.pptx'))}`,
      )
      expect(missing.status).toBe(404)

      const openOutside = await apiJson(`${API_PREFIX}/export/open`, {
        method: 'POST', body: { sessionId: SESSION, key, file: 'C:/Windows/evil.pptx' },
      })
      expect(openOutside.status).toBe(400)
    })
  })

  it('/media/upload：白名单 + MAX_ASSET_BYTES 上限', async () => {
    await startServer()
    const { key } = await seedProject()

    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const okR = await apiJson(`${API_PREFIX}/media/upload`, {
      method: 'POST',
      body: { sessionId: SESSION, key, name: 'hello.png', mime: 'image/png', data: pngBuf.toString('base64') },
    })
    expect(okR.status).toBe(200)
    expect(okR.json!.ok).toBe(true)
    expect(String(okR.json!.src)).toMatch(/^media\//)

    // svg 不收（UPLOAD_EXTS 不含）
    const svgR = await apiJson(`${API_PREFIX}/media/upload`, {
      method: 'POST',
      body: { sessionId: SESSION, key, name: 'x.svg', mime: 'image/svg+xml', data: '<svg></svg>' },
    })
    expect(svgR.status).toBe(415)

    // 超过上限：> MAX_ASSET_BYTES = 5MB
    const oversized = Buffer.alloc(MAX_ASSET_BYTES + 1, 7)
    const bigR = await apiJson(`${API_PREFIX}/media/upload`, {
      method: 'POST',
      body: { sessionId: SESSION, key, name: 'big.png', mime: 'image/png', data: oversized.toString('base64') },
    })
    expect(bigR.status).toBe(413)
  }, 60_000)

  it('/media 读已上传的素材（200 + 正确 mime），越界与未知扩展各 400 / 404', async () => {
    await startServer()
    const { key, dir } = await seedProject()

    // 先传一张
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const up = await apiJson(`${API_PREFIX}/media/upload`, {
      method: 'POST',
      body: { sessionId: SESSION, key, name: 'shot.png', mime: 'image/png', data: pngBuf.toString('base64') },
    })
    expect(up.status).toBe(200)
    const src = String(up.json!.src)
    const rd = await api(`${API_PREFIX}/media?sessionId=${SESSION}&key=${key}&src=${encodeURIComponent(src)}`)
    expect(rd.status).toBe(200)
    expect(rd.headers['content-type']).toContain('image/png')
    expect(rd.body.equals(pngBuf)).toBe(true)

    // 越界
    const esc = await api(`${API_PREFIX}/media?sessionId=${SESSION}&key=${key}&src=..%2f..%2fetc`)
    expect(esc.status).toBe(400)

    // 未知素材
    const missing = await api(`${API_PREFIX}/media?sessionId=${SESSION}&key=${key}&src=media/notthere.png`)
    expect(missing.status).toBe(404)
    expect(missing.body.toString()).toContain('素材文件不存在')
    expect(missing.body.toString()).not.toContain(cwd)
    const absolute = await api(`${API_PREFIX}/media?sessionId=${SESSION}&key=${key}&src=${encodeURIComponent(path.join(cwd, 'private.png'))}`)
    expect(absolute.status).toBe(400)
    expect(absolute.body.toString()).not.toContain(cwd)
    await mkdir(path.join(cwd, dir, 'media', 'folder.png'), { recursive: true })
    const directory = await api(`${API_PREFIX}/media?sessionId=${SESSION}&key=${key}&src=media/folder.png`)
    expect(directory.status).toBe(400)

    // SVG 素材：沙箱化 CSP + nosniff，直接导航到该 URL 时不以 DSH Web 源执行脚本
    await mkdir(path.join(cwd, dir, 'media'), { recursive: true })
    await writeFile(path.join(cwd, dir, 'media', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
    const svg = await api(`${API_PREFIX}/media?sessionId=${SESSION}&key=${key}&src=media/logo.svg`)
    expect(svg.status).toBe(200)
    expect(svg.headers['content-type']).toContain('image/svg+xml')
    expect(svg.headers['x-content-type-options']).toBe('nosniff')
    expect(svg.headers['content-security-policy']).toContain('sandbox')

    const fs = (await import('node:fs/promises')).default
    for (const [code, status, message] of [['EACCES', 403, '素材文件访问被拒绝'], ['EIO', 500, '素材文件读取失败']] as const) {
      const read = vi.spyOn(fs, 'readFile').mockRejectedValueOnce(Object.assign(new Error(`${cwd}/private.png`), { code }))
      try {
        const failed = await api(`${API_PREFIX}/media?sessionId=${SESSION}&key=${key}&src=media/logo.svg`)
        expect(failed.status).toBe(status)
        expect(failed.body.toString()).toContain(message)
        expect(failed.body.toString()).not.toContain(cwd)
      } finally { read.mockRestore() }
    }
  })

  it('/state 读取活动工程失败时回带 manifestError，而不是伪装成空工程', async () => {
    await startServer()
    const { dir } = await seedProject()
    await writeFile(path.join(cwd, dir, 'manifest.json'), '{ broken')
    const r = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect(r.status).toBe(200)
    expect(r.json!.manifest).toBeNull()
    expect(String(r.json!.manifestError)).toContain('工程账本损坏')
  })

  it('openRequest TTL：60s 内可见，60s 后不可见，tab-opened 会消费', async () => {
    await startServer()
    const { key } = await seedProject()

    const request = sessionStore.requestOpen(SESSION, key)
    const waiting = sessionStore.waitForPanelOpen(SESSION, key, request.requestId)
    const wrong = await apiJson(`${API_PREFIX}/tab-opened`, { method: 'POST', body: { sessionId: SESSION, key, requestId: 'not-requested' } })
    expect(wrong.status).toBe(409)
    let st = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect(st.status).toBe(200)
    const openReqs = st.json!.openRequests as Array<{ key: string; at: number }>
    expect(openReqs.length).toBe(1)
    expect(openReqs[0].key).toBe(key)

    const opened = await apiJson(`${API_PREFIX}/tab-opened`, { method: 'POST', body: { sessionId: SESSION, key, requestId: request.requestId } })
    expect(await waiting).toBe(true)
    expect(opened.status).toBe(200)
    const st2 = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect((st2.json!.openRequests as unknown[]).length).toBe(0)

    expect(sessionStore.panelStatus(SESSION, key).state).toBe('already-open')
    sessionStore.registerProject(SESSION, cwd, 'background', false)
    expect(sessionStore.activeKey(SESSION)).toBe(key)
    const next = sessionStore.requestOpen(SESSION, key)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61000)
    try {
      expect(sessionStore.panelStatus(SESSION, key).state).toBe('unavailable')
      expect(sessionStore.acknowledgePanelOpen(SESSION, key, next.requestId)).toBe(false)
      expect(sessionStore.pendingOpenRequests(SESSION)).toEqual([])
      expect(sessionStore.acknowledgePanelOpen(SESSION, key)).toBe(true)
      expect(sessionStore.panelStatus(SESSION, key).state).toBe('already-open')
    } finally { clock.mockRestore() }
  })

  it('成品 PNG 绑定会话工程键、页面、修订与内容指纹', async () => {
    await startServer()
    const { dir, key } = await seedProject()
    const target = path.join(cwd, dir, '.previews')
    await mkdir(target)
    const fingerprint = await computeProjectFingerprint(cwd, dir)
    const entry = { revision: 0, generatedAt: new Date().toISOString(), fingerprint, images: [{ page: 1, path: '.previews/page-01.png' }] }
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9sAAAAASUVORK5CYII=', 'base64')
    await writeFile(path.join(target, 'index.json'), JSON.stringify(entry))
    await writeFile(path.join(target, 'page-01.png'), png)
    const url = `${API_PREFIX}/preview?sessionId=${SESSION}&key=${key}&page=1&v=0&fp=${fingerprint}`
    const image = await api(url)
    expect(image.status).toBe(200)
    expect(image.contentType).toBe('image/png')
    expect(image.body.equals(png)).toBe(true)
    expect((await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)).json?.projects).toEqual([{ key, dir, preview: entry }])
    expect((await api(url.replace(SESSION, 'other-session'))).status).toBe(404)
    expect((await api(url.replace(`key=${key}`, `dir=${dir}`))).status).toBe(400)
    expect((await api(url.replace('page=1', 'page=../index.json'))).status).toBe(400)
    expect((await api(url.replace('v=0', 'v=1'))).status).toBe(404)
    expect((await api(url.replace(fingerprint, '0'.repeat(64)))).status).toBe(404)
  })

  it('resolveProjectDir 守卫：key 之外的路径不参与，cwd 内仍存在', async () => {
    // 这条不是 HTTP 而是契约性回归：恶意 src 与未知 key 的兜底
    await startServer()
    const r1 = await api(`${API_PREFIX}/project?sessionId=${SESSION}&key=nope`)
    expect(r1.status).toBe(404)
  })
})

describe('自动成品预览路由', () => {
  it.each([401, 403] as const)('认证拒绝 %i 时不解析会话、不读请求体、不渲染', async (code) => {
    const resolveCwd = vi.fn(() => { throw new Error('must not resolve') })
    const renderPreview = vi.fn()
    const handler = createApiHandler({ resolveCwd, requestRejection: () => code, core: { ...core, renderPreview } })
    const req = { method: 'POST', url: `${API_PREFIX}/render`, headers: { host: '127.0.0.1' }, on: vi.fn() }
    const res = { statusCode: 200, end: vi.fn(), writeHead: vi.fn() }
    await handler(req as never, res as never)
    expect(res.statusCode).toBe(code)
    expect(resolveCwd).not.toHaveBeenCalled()
    expect(req.on).not.toHaveBeenCalled()
    expect(renderPreview).not.toHaveBeenCalled()
  })

  it('缺 key、跨会话 key、缺 JSON 内容类型均拒绝且不渲染', async () => {
    const renderPreview = vi.fn()
    await startServer({ core: { ...core, renderPreview } })
    const { key } = await seedProject()
    expect((await apiJson(`${API_PREFIX}/render`, { method: 'POST', body: { sessionId: SESSION, page: 1, revision: 0 } })).status).toBe(400)
    expect((await apiJson(`${API_PREFIX}/render`, { method: 'POST', body: { sessionId: 'other', key, page: 1, revision: 0 } })).status).toBe(404)
    expect((await api(`${API_PREFIX}/render`, { method: 'POST', body: { sessionId: SESSION, key, page: 1, revision: 0 } })).status).toBe(415)
    expect(renderPreview).not.toHaveBeenCalled()
  })

  it.each([
    { page: 0, revision: 0 },
    { page: '1', revision: 0 },
    { page: 1, revision: -1 },
    { page: 1, revision: 0.5 },
    { page: 1, revision: Number.MAX_SAFE_INTEGER + 1 },
  ])('非法页码/修订 %j → 400', async (input) => {
    const renderPreview = vi.fn()
    await startServer({ core: { ...core, renderPreview } })
    const { key } = await seedProject()
    const result = await apiJson(`${API_PREFIX}/render`, { method: 'POST', body: { sessionId: SESSION, key, ...input } })
    expect(result.status).toBe(400)
    expect(renderPreview).not.toHaveBeenCalled()
  })

  it('成功返回预览与 warnings，并传递工程目录、页码、修订及有效 signal', async () => {
    const expected = { ok: true, revision: 0, preview: { revision: 0, fingerprint: 'abc', generatedAt: 'now', images: [{ page: 1, path: '.previews/page-01.png' }] }, warnings: ['missing font'] }
    const renderPreview = vi.fn(async (_cwd: string, _dir: string, options: { page: number; revision: number; signal?: AbortSignal }) => {
      expect(options.signal).toBeInstanceOf(AbortSignal)
      expect(options.signal?.aborted).toBe(false)
      return expected
    })
    await startServer({ core: { ...core, renderPreview } })
    const { key, dir } = await seedProject()
    const result = await apiJson(`${API_PREFIX}/render`, { method: 'POST', body: { sessionId: SESSION, key, page: 1, revision: 0 } })
    expect(result.status).toBe(200)
    expect(result.json).toEqual(expected)
    expect(renderPreview).toHaveBeenCalledExactlyOnceWith(cwd, dir, { page: 1, revision: 0, signal: expect.any(AbortSignal) })
    expect(renderPreview.mock.calls[0][2].signal?.aborted).toBe(false)
  })

  it('真实渲染器在修订过期或页码越界时返回 409/400', async () => {
    await startServer()
    const { key } = await seedProject()
    const stale = await apiJson(`${API_PREFIX}/render`, { method: 'POST', body: { sessionId: SESSION, key, page: 1, revision: 1 } })
    expect(stale.status).toBe(409)
    expect(stale.json).toMatchObject({ ok: false, error: 'StalePreview', message: expect.stringContaining('修订已更新') })
    const outOfRange = await apiJson(`${API_PREFIX}/render`, { method: 'POST', body: { sessionId: SESSION, key, page: 1, revision: 0 } })
    expect(outOfRange.status).toBe(400)
    expect(outOfRange.json).toMatchObject({ ok: false, error: 'InvalidPreviewRequest', message: expect.stringContaining('页码超出') })
  })

  it('客户端断开连接时中止渲染 signal', async () => {
    let entered!: (signal: AbortSignal) => void
    const started = new Promise<AbortSignal>((resolve) => { entered = resolve })
    let cancelled!: () => void
    const aborted = new Promise<void>((resolve) => { cancelled = resolve })
    const renderPreview = vi.fn(async (_cwd: string, _dir: string, options: { signal?: AbortSignal }) => {
      const signal = options.signal!
      entered(signal)
      return new Promise((resolve) => signal.addEventListener('abort', () => { cancelled(); resolve({ ok: false }) }, { once: true }))
    })
    await startServer({ core: { ...core, renderPreview } })
    const { key } = await seedProject()
    const req = request(`http://127.0.0.1:${port}${API_PREFIX}/render`, { method: 'POST', headers: { 'content-type': 'application/json' }, agent: false })
    req.on('error', () => {})
    try {
      req.end(JSON.stringify({ sessionId: SESSION, key, page: 1, revision: 0 }))
      const signal = await started
      expect(signal.aborted).toBe(false)
      req.destroy()
      await aborted
      expect(signal.aborted).toBe(true)
    } finally { req.destroy() }
  })

  it('/state 暴露活动工程当前内容指纹', async () => {
    await startServer()
    const { key, dir } = await seedProject()
    const before = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect((before.json!.manifest as Record<string, unknown>).fingerprint).toBe(await computeProjectFingerprint(cwd, dir))
    await apiJson(`${API_PREFIX}/edit`, { method: 'POST', body: { sessionId: SESSION, key, baseRevision: 0, ops: [{ op: 'add_page', content: { elements: [] } }] } })
    const after = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    const manifest = after.json!.manifest as Record<string, unknown>
    expect(manifest.fingerprint).toBe(await computeProjectFingerprint(cwd, dir))
    expect(manifest.fingerprint).not.toBe((before.json!.manifest as Record<string, unknown>).fingerprint)
  })
})

// ── 版本历史路由：列表 / 快照预览 / 恢复 ─────────────────────────────

describe('版本历史路由', () => {
  /** 造一个三 revision 的工程：r0 锚点 → r1 加页（text=v1）→ r2 改字（text=v2）。 */
  async function seedHistoryProject() {
    const { key, dir } = await seedProject('hist')
    const e1 = await editProject(cwd, {
      dir,
      baseRevision: 0,
      ops: [
        { op: 'add_page', page: 'pages/01.page', content: { elements: [] } },
        { op: 'add_element', page: 'pages/01.page', element: { elementType: 'text', elementId: 't1', bounds: [10, 10, 200, 40], content: { text: 'v1' } } },
      ],
      sessionId: SESSION,
    })
    expect(e1.revision).toBe(1)
    const e2 = await editProject(cwd, {
      dir,
      baseRevision: 1,
      ops: [{ op: 'update_element', page: 'pages/01.page', elementId: 't1', patch: { content: { text: 'v2' } } }],
      sessionId: SESSION,
    })
    expect(e2.revision).toBe(2)
    return { key, dir }
  }

  it('GET /history 列表带游标位置，GET /history/pages 回解析后的快照', async () => {
    await startServer()
    const { key } = await seedHistoryProject()

    const list = await apiJson(`${API_PREFIX}/history?sessionId=${SESSION}&key=${key}`)
    expect(list.status).toBe(200)
    expect(list.json!.revision).toBe(2)
    const entries = list.json!.entries as Array<{ revision: number; anchor: boolean; ops: string[] }>
    expect(entries.map((e) => e.revision)).toEqual([0, 1, 2])
    expect(entries[0].anchor).toBe(true)

    const snap = await apiJson(`${API_PREFIX}/history/pages?sessionId=${SESSION}&key=${key}&revision=1`)
    expect(snap.status).toBe(200)
    expect(snap.json!.revision).toBe(1)
    const deck = snap.json!.deck as { size: [number, number] }
    expect(deck.size).toEqual([960, 540])
    const pages = snap.json!.pages as Array<{ path: string; page: { elements: Array<{ content?: string }> } | null }>
    expect(pages).toHaveLength(1)
    expect(pages[0].page?.elements[0]?.content).toEqual({ text: 'v1' })

    const missing = await apiJson(`${API_PREFIX}/history/pages?sessionId=${SESSION}&key=${key}&revision=99`)
    expect(missing.status).toBe(404)
    const badRev = await apiJson(`${API_PREFIX}/history/pages?sessionId=${SESSION}&key=${key}&revision=-1`)
    expect(badRev.status).toBe(400)
  })

  it('写入与游标移动响应区分编辑修订和展示版本，读取与历史列表对齐', async () => {
    await startServer()
    const { key } = await seedHistoryProject()
    sessionStore.setActive(SESSION, key)
    const move = (route: string, baseRevision: number, extra = {}) => apiJson(`${API_PREFIX}/${route}`, {
      method: 'POST', body: { sessionId: SESSION, key, baseRevision, ...extra },
    })
    const checkRead = async (revision: number, historyCursor: number) => {
      const state = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
      expect(state.json!.manifest).toMatchObject({ revision, historyCursor })
      const project = await apiJson(`${API_PREFIX}/project?sessionId=${SESSION}&key=${key}`)
      expect(project.json!.revision).toBe(revision)
      expect(project.json!.manifest).toMatchObject({ revision, historyCursor })
      const history = await apiJson(`${API_PREFIX}/history?sessionId=${SESSION}&key=${key}`)
      expect(history.json!.revision).toBe(historyCursor)
    }
    await checkRead(2, 2)
    expect((await move('undo', 2)).json).toMatchObject({ ok: true, revision: 3, historyCursor: 1 })
    await checkRead(3, 1)
    expect((await move('redo', 3)).json).toMatchObject({ ok: true, revision: 4, historyCursor: 2 })
    expect((await move('redo', 4)).json).toMatchObject({ ok: true, revision: 4, historyCursor: 2, undoneOps: [] })
    expect((await move('history/restore', 4, { revision: 0 })).json).toMatchObject({ ok: true, revision: 5, historyCursor: 0 })
    expect((await move('history/restore', 5, { revision: 0 })).json).toMatchObject({ ok: true, revision: 5, historyCursor: 0, undoneOps: [] })
    expect((await move('undo', 5)).json).toMatchObject({ ok: true, revision: 5, historyCursor: 0, undoneOps: [] })
    await checkRead(5, 0)
    expect((await move('edit', 5, { ops: [{ op: 'add_page' }] })).json).toMatchObject({ ok: true, revision: 6, historyCursor: 1 })
    await checkRead(6, 1)
  })

  it('GET 读取以现有游标契约投影缺失字段且保持工程文件原样', async () => {
    await startServer()
    const { key, dir } = await seedHistoryProject()
    sessionStore.setActive(SESSION, key)
    const file = path.join(cwd, dir, 'manifest.json')
    const manifest = JSON.parse(await readFile(file, 'utf8'))
    delete manifest.historyCursor
    const text = JSON.stringify(manifest)
    await writeFile(file, text)
    const state = await apiJson(`${API_PREFIX}/state?sessionId=${SESSION}`)
    expect(state.json!.manifest).toMatchObject({ revision: 2, historyCursor: 2 })
    const project = await apiJson(`${API_PREFIX}/project?sessionId=${SESSION}&key=${key}`)
    expect(project.json!.manifest).toMatchObject({ revision: 2, historyCursor: 2 })
    expect(await readFile(file, 'utf8')).toBe(text)
  })

  it('POST /history/restore 恢复旧版本，baseRevision 过期给 409', async () => {
    await startServer()
    const { key, dir } = await seedHistoryProject()

    const conflict = await apiJson(`${API_PREFIX}/history/restore`, {
      method: 'POST',
      body: { sessionId: SESSION, key, revision: 1, baseRevision: 99 },
    })
    expect(conflict.status).toBe(409)
    expect((conflict.json!.conflict as { revision: number }).revision).toBe(2)

    const restored = await apiJson(`${API_PREFIX}/history/restore`, {
      method: 'POST',
      body: { sessionId: SESSION, key, revision: 1, baseRevision: 2 },
    })
    expect(restored.status).toBe(200)
    expect(restored.json!.revision).toBe(3)
    const loaded = await loadProject(cwd, dir)
    expect(loaded.manifest.historyCursor).toBe(1)
    const page = loaded.pages.get('pages/01.page') as { elements: Array<{ content?: string }> }
    expect(page.elements[0].content).toEqual({ text: 'v1' })

    // 前向恢复（undo 之后再 redo 到 r2）同样可用
    const forward = await apiJson(`${API_PREFIX}/history/restore`, {
      method: 'POST',
      body: { sessionId: SESSION, key, revision: 2, baseRevision: 3 },
    })
    expect(forward.status).toBe(200)
    const loaded2 = await loadProject(cwd, dir)
    expect(loaded2.manifest.historyCursor).toBe(2)
    const page2 = loaded2.pages.get('pages/01.page') as { elements: Array<{ content?: string }> }
    expect(page2.elements[0].content).toEqual({ text: 'v2' })

    const noBase = await apiJson(`${API_PREFIX}/history/restore`, {
      method: 'POST',
      body: { sessionId: SESSION, key, revision: 0 },
    })
    expect(noBase.status).toBe(400)
  })
})
