/**
 * Cordis host plugin for dsh-ppt-maker.
 *
 * Three jobs:
 *  1. Register the bundled `skills/ppt-maker` directory as a DSH skill so the
 *     model can load it (DSH never discovers skill files shipped inside a
 *     package on its own).
 *  2. Register the twelve project tools（ppt_create / ppt_themes /
 *     ppt_edit / ppt_undo / ppt_redo / ppt_render / ppt_export / ppt_check /
 *     ppt_svg / ppt_import / ppt_open / ppt_patch）via an AgentToolRegistry.
 *     src/lazy-tools.ts controls which agents see them.
 *
 *  3. Register the authenticated workbench route. Only the owner Peer supplied
 *     by webServer may access session projects.
 *
 * `llm` / `attachments`（ppt_check 的 opt-in AI 视觉质检用）**不得进 inject**：
 * Cordis 对注入但缺席的服务会把 apply() 无限期挂起且全程静默——实测症状是
 * 技能注册成功（目录里看得见）而全部 ppt_* 工具与 webServer 路由凭空消失。
 * 二者改在调用时经 `ctx.get()` 懒取（dsh-config-manager 同款纪律：
 * never injected → never blocks the fiber），缺席时 ai.ts 显式降级。
 * the tools need `sessions` to resolve the session cwd
 * (`exec.agent.session.id` → `sessions.get(id).header.cwd`); there is
 * deliberately no process.cwd() fallback.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { PACKAGE_ROOT } from './root.js'
import { checkProject } from './core/export-pipeline.js'
import { computeProjectFingerprint } from './core/release/fingerprint.js'
import { readPreviewIndex, readPreviewImage } from './core/preview.js'
import { createAutoPreviewRenderer } from './core/auto-preview.js'
import { releaseProject } from './core/release/release.js'
import {
  ProjectError,
  editProject,
  loadProject,
  listProjectHistory,
  projectUndoState,
  readHistorySnapshot,
  redoProject,
  restoreProject,
  undoProject,
  writeQaReport
} from './core/project/store.js'
import { armLazyTools, type LazyCtx } from './lazy-tools.js'
import type { PluginToolCtx, ToolDef } from './tools/shared.js'
import { registerCheckTool } from './tools/check.js'
import { registerCreateTool } from './tools/create.js'
import { registerEditTool } from './tools/edit.js'
import { registerExportTool } from './tools/export.js'
import { registerImportTool } from './tools/import.js'
import { registerOpenTool, type PptMakerHostBridge } from './tools/open.js'
import { registerPatchTool } from './tools/patch.js'
import { registerRedoTool } from './tools/redo.js'
import { registerRenderTool } from './tools/render.js'
import { registerSvgTool } from './tools/svg.js'
import { registerThemesTool } from './tools/themes.js'
import { registerUndoTool } from './tools/undo.js'

export const name = 'dsh-ppt-maker'
export const inject = ['tools', 'agents', 'sessions', 'skills', 'webServer']
export { PACKAGE_ROOT }

const SKILL_DIR = path.join(PACKAGE_ROOT, 'skills', 'ppt-maker')
const SKILL_FILE = path.join(SKILL_DIR, 'SKILL.md')

/** Minimal YAML-frontmatter reader for the skill's own `key: value` block. */
function readSkillFrontmatter(source: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source)
  if (!match) return {}
  const out: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (kv) out[kv[1]] = kv[2].trim()
  }
  return out
}

interface SkillsLike {
  register(def: {
    name?: string
    description?: string
    whenToUse?: string
    content: string
    source: string
    resourceBase: { kind: 'directory'; path: string }
  }): unknown
}

interface ApplyCtx extends LazyCtx {
  skills?: SkillsLike
  sessions?: Parameters<typeof registerCreateTool>[0]['sessions']
  llm?: Parameters<typeof registerCheckTool>[0]['llm']
  attachments?: Parameters<typeof registerCheckTool>[0]['attachments']
  webServer?: {
    register(spec: { kind: 'prefix'; path: string; auth: 'required'; handler: ReturnType<HostRoutesModule['createApiHandler']> }): () => void
  }
  logger?: { warn?: (message: string) => void }
  effect: (fn: () => void | (() => void)) => void
  /** Cordis `ctx.get(name)`：懒取 inject 之外的可选服务（llm / attachments）。 */
  get?: (name: string) => unknown
}

