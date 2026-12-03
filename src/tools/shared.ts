/**
 * Shared plumbing for the twelve ppt_* tools.
 *
 * Raw JSON-Schema registration only (`ctx.tools.register({name,
 * description, parameters, output, execute})`) — no `defineTool` import, the
 * host adds nothing we rely on.
 */
import { ProjectError } from '../core/project/store.js'

export interface ToolErrorResult {
  ok: false
  error: { code: string; message: string; status?: number; detail?: unknown }
}

/** Uniform failure payload: ProjectError keeps its code/status, anything else is InternalError. */
export function toolError(err: unknown): ToolErrorResult {
  if (err instanceof ProjectError) {
    return {
      ok: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.status !== undefined ? { status: err.status } : {}),
        ...(err.detail !== undefined ? { detail: err.detail } : {})
      }
    }
  }
  const message = err instanceof Error ? err.message : String(err)
  return { ok: false, error: { code: 'InternalError', message } }
}

export interface SessionsLike {
  get(id: string):
    | {
        header?: { cwd?: unknown }
        requestHeader?: () => { config?: { provider?: string; model?: string } } | undefined
      }
    | undefined
}

export interface ToolDef {
  name: string
  description: string
  parameters: Record<string, unknown>
  /**
   * The host's ToolRuntime.register rejects a definition whose `output.schema`
   * is absent (`unsupported JSON schema: schema must be a schema object`) and
   * renders the committed value through `render(args, value)`, whose result
   * must be lossless JSON content blocks — not a bare string.
   */
  output: { schema: Record<string, unknown>; render: (args: unknown, result: never) => unknown }
  execute: (args: Record<string, unknown>, exec: unknown) => Promise<unknown>
}

/**
 * Result-envelope schema for the ppt_* tools.
 *
 * Only `ok` is required: every tool answers either `{ok:true, ...}` or the
 * uniform `{ok:false, error}` failure payload from `toolError`, so requiring
 * anything else would make a clean failure envelope fail output validation.
 * Extras stay admitted (`additionalProperties: true`) — each tool documents
 * further fields, but the schema is a floor, not a ceiling.
 */
export function resultSchema(properties: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    type: 'object',
    required: ['ok'],
    additionalProperties: true,
    properties: { ok: { type: 'boolean' }, ...properties }
  }
}

export type PanelState = 'opened' | 'already-open' | 'pending' | 'unavailable'

export interface PptMakerHostBridge {
  registerProject(sessionId: string, cwd: string, dir: string, activate?: boolean): { key: string; dir: string }
  requestOpen(sessionId: string, key: string): { requestId: string; requestedAt: number }
  panelStatus(sessionId: string, key: string): { state: PanelState; requestId?: string | null }
  waitForPanelOpen(sessionId: string, key: string, requestId: string, timeoutMs?: number): Promise<boolean>
}

export const panelResultProperties: Record<string, unknown> = {
  panelOpened: { type: 'boolean' },
  panelState: { type: 'string', enum: ['opened', 'already-open', 'pending', 'unavailable'] },
  panelReason: { type: 'string' },
  panelKey: { type: 'string' }
}

export interface PluginToolCtx {
  tools: { register(def: ToolDef): unknown }
  pptMaker?: PptMakerHostBridge
  sessions?: SessionsLike
 /** AI 质检通路：宿主 llm 服务，缺席时 ppt_check ai:true 显式降级。 */
  llm?: import('../core/review/ai.js').LlmLike
 /** AI 质检通路：图片入库服务。 */
  attachments?: import('../core/review/ai.js').AttachmentsLike
}

/** exec.agent.session.id — the only session key the tool layer trusts. */
export function sessionIdOf(exec: unknown): string | null {
  const id = (exec as { agent?: { session?: { id?: unknown } } | null } | null | undefined)?.agent?.session?.id
  return typeof id === 'string' && id !== '' ? id : null
}

/**
 * Session cwd via `ctx.sessions.get(exec.agent.session.id).header.cwd`.
 * No fallback to `process.cwd()` — missing context is an error.
 */
export function resolveSessionCwd(exec: unknown, sessions: SessionsLike | undefined): string {
  const sessionId = sessionIdOf(exec)
  if (sessionId === null) {
    throw new ProjectError('SessionMissing', '执行上下文缺少 agent.session.id，无法定位会话工作目录', { status: 400 })
  }
  if (!sessions || typeof sessions.get !== 'function') {
    throw new ProjectError('SessionsUnavailable', '宿主未注入 sessions 服务，无法定位会话工作目录', { status: 500 })
  }
  const cwd = sessions.get(sessionId)?.header?.cwd
  if (typeof cwd !== 'string' || cwd === '') {
    throw new ProjectError('SessionCwdMissing', `会话 ${sessionId} 缺少 cwd，无法定位工程目录（不回落 process.cwd()）`, { status: 400 })
  }
  return cwd
}

/**
 * Build the host-facing `output.render` projection for one tool.
 *
 * The host calls this as `render(exec.arguments, value)` and requires a
 * lossless JSON array of content blocks, the shape every shipped DSH plugin uses.
 *
 * `line` keeps its one-argument shape: it receives the committed result value.
 */
export function renderSummary(line: (result: Record<string, unknown>) => string): (args: unknown, result: never) => unknown {
  return ((_args: unknown, result: Record<string, unknown>) => {
    if (result && result.ok === false) {
      const error = result.error as { code?: string; message?: string; detail?: unknown } | undefined
      const detail = error?.detail === undefined ? '' : `\n${JSON.stringify(error.detail, null, 2)}`
      return [{ type: 'text', text: `失败 [${error?.code ?? 'Error'}] ${error?.message ?? ''}${detail}`.trim() }]
    }
    const panelState = typeof result.panelState === 'string' ? result.panelState : ''
    const panelReason = typeof result.panelReason === 'string' ? result.panelReason : ''
    const panel = panelState
      ? `\n侧栏：${panelState === 'opened' ? '已打开并确认' : panelState === 'already-open' ? '已在显示' : panelState === 'pending' ? '已请求，尚未确认' : '当前不可用'}${panelReason ? `（${panelReason}）` : ''}`
      : ''
    const warnings = [...new Set([result.warnings, result.buildWarnings].flatMap((v) => Array.isArray(v) ? v.map(String) : []))]
    return [{ type: 'text', text: [line(result) + panel, ...warnings.map((w) => `警告：${w}`)].join('\n') }]
  }) as (args: unknown, result: never) => unknown
}

/**
 * 写类工具的修订基线：必须是 ≥0 的整数（先读 manifest.revision 或上一次写入返回的 revision）。
 * 比对本身在 store 的工程锁内完成，不符返回 409 RevisionMismatch。
 */
export function requireBaseRevision(args: Record<string, unknown>, action: string): number {
  const value = args.baseRevision
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ProjectError('InvalidArgument', `${action}必须带 baseRevision（≥0 的整数，取当前 manifest.revision 或上一次写入返回的 revision）`, {
      status: 400
    })
  }
  return value
}
