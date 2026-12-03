/**
 * Per-session 工程 store：`/ppt-maker/api/*` 与模型工具共用的内存状态。
 *
 * 状态形态：
 *   Map<sessionId, {
 *     projects: Map<key, dir>,   // 本会话登记过的工程（key → 相对/工程目录写法）
 *     activeKey: string|null,
 *     lastSeenRevision: Map<key, number>,  // 该会话各工程最后一次确认过的 revision
 *     openRequests: Map<requestId, {key, requestedAt}>, // 宿主 → 客户端的打开请求（TTL 60s）
 *     panels: Map<key, {requestId, lastSeenAt}>,        // 客户端面板确认与心跳
 *   }>
 *
 * 工程键：`key = sha1(cwd + 解析后的绝对工程目录)[:12]`——只认 key 不认路径：
 * 客户端传这个会话登记表里的键，宿主自己查出工程目录，再交给 src/core/project/store.ts
 * 的 `resolveProjectDir` 复检（必须落在会话 cwd 内）。跨会话读要先知道对方的
 * sessionId **与** key；本机单用户场景下这条不是授权边界，统一访问检查与同源校验是（见 routes.mjs）。
 *
 * /state 只读未过期请求；/tab-opened 按 requestId 确认，并以面板心跳维持 opened 状态。
 */
import { createHash, randomUUID } from 'node:crypto'
import path from 'node:path'
import * as persisted from './state-store.mjs'

/** 打开请求的有效期：面板的轮询节奏下 60s 足够，超时等于面板根本没开。 */
export const OPEN_TTL_MS = 60_000
/** 面板心跳超过这个窗口就不再宣称“已打开”。 */
export const PANEL_TTL_MS = 12_000

/** 上传素材的扩展名白名单（与 fishpai 的 UPLOAD_EXTS 同口径：只收栅格图，不收 svg）。 */
export const MEDIA_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
}

export function mimeFor(name) {
  return MIME_BY_EXT[path.extname(String(name || '')).toLowerCase()] || null
}

const sessions = new Map()

/**
 * 把某会话的登记表 + 当前工程落盘（「记住上次打开的工程」）。
 * 写盘失败只静默吞掉：状态记忆是锦上添花，绝不能影响主流程。
 */
function persistSession(sessionId) {
  try {
    const record = sessions.get(String(sessionId || ''))
    if (!record) return
    persisted.saveSession(sessionId, {
      activeKey: record.activeKey,
      projects: Object.fromEntries(record.projects)
    })
  } catch {
    /* 磁盘问题（权限/满）不值得为一个记忆功能报警 */
  }
}

/** 首次碰到某会话时，从磁盘惰性恢复「上次打开的工程」；内存已有记录则不覆盖。 */
function restoreSessionIfAny(sessionId) {
  if (sessions.has(String(sessionId || ''))) return
  try {
    const saved = persisted.loadSession(sessionId)
    if (!saved) return
    sessions.set(String(sessionId), {
      projects: new Map(Object.entries(saved.projects)),
      activeKey: saved.activeKey,
      lastSeenRevision: new Map(),
      openRequests: new Map(),
      panels: new Map(),
      waiters: new Map()
    })
  } catch {
    /* 同上，静默 */
  }
}

/** 取（或建）一个会话的登记簿。 */
export function ensureSession(sessionId) {
  const id = String(sessionId || '')
  if (!id) throw new Error('缺少 sessionId')
  restoreSessionIfAny(id)
  let record = sessions.get(id)
  if (!record) {
    record = { projects: new Map(), activeKey: null, lastSeenRevision: new Map(), openRequests: new Map(), panels: new Map(), waiters: new Map() }
    sessions.set(id, record)
  }
  return record
}

/**
 * 会话 → 工程键。同一会话、同一 cwd 下对同一目录的重复登记落到同一个 key，
 * 于是「打开两次」是幂等的。
 */
export function projectKey(cwd, dir) {
  const abs = path.resolve(String(cwd || ''), String(dir || ''))
  return createHash('sha1').update(`${path.resolve(String(cwd || ''))}\n${abs}`).digest('hex').slice(0, 12)
}

/**
 * 登记一个工程（幂等）；activate 决定是否切换会话的当前工程。
 * @returns {{key: string, dir: string}}
 */
export function registerProject(sessionId, cwd, dir, activate = true) {
  const record = ensureSession(sessionId)
  const key = projectKey(cwd, dir)
  record.projects.set(key, String(dir))
  if (activate) setSelectedKey(record, key)
  persistSession(sessionId)
  return { key, dir: String(dir) }
}

/** 按 key 取工程目录；未知会话或未知 key 都返回 null（路由层据此回 404）。 */
export function resolveProject(sessionId, cwd, key) {
  const record = sessions.get(String(sessionId || ''))
  if (!record) return null
  const entry = record.projects.get(String(key || ''))
  if (typeof entry !== 'string' || entry === '') return null
  // 只看登记表还不够：这条路径最终进 resolveProjectDir（src/core/project/store.ts），
  // 那里才是真正的"必须落在会话 cwd 内"守卫。
  return { dir: entry, abs: path.resolve(String(cwd || ''), entry) }
}

