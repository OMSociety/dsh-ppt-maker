/**
 * 客户端与宿主的接口层：全部走 `/ppt-maker/api/*`（同源 fetch）。
 *
 * 对齐 task-2 的宿主路由（plugin/host/routes.mjs）实回包形状：
 *   GET  /state       → {projects[{key,dir,preview}], activeKey, openRequests[], manifest?{…, canUndo, canRedo}, manifestError?, cwd}
 *   GET  /preview     → 成品 PNG（?sessionId=<会话>&key=<工程键>&page=<1 起页码>&v=<修订号>&fp=<指纹>）
 *   GET  /project     → {key, dir, revision, manifest, deck, pages[], issues, checksumMismatch}
 *   GET  /page        → {path, page, revision}
 *   GET  /media       → image bytes（?src=media/xx.png）
 *   POST /edit        → {ok, revision, appliedOps, warnings, merged}；409 → ConflictError（带 conflict.revision）
 *   POST /undo|redo   → {ok, revision, undoneOps}；须带 baseRevision，过期 → ConflictError
 *   POST /media/upload → {ok, src, path, bytes}
 *   POST /export      → {relativePath, absolutePath, filename, revision, historyCursor, bytes}（save:true 落盘；
 *                       不走 call()——二进制/JSON 两种回包与 409 的判法不同，见 failExport）
 *   POST /active      → {ok, key}
 *   POST /tab-opened  → {ok}
 *
 * 409 冲突是**正常返回值**而不是异常（修订号竞争）。
 */

export interface ConflictInfo {
  revision?: number
  error?: string
}

export class ConflictError extends Error {
  constructor(
    /** 宿主没能在回包里给出可用 revision 时为 undefined（面板据此省略括注）。 */
    readonly revision: number | undefined,
    message?: string,
  ) {
    super(
      message ||
        (revision === undefined ? 'revision 冲突：服务端没给出版本号' : `revision 冲突：服务端是 ${revision}`),
    )
    this.name = 'ConflictError'
  }
}

export class PreviewRenderError extends Error {
  constructor(readonly code: string, readonly status: number, message = code) {
    super(message)
    this.name = 'PreviewRenderError'
  }
}

export interface RenderPreviewResult {
  ok: true
  revision: number
  preview: ProjectPreview
  warnings: string[]
}

export interface ProjectPreview {
  fingerprint: string
  revision: number
  generatedAt: string
  images: Array<{ page: number; path: string }>
}

/** per-session store 登记的「key → 相对/工程目录」条目。 */
export interface ProjectEntry {
  key: string
  dir: string
  preview: ProjectPreview | null
}

export interface OpenRequest {
  key: string
  requestId: string
  requestedAt: number
}

/** /state 回包里的 manifest 轮廓（宿主只挑这几栏快速返回）。 */
export interface ManifestOutline {
  revision: number
  historyCursor: number
  fingerprint?: string
  designSystem?: string | null
  theme?: string | null
  pageCount?: number
  checksumMismatch?: boolean
  /** 撤销/重做可用性（工作台工具栏按钮态；宿主经 core.projectUndoState 给出）。 */
  canUndo?: boolean
  canRedo?: boolean
}

export interface StatePayload {
  cwd: string
  projects: ProjectEntry[]
  activeKey: string | null
  openRequests: OpenRequest[]
  manifest: ManifestOutline | null
  /** 活动工程读取失败时的原因（工程文件损坏等）；manifest 此时为 null。 */
  manifestError?: string | null
}

export interface ProjectPayload {
  key: string
  dir: string
  revision: number
  manifest: { historyCursor: number; [key: string]: unknown }
  /** 整棵 deck；细节由 PPTD 规格兜底（面板只用其中的 size 与 pages[]）。 */
  deck: {
    profile?: string
    size: [number, number]
    pages: string[]
    source?: unknown
  }
  pages: Array<{ path: string }>
  issues?: unknown[]
  checksumMismatch?: boolean
}

export interface PagePayload {
  path: string
  /** 单个 .page 解析结果（elements[] / background / layoutRef …）。 */
  page: unknown
  revision: number
}

export interface EditResult {
  revision: number
  historyCursor: number
  appliedOps: string[]
  warnings?: string[]
  merged?: boolean
}

export interface UndoRedoResult {
  revision: number
  historyCursor: number
  undoneOps: string[]
  warnings?: string[]
}

export interface MediaUploadResult {
  src: string
  path: string
  bytes: number
}

/** 版本历史条目（.history 快照元数据；与 src/core/project/history.ts 的 SnapshotMeta 对齐）。 */
export interface HistoryEntry {
  revision: number
  parentRevision: number
  createdAt: string
  windowStartedAt: string
  sessionId: string | null
  ops: string[]
  mergedCount: number
  anchor: boolean
}

export interface HistoryListPayload {
  /** 历史快照游标；独立于并发控制修订计数。 */
  revision: number
  entries: HistoryEntry[]
}

export interface HistorySnapshotPayload {
  revision: number
  deck: { size: [number, number] } | null
  pages: Array<{ path: string; page: unknown }>
  warnings: string[]
}