/* ------------------------------------------------------------------ *
 * webServer 路由 + 宿主 → 工具 backchannel
 *
 * The host routes live in `plugin/host/routes.mjs` (plain JS so DSH can run
 * them without a TS loader), but they take their core from this bundle via
 * `deps.core` so they never re-import `lib/index.js`. The bridge below is
 * the other half: it gives `ppt_open` / `ppt_import` a way to mark a project
 * as "please open in the panel" without either half importing the other.
 * ------------------------------------------------------------------ */

interface HostStoreModule {
  registerProject(sessionId: string, cwd: string, dir: string, activate?: boolean): { key: string; dir: string }
  requestOpen(sessionId: string, key: string): { requestId: string; requestedAt: number }
  panelStatus(sessionId: string, key: string): { state: 'opened' | 'already-open' | 'pending' | 'unavailable'; requestId?: string | null }
  waitForPanelOpen(sessionId: string, key: string, requestId: string, timeoutMs?: number): Promise<boolean>
}

interface HostRoutesModule {
  API_PREFIX: string
  createApiHandler(deps: {
    resolveCwd(sessionId: string): string | null
    log?: (message: string) => void
    core: {
      loadProject: typeof loadProject
      editProject: typeof editProject
      undoProject: typeof undoProject
      redoProject: typeof redoProject
      projectUndoState: typeof projectUndoState
      listProjectHistory: typeof listProjectHistory
      readHistorySnapshot: typeof readHistorySnapshot
      restoreProject: typeof restoreProject
      readPreviewIndex: typeof readPreviewIndex
      readPreviewImage: typeof readPreviewImage
      renderPreview: ReturnType<typeof createAutoPreviewRenderer>['render']
      releaseProject: typeof releaseProject
      checkProject: typeof checkProject
      writeQaReport: typeof writeQaReport
      computeProjectFingerprint: typeof computeProjectFingerprint
      ProjectError: typeof ProjectError
    }
    sessionStore?: HostStoreModule
  }): (req: unknown, res: unknown, peer?: { principal?: { kind?: string } }) => Promise<void>
}

let hostModulesPromise: Promise<{ routes: HostRoutesModule; store: HostStoreModule }> | null = null

function loadHostModules(): Promise<{ routes: HostRoutesModule; store: HostStoreModule }> {
  if (!hostModulesPromise) {
    const routesUrl = pathToFileURL(path.join(PACKAGE_ROOT, 'plugin', 'host', 'routes.mjs')).href
    const storeUrl = pathToFileURL(path.join(PACKAGE_ROOT, 'plugin', 'host', 'store.mjs')).href
    hostModulesPromise = Promise.all([import(routesUrl), import(storeUrl)]).then(
      ([routes, store]) => ({ routes: routes as HostRoutesModule, store: store as HostStoreModule })
    )
  }
  return hostModulesPromise
}

function buildPptMakerBridge(store: HostStoreModule): PptMakerHostBridge {
  return {
    registerProject(sessionId, cwd, dir, activate) {
      return store.registerProject(sessionId, cwd, dir, activate)
    },
    requestOpen(sessionId, key) {
      return store.requestOpen(sessionId, key)
    },
    panelStatus(sessionId, key) {
      return store.panelStatus(sessionId, key)
    },
    waitForPanelOpen(sessionId, key, requestId, timeoutMs) {
      return store.waitForPanelOpen(sessionId, key, requestId, timeoutMs)
    }
  }
}