/** 列出本会话登记过的工程。 */
export function listSessionProjects(sessionId) {
  const record = sessions.get(String(sessionId || ''))
  if (!record) return []
  return [...record.projects.entries()].map(([key, dir]) => ({ key, dir }))
}

/** 测试专用：清掉全部内存会话（模拟宿主重启后进程内状态归零）。 */
export function __clearAllSessionsForTest() {
  for (const record of sessions.values()) {
    for (const waiters of record.waiters.values()) {
      for (const waiter of waiters) {
        clearTimeout(waiter.timer)
        waiter.resolve(false)
      }
    }
  }
  sessions.clear()
}

function setSelectedKey(record, key) {
  if (record.activeKey !== key) {
    record.panels.clear()
    record.openRequests.clear()
  }
  record.activeKey = key
}

export function setActive(sessionId, key) {
  const record = ensureSession(sessionId)
  setSelectedKey(record, String(key || '') || null)
  persistSession(sessionId)
}

export function activeKey(sessionId) {
  const record = sessions.get(String(sessionId || ''))
  return record ? record.activeKey : null
}

/**
 * 「外部已修改」判据的基石：面板每次成功同步后把已见 revision 记在这里；
 * 「有未提交草稿 vs 磁盘 revision 前进」的提示条依据来自它。
 */
export function markSeenRevision(sessionId, key, revision) {
  const record = ensureSession(sessionId)
  record.lastSeenRevision.set(String(key || ''), Number(revision))
}

export function seenRevision(sessionId, key) {
  const record = sessions.get(String(sessionId || ''))
  if (!record) return null
  const rev = record.lastSeenRevision.get(String(key || ''))
  return typeof rev === 'number' ? rev : null
}

// ── 打开请求与面板确认 ───────────────────────────────────────

function pendingForKey(record, key, now = Date.now()) {
  for (const [requestId, request] of record.openRequests) {
    if (now - request.requestedAt >= OPEN_TTL_MS) {
      record.openRequests.delete(requestId)
      continue
    }
    if (request.key === key) return { requestId, ...request }
  }
  return null
}

export function requestOpen(sessionId, key) {
  const record = ensureSession(sessionId)
  const k = String(key || '')
  const existing = pendingForKey(record, k)
  if (existing) return { requestId: existing.requestId, requestedAt: existing.requestedAt }
  const request = { requestId: randomUUID(), key: k, requestedAt: Date.now() }
  record.openRequests.set(request.requestId, { key: k, requestedAt: request.requestedAt })
  return request
}

/** 客户端面板回报；带 pending requestId 时同时唤醒正在等待的工具。 */
export function acknowledgePanelOpen(sessionId, key, requestId) {
  const record = sessions.get(String(sessionId || ''))
  const k = String(key || '')
  if (!record || record.activeKey !== k || !record.projects.has(k)) return false
  const id = requestId === undefined ? null : requestId
  const pending = id ? record.openRequests.get(id) : null
  if (id !== null && (!pending || pending.key !== k || Date.now() - pending.requestedAt >= OPEN_TTL_MS)) return false
  if (pending) record.openRequests.delete(id)
  const previous = record.panels.get(k)
  record.panels.set(k, { requestId: pending ? id : previous?.requestId ?? null, lastSeenAt: Date.now() })
  record.activeKey = k
  if (pending) {
    const waiters = record.waiters.get(id)
    if (waiters) {
      for (const waiter of waiters) {
        clearTimeout(waiter.timer)
        waiter.resolve(true)
      }
      record.waiters.delete(id)
    }
  }
  return true
}

export function panelStatus(sessionId, key) {
  const record = sessions.get(String(sessionId || ''))
  if (!record) return { state: 'unavailable' }
  const k = String(key || '')
  const panel = record.panels.get(k)
  if (panel && Date.now() - panel.lastSeenAt < PANEL_TTL_MS) {
    return { state: 'already-open', requestId: panel.requestId }
  }
  return pendingForKey(record, k) ? { state: 'pending' } : { state: 'unavailable' }
}

export function waitForPanelOpen(sessionId, key, requestId, timeoutMs = 4_000) {
  const record = ensureSession(sessionId)
  const k = String(key || '')
  const id = String(requestId || '')
  const panel = record.panels.get(k)
  if (panel?.requestId === id && Date.now() - panel.lastSeenAt < PANEL_TTL_MS) return Promise.resolve(true)
  if (!record.openRequests.has(id)) return Promise.resolve(false)
  return new Promise((resolve) => {
    const waiters = record.waiters.get(id) ?? new Set()
    const waiter = {
      resolve,
      timer: setTimeout(() => {
        waiters.delete(waiter)
        if (waiters.size === 0) record.waiters.delete(id)
        resolve(false)
      }, timeoutMs)
    }
    waiters.add(waiter)
    record.waiters.set(id, waiters)
  })
}

/** 未过期的打开请求，客户端凭 requestId 精确确认。 */
export function pendingOpenRequests(sessionId) {
  const record = sessions.get(String(sessionId || ''))
  if (!record) return []
  const now = Date.now()
  const out = []
  for (const [requestId, request] of record.openRequests) {
    if (now - request.requestedAt < OPEN_TTL_MS) out.push({ key: request.key, requestId, requestedAt: request.requestedAt })
    else record.openRequests.delete(requestId)
  }
  return out
}