/** 系统关联应用（dsh-native-command 查询结果；icon 为 data URI 或 null）。 */
export interface OpenApplication {
  id: string
  name: string
  default: boolean
  icon: string | null
}

const PREFIX = '/ppt-maker/api'

/** 普通请求的等待上限：宿主卡住时让面板退出「正在保存」，草稿留在本地可重试。 */
export const REQUEST_TIMEOUT_MS = 30_000
/** 导出要构建、嵌字体与回读校验，单独给更长的上限。 */
export const EXPORT_TIMEOUT_MS = 180_000

/** 超时信号；运行环境缺 AbortSignal.timeout 时不设超时（请求照常发出）。 */
function timeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(ms) : undefined
}

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name
  return name === 'TimeoutError' || name === 'AbortError'
}

async function call<T>(path: string, init?: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${PREFIX}${path}`, {
      signal: timeoutSignal(timeoutMs),
      ...init,
      headers: init?.body ? { 'content-type': 'application/json', ...(init?.headers || {}) } : init?.headers,
    })
  } catch (error) {
    if (isTimeout(error)) {
      throw new Error(`宿主 ${Math.round(timeoutMs / 1000)} 秒无响应，已停止等待；未保存的改动仍在本地，可重试或查看宿主日志`)
    }
    // fetch 只在网络层失败时 reject（TypeError: Failed to fetch / Load failed）：宿主路由还没挂上、
    // 宿主进程断开、连接被重置都走这里。与「HTTP 4xx/5xx 带 JSON error」分开报——否则用户看到的
    // 是浏览器原文，分不清是网络不通还是宿主拒了请求。
    throw new Error(`网络不通：连不上宿主路由（${(error as Error).message}）`)
  }
  let payload: Record<string, unknown> | null = null
  try {
    payload = (await res.json()) as Record<string, unknown> | null
  } catch {
    payload = null
  }
  if (res.status === 409) {
    // 宿主给 revision 就用它；没给就留 undefined，不要拿 0 冒充「服务端是 rev 0」。
    const info = (payload as { conflict?: ConflictInfo } | null)?.conflict
    const raw = info?.revision ?? payload?.revision
    const revision = typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
    throw new ConflictError(revision, String(payload?.error ?? ''))
  }
  if (!res.ok || !payload || payload.ok === false) {
    throw new Error(String((payload && payload.error) || `请求失败（HTTP ${res.status}）`))
  }
  return payload as T
}

const q = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')

/**
 * 导出失败的统一口径：409 抛 `ConflictError`（面板要亮冲突条，别再让用户乱点导出），
 * 其余抛带宿主 error 文案的 Error；返回 never，调用处写 `if (!res.ok) await failExport(res)`。
 */
async function failExport(res: Response): Promise<never> {
  if (res.status === 409) {
    const payload = (await res.json().catch(() => null)) as { conflict?: ConflictInfo; error?: string } | null
    const raw = payload?.conflict?.revision
    const revision = typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined
    throw new ConflictError(revision, payload?.error || '')
  }
  let message = `导出失败（HTTP ${res.status}）`
  try {
    const payload = (await res.json()) as { error?: string }
    if (payload?.error) message = payload.error
  } catch {
    /* 无 JSON 用默认文案 */
  }
  throw new Error(message)
}

export const PREVIEW_TIMEOUT_MS = 120_000

export const api = {
  async renderPreview(sessionId: string, key: string, page: number, revision: number, signal?: AbortSignal): Promise<RenderPreviewResult> {
    const controller = new AbortController()
    const abort = () => controller.abort()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    let timedOut = false
    const timer = setTimeout(() => { timedOut = true; controller.abort() }, PREVIEW_TIMEOUT_MS)
    try {
      const res = await fetch(`${PREFIX}/render`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, key, page, revision }),
        signal: controller.signal,
      })
      const payload = await res.json().catch(() => null)
      if (!res.ok || !payload || payload.ok !== true) {
        const code = String(payload?.error || `HTTP ${res.status}`)
        throw new PreviewRenderError(code, res.status, String(payload?.message || code))
      }
      return payload as RenderPreviewResult
    } catch (error) {
      if (timedOut) throw new PreviewRenderError('Timeout', 0, '成品预览生成超过 120 秒，可重试')
      throw error
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  },
  state: (sessionId: string) => call<{ ok: true } & StatePayload>(`/state?${q({ sessionId })}`),

  tabOpened: (sessionId: string, key: string, requestId?: string) =>
    call<{ ok: true }>(`/tab-opened`, { method: 'POST', body: JSON.stringify({ sessionId, key, requestId }) }),

  setActive: (sessionId: string, key: string) =>
    call<{ ok: true }>(`/active`, { method: 'POST', body: JSON.stringify({ sessionId, key }) }),

  project: (sessionId: string, key: string) =>
    call<{ ok: true } & ProjectPayload>(`/project?${q({ sessionId, key })}`),

  page: (sessionId: string, key: string, page: string) =>
    call<{ ok: true } & PagePayload>(`/page?${q({ sessionId, key, page })}`),

  edit: (sessionId: string, key: string, baseRevision: number, ops: unknown[]) =>
    call<{ ok: true } & EditResult>(`/edit`, {
      method: 'POST',
      body: JSON.stringify({ sessionId, key, baseRevision, ops }),
    }),

  undo: (sessionId: string, key: string, baseRevision: number, steps = 1) =>
    call<{ ok: true } & UndoRedoResult>(`/undo`, {
      method: 'POST',
      body: JSON.stringify({ sessionId, key, baseRevision, steps }),
    }),

  redo: (sessionId: string, key: string, baseRevision: number, steps = 1) =>
    call<{ ok: true } & UndoRedoResult>(`/redo`, {
      method: 'POST',
      body: JSON.stringify({ sessionId, key, baseRevision, steps }),
    }),

  uploadMedia: (sessionId: string, key: string, payload: { name?: string; mime?: string; data: string }) =>
    call<{ ok: true } & MediaUploadResult>(`/media/upload`, {
      method: 'POST',
      body: JSON.stringify({ sessionId, key, ...payload }),
    }),

  mediaUrl: (sessionId: string, key: string, src: string) => `${PREFIX}/media?${q({ sessionId, key, src })}`,

  /**
   * 面板导出口径：宿主把 pptx 落到工程目录 `export/` 下，只回相对路径与字节数——
   * 桌面外壳的下载没有可回读的落点，落盘 + 可见路径才是「点了就有反应」的确定性结果。
   */
  async exportPptxToProject(
    sessionId: string,
    key: string,
  ): Promise<{ relativePath: string; absolutePath: string; filename: string; revision: number; historyCursor: number; bytes: number }> {
    let res: Response
    try {
      res = await fetch(`${PREFIX}/export`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, key, save: true }),
        signal: timeoutSignal(EXPORT_TIMEOUT_MS),
      })
    } catch (error) {
      if (isTimeout(error)) throw new Error(`导出 ${EXPORT_TIMEOUT_MS / 1000} 秒未完成，已停止等待；可查看宿主日志后重试`)
      throw new Error(`网络不通：连不上宿主路由（${(error as Error).message}）`)
    }
    if (!res.ok) await failExport(res)
    const payload = (await res.json().catch(() => ({}))) as {
      relativePath?: string
      absolutePath?: string
      filename?: string
      revision?: number
      historyCursor?: number
      bytes?: number
    }
    return {
      relativePath: String(payload?.relativePath || ''),
      absolutePath: String(payload?.absolutePath || ''),
      filename: String(payload?.filename || 'deck.pptx'),
      revision: Number(payload?.revision || 0),
      historyCursor: Number(payload?.historyCursor),
      bytes: Number(payload?.bytes || 0),
    }
  },

  /**
   * 导出产物的主机侧「打开方式」：枚举系统关联应用（与 DSH「已编辑」文件菜单同一套
   * dsh-native-command 原语）。canOpen=false 或查询失败时 applications 为空数组——
   * 菜单降级为只剩「显示文件位置」。
   */
  async exportOpenMenu(
    sessionId: string,
    key: string,
    file: string,
  ): Promise<{ canOpen: boolean; applications: OpenApplication[] }> {
    const params = `sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}&file=${encodeURIComponent(file)}`
    const payload = await call<{ canOpen?: boolean; applications?: OpenApplication[] }>(`/export/open-menu?${params}`)
    return { canOpen: Boolean(payload?.canOpen), applications: Array.isArray(payload?.applications) ? payload.applications : [] }
  },

  /** 打开导出文件：默认关联应用 / 指定 application(id) / action:'reveal' 显示文件位置。 */
  async exportOpen(
    sessionId: string,
    key: string,
    file: string,
    opts?: { application?: string; action?: 'reveal' },
  ): Promise<void> {
    await call(`/export/open`, {
      method: 'POST',
      body: JSON.stringify({ sessionId, key, file, application: opts?.application, action: opts?.action }),
    })
  },

  /** 版本历史列表：游标位置 + 全部快照元数据（升序）。 */
  async listHistory(sessionId: string, key: string): Promise<HistoryListPayload> {
    const params = `sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}`
    return call<HistoryListPayload>(`/history?${params}`)
  },

  /** 读一份历史快照（已按 PPTD 解析，面板画布直渲预览用；只读，不动工程）。 */
  async getHistoryPages(sessionId: string, key: string, revision: number): Promise<HistorySnapshotPayload> {
    const params = `sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}&revision=${revision}`
    return call<HistorySnapshotPayload>(`/history/pages?${params}`)
  },

  /** 恢复到指定历史版本；baseRevision 过期 → 409 ConflictError。 */
  async restoreHistory(
    sessionId: string,
    key: string,
    revision: number,
    baseRevision: number,
  ): Promise<{ revision: number; historyCursor: number; undoneOps: string[]; warnings: string[] }> {
    return call(`/history/restore`, {
      method: 'POST',
      body: JSON.stringify({ sessionId, key, revision, baseRevision }),
    })
  },
}