function registerRoutes(ctx: ApplyCtx): void {
  ctx.effect(() => {
    const webServer = ctx.webServer
    if (!webServer || typeof webServer.register !== 'function') {
      ctx.logger?.warn?.('[dsh-ppt-maker] webServer 不可用，右侧栏面板将无法读写工程')
      return undefined
    }
    const sessions = ctx.sessions
    const resolveCwd = (sessionId: string): string | null => {
      if (!sessions || typeof sessions.get !== 'function') return null
      const header = sessions.get(String(sessionId))?.header
      return typeof header?.cwd === 'string' ? header.cwd : null
    }
    let dispose: () => void = () => {}
    let cancelled = false
    const autoPreview = createAutoPreviewRenderer()
    void loadHostModules()
      .then(({ routes }) => {
        if (cancelled) return
        const handler = routes.createApiHandler({
          resolveCwd,
          log: (message) => ctx.logger?.warn?.(`[dsh-ppt-maker] ${message}`),
          core: {
            loadProject,
            editProject,
            undoProject,
            redoProject,
            projectUndoState,
            listProjectHistory,
            readHistorySnapshot,
            restoreProject,
            readPreviewIndex,
            readPreviewImage,
            renderPreview: autoPreview.render,
            releaseProject,
            checkProject,
            writeQaReport,
            computeProjectFingerprint,
            ProjectError
          }
        })
        dispose = webServer.register({ kind: 'prefix', path: routes.API_PREFIX, auth: 'required', handler })
      })
      .catch((err: unknown) => {
        ctx.logger?.warn?.(`[dsh-ppt-maker] webServer 路由注册失败: ${(err as Error).message}`)
      })
    return () => {
      cancelled = true
      autoPreview.dispose()
      dispose()
    }
  })
}

function registerSkill(ctx: ApplyCtx): () => void {
  if (!ctx.skills || !existsSync(SKILL_FILE)) return () => {}
  try {
    const source = readFileSync(SKILL_FILE, 'utf8')
    const frontmatter = readSkillFrontmatter(source)
    const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
    const off = ctx.skills.register({
      name: frontmatter.name,
      description: frontmatter.description,
      ...(frontmatter.whenToUse !== undefined ? { whenToUse: frontmatter.whenToUse } : {}),
      content: body.trim(),
      // `register()` fills `provider` but not `source`, and the registry's load
      // path (SkillRegistry.get → validateDefinition) requires both to be
      // strings — without `source` the skill catalogs fine and then throws on
      // first load.
      source: 'bundled',
      resourceBase: { kind: 'directory', path: SKILL_DIR }
    })
    return typeof off === 'function' ? (off as () => void) : () => {}
  } catch (err) {
    ctx.logger?.warn?.(`[dsh-ppt-maker] could not register the skill: ${(err as Error).message}`)
    return () => {}
  }
}

function registerToolSuite(ctx: ApplyCtx, resolveBridge: () => PptMakerHostBridge | undefined): () => void {
  const definitions: ToolDef[] = []
  const toolCtx: PluginToolCtx = {
    tools: { register: def => definitions.push(def) },
    sessions: ctx.sessions,
    get llm() { return ctx.get?.('llm') as ApplyCtx['llm'] },
    get attachments() { return ctx.get?.('attachments') as ApplyCtx['attachments'] },
    // 面板的 store 模块异步装载，必须等到工具执行时再读取桥接对象。
    get pptMaker() { return resolveBridge() }
  }
  for (const register of [
    registerCreateTool, registerThemesTool, registerEditTool, registerUndoTool,
    registerRedoTool, registerRenderTool, registerExportTool, registerCheckTool,
    registerSvgTool, registerImportTool, registerOpenTool, registerPatchTool
  ]) register(toolCtx)
  return armLazyTools(ctx, definitions)
}

export function apply(ctx: ApplyCtx): void {
  let cachedBridge: PptMakerHostBridge | undefined
  ctx.effect(() => registerToolSuite(ctx, () => cachedBridge))
  ctx.effect(() => registerSkill(ctx))
  registerRoutes(ctx)

  // Eagerly warm the module load so bridge is ready before the first tool call.
  void loadHostModules()
    .then(({ store }) => {
      if (ctx.webServer) cachedBridge = buildPptMakerBridge(store)
    })
    .catch((err: unknown) => {
      ctx.logger?.warn?.(`[dsh-ppt-maker] host store 装载失败: ${(err as Error).message}`)
    })
}
