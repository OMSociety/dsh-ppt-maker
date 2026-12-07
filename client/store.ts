/**
 * 面板状态机：把「工程 + 当前页 + 选择 + 草稿 + 保存态 + 冲突」收在一个可订阅对象里，
 * React 侧只用 `useSyncExternalStore` 读快照 + 调动作，不自己管请求时序。
 *
 * 面板骨架的三条纪律：
 *   1. **轮询 3s**：面板反复挂别的 effect 会闪、会重拉，所以 index.tsx 全局起一个；
 *      `PptStore.applyPoll(state)` 是 store 侧唯一的「宿主 → 面板」入口。
 *   2. **草稿防覆盖**：`draft` 非空=有未提交编辑。轮询看见 revision 变了——
 *      无草稿才允许静默重载（`refreshProjects`）；有草稿只亮「外部已修改」，绝不吞字。
 *   3. **per-session**：`index.tsx` 的 `Map<sessionId, PptStore>` 持有多个，互不干扰。
 *
 * `selection` / `pagesAst` / `draft` 是 store 的稳定字段；组件只填值，不改变 store 结构。
 */
import { canvasMediaUrl } from './render/media'
import { api, ConflictError, type StatePayload } from './api'
import { previewViewOf } from './render/preview'

export interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
  /** 主机侧可打开的导出产物绝对路径（「打开方式」菜单的数据源；其它 toast 无此字段）。 */
  file?: string
}

/** 选中图形元素，由 Stage/ElementOverlay 写入。 */
export interface Selection {
  /** 屏上的页下标（`pageIndex`），不是 1-based 页号——与 PPTD 页数组一致。 */
  page: number
  /** 元素 id（update_element 的 target）；同页多选时升序排列。 */
  ids: string[]
}

export type { ProjectEntry } from './api'
import type { ProjectEntry } from './api'

export interface PptState {
  status: 'loading' | 'ready' | 'empty' | 'error'
  error: string | null
  /** loading 态的辅助提示（如「宿主正在就绪」）；null = 默认「正在打开工作台…」。 */
  loadingHint: string | null
  sessionId: string
  /** 当前会话里已知的工程列表（来自轮询 /state 的 projects）。 */
  projects: ProjectEntry[]
  /** 活动工程 key；null = 空面板（还没 openRequest，也没人点开过工程）。 */
  openRequestId?: string
  activeKey: string | null
  /** 活动工程的 manifest（GET /project 拉起；占位面板显示品牌，真 Stage 用 deck）。 */
  manifest: unknown | null
  /** 活动工程 GET /project 的整棵 deck（size / source / …都在里面）。 */
  deck: { profile?: string; title?: string; size: [number, number]; pages: string[]; source?: unknown } | null
  /** 活动工程 deck 的页文件清单（GET /project 的 deck.pages，顺序即页序）。 */
  deckPages: string[]
  /** 当前页的文件内容（GET /page 拉起来的单页 AST；Store 只存「已经请求过」的那一份）。 */
  currentPageData: unknown | null
  /** 判断「currentPageData 是不是 lastSeenRevision 时的那一份」：错了就该重拉。 */
  currentPageRevision: number
  /** 活动工程 revision：轮询看见它变了，就得决定静默重载 / 亮提示（见 applyPoll）。 */
  lastSeenRevision: number
  /** 当前内容所在的历史版本；与并发控制修订计数分开。 */
  historyCursor: number | null
  /** 每页 AST 缓存（DOM 直渲用）：pageIndex → {page, revision}。缩略图条也要逐页渲染。 */
  pagesAst: Record<number, { page: unknown; revision: number }>
  /** 屏上正在看的那一页（ThumbStrip 点选后填）。 */
  currentPage: number
  /** null 为静态画布；编辑时 ids 为空表示点中了页内空白。 */
  selection: Selection | null
  /** 未提交草稿（防轮询覆盖）：由 TextEditor / Inspector 写入。 */
  draft: { baseRevision: number; ops: unknown[] } | null
  canUndo: boolean
  canRedo: boolean
  /** 保存进行中（flush/saveNow 在飞）。 */
  saving: boolean
  /** 409 冲突横幅：写编辑时 baseRevision 落后于服务端；宿主没给出可用 revision 时该字段为 undefined。 */
  conflict: { revision: number | undefined } | null
  /** 「外部已修改」横幅：轮询看见服务端 revision 变了，但本地 draft 没提交。 */
  externalChange: { revision: number } | null
  toast: Toast | null
  previewStatus: 'editing' | 'waiting' | 'rendering' | 'ready' | 'error'
  previewError: string | null
  /** 修订号可合并，本地内容代数独立标记画布与异步请求。 */
  contentGeneration: number
}

function initialState(sessionId: string): PptState {
  return {
    status: 'loading',
    error: null,
    loadingHint: null,
    sessionId,
    projects: [],
    activeKey: null,
    manifest: null,
    deck: null,
    deckPages: [],
    currentPageData: null,
    currentPageRevision: -1,
    lastSeenRevision: -1,
    historyCursor: null,
    pagesAst: {},
    currentPage: 0,
    selection: null,
    draft: null,
    canUndo: false,
    canRedo: false,
    saving: false,
    conflict: null,
    externalChange: null,
    toast: null,
    previewStatus: 'editing',
    previewError: null,
    contentGeneration: 0,
  }
}

export function createPptStore(sessionId: string) {
  let state = initialState(sessionId)
  const listeners = new Set<() => void>()
  // 合并保存可沿用修订号；作废的是保存之前的那次渲染，新生成的索引仍可使用。
  const invalidPreview = new Map<string, string>()
  const previewStamp = (p: NonNullable<ProjectEntry['preview']>) => `${p.fingerprint}:${p.generatedAt}`
  let disposed = false
  let previewEnabled = true
  let projectRequest = 0
  let switchingProject = false
  let lastFingerprint: string | undefined
  let previewTimer: ReturnType<typeof setTimeout> | null = null
  type PreviewTarget = { key: string; page: number; revision: number; generation: number; id: string }
  let pendingPreview: PreviewTarget | null = null
  let renderingPreview: { target: PreviewTarget; controller: AbortController } | null = null
  const failedPreviews = new Map<string, string>()
  let pageRequest = 0
  let toastSeq = 0
  const toastTimers = new Set<ReturnType<typeof setTimeout>>()
  // 输入防抖：stage 之后过这么久才 flush（继续打字顺延窗口）。
  const STAGE_DEBOUNCE_MS = 400
  // 会改 deck.pages 页序/数量的 op：pagesAst 按索引缓存，结构性变化后必须清缓存重拉；
  // 属性级 op（update_element/update_page/add_element/remove_element）不清，原地静默重拉。
  // add_page/remove_page 是规范拼写，page_add/page_delete 是宿主同时收下的别名（见 src/core/project/store.ts
  // 的 op 词表），两侧都得算结构性变化，否则逆向导入回插的页面会让缩略图按旧索引渲染。
  const STRUCTURAL_OPS = new Set([
    'add_page',
    'remove_page',
    'page_add',
    'page_delete',
    'move_page',
    'page_duplicate',
  ])
  let stageTimer: ReturnType<typeof setTimeout> | null = null
  // flush 撞上「上一批还在飞」时置位；成功后据此重排一次 flush，把在飞期间攒下的 op 送出去。
  let flushPending = false
  // 在飞的页 AST 请求（`force/auto:key#page`）：ThumbStrip 滚动与选中常同时点名同一页，
  // 不去重就会同一页并发拉两遍、后到的响应覆盖先到的。
  const astInflight = new Set<string>()
  /**
   * 重启竞态预算：init 撞「无法解析会话工作目录」（宿主侧会话还没注册完，/state 回 400）
   * 是已知瞬时态——保持 loading、短间隔静默重试；超过预算仍失败才升级成错误屏。
   * 这样用户看到的是「正在打开工作台」，而不是一闪而过、还得手动点的错误屏。
   */
  const SESSION_RACE_BUDGET_MS = 15000
  const SESSION_RACE_RETRY_MS = 800
  let sessionRaceSince = -1
  let sessionRaceTimer: ReturnType<typeof setTimeout> | null = null
  function scheduleFlush() {
    if (stageTimer) clearTimeout(stageTimer)
    stageTimer = setTimeout(() => {
      stageTimer = null
      void flush()
    }, STAGE_DEBOUNCE_MS)
  }
  /**
   * 立刻把挂起的草稿 flush 掉：先清防抖 timer，再走 flush 的正常路径。
   * 只有「马上要没了」的时机用得到它（store dispose 时兜底最后一笔）；撤销/重做走 applyDraft，
   * 那里同样先清 timer，但语义是「读之前先把草稿落地」，不是这个出口。
   */
  async function flushNow(): Promise<boolean> {
    if (stageTimer) {
      clearTimeout(stageTimer)
      stageTimer = null
    }
    return flush()
  }

  const emit = () => {
    for (const fn of listeners) fn()
  }
  /**
   * 合入状态并通知订阅者。值没变的补丁不 emit：轮询每 3s 会把 projects / canUndo / 页数
   * 原样推一遍，React 每次 emit 都要整块重渲染，面板跟着抖。只做浅比较——对象/数组每次
   * 都是新引用，仍照常通知，所以不会漏掉真正的变化。
   */
  const patch = (next: Partial<PptState>) => {
    let changed = false
    for (const key of Object.keys(next) as Array<keyof PptState>) {
      if (!Object.is(state[key], next[key])) {
        changed = true
        break
      }
    }
    if (!changed) return
    state = { ...state, ...next }
    reconcilePreview()
    emit()
  }

  function previewTarget(): PreviewTarget | null {
    if (disposed || !previewEnabled || switchingProject || state.status !== 'ready' || !state.activeKey ||
      state.draft || state.saving || state.conflict || state.externalChange || !state.deckPages[state.currentPage]) return null
    const { activeKey: key, currentPage: page, lastSeenRevision: revision, contentGeneration: generation } = state
    return { key, page, revision, generation, id: JSON.stringify([key, page, revision, generation]) }
  }

  function cancelPreview() {
    if (previewTimer) clearTimeout(previewTimer)
    previewTimer = null
    pendingPreview = null
    renderingPreview?.controller.abort()
  }

  function invalidateContent() {
    const key = state.activeKey
    const preview = state.projects.find(p => p.key === key)?.preview
    if (key && preview) invalidPreview.set(key, previewStamp(preview))
    failedPreviews.clear()
    state = { ...state, contentGeneration: state.contentGeneration + 1,
      projects: state.projects.map(p => p.key === key ? { ...p, preview: null } : p) }
  }

  /** 一个在途请求与一个最新目标；所有内容/保存/页切换入口共用此调度。 */
  function reconcilePreview() {
    const target = previewTarget()
    const project = state.projects.find(p => p.key === state.activeKey)
    const ready = target && previewViewOf(state.sessionId, project, target.revision, target.page).imageUrl
    const error = target && failedPreviews.get(target.id)
    const desired = target && !ready && !error ? target : null
    if (pendingPreview?.id !== desired?.id) {
      if (previewTimer) clearTimeout(previewTimer)
      previewTimer = null
      pendingPreview = desired
      if (desired && renderingPreview?.target.id !== desired.id) {
        previewTimer = setTimeout(() => { previewTimer = null; void runPreview() }, 600)
      }
    }
    state = { ...state, previewStatus: !target ? 'editing' : error ? 'error' : ready ? 'ready'
      : renderingPreview?.target.id === target.id ? 'rendering' : 'waiting', previewError: error || null }
  }

  async function runPreview() {
    if (renderingPreview || !pendingPreview || previewTimer) return
    const target = pendingPreview
    if (previewTarget()?.id !== target.id) return
    const controller = new AbortController()
    const request = { target, controller }
    renderingPreview = request
    state = { ...state, previewStatus: 'rendering', previewError: null }
    emit()
    try {
      const result = await api.renderPreview(state.sessionId, target.key, target.page + 1, target.revision, controller.signal)
      if (controller.signal.aborted || previewTarget()?.id !== target.id) return
      if (result.revision !== target.revision || result.preview.revision !== target.revision ||
        (lastFingerprint && result.preview.fingerprint !== lastFingerprint) ||
        !result.preview.images.some(image => image.page === target.page + 1)) throw new Error('成品预览与当前页版本不一致')
      lastFingerprint = result.preview.fingerprint
      patch({ projects: state.projects.map(p => p.key === target.key ? { ...p, preview: result.preview } : p) })
    } catch (error) {
      if (controller.signal.aborted || previewTarget()?.id !== target.id) return
      // StalePreview 也记为本目标失败；只有新内容目标或显式重试才能再调度。
      failedPreviews.set(target.id, (error as Error).message || '成品预览生成失败')
    } finally {
      if (renderingPreview === request) renderingPreview = null
      reconcilePreview()
      emit()
      if (pendingPreview && !previewTimer) void runPreview()
    }
  }
  /**
   * 状态条提示。普通 info 2.6s / error 5s 自动消；opts.lingerMs 可定制
   * （导出成功要给人留出点开「打开方式」的时间，10s）。
   * opts.file 挂上主机侧可打开的导出产物路径。
   */
  const toast = (text: string, kind: Toast['kind'] = 'info', opts?: { file?: string; lingerMs?: number }) => {
    if (disposed) return
    toastSeq += 1
    const id = toastSeq
    patch({ toast: { id, text, kind, file: opts?.file } })
    const timer = setTimeout(
      () => {
        toastTimers.delete(timer)
        if (state.toast && state.toast.id === id) patch({ toast: null })
      },
      opts?.lingerMs ?? (kind === 'error' ? 5000 : 2600),
    )
    toastTimers.add(timer)
  }

  /**
   * 打开 / 切到某个工程：GET /project 拉整棵 deck（面板据此画 ThumbStrip + Stage）。
   * 草稿 / 冲突 / 外部修改横幅一同清零（draft 本来就是 per 工程的状态）。
   * 点同一条 = noop；`force` 时同一工程也重拉（采用外部修改 / 采用服务端版本），并保留当前页位置。
   * 失败 → 挂 status:error + toast，不改 activeKey。
   */
  async function switchProject(key: string, options: { force?: boolean } = {}): Promise<boolean> {
    if (!key) return true
    const reload = key === state.activeKey
    if (reload && !options.force) return true
    const request = ++projectRequest
    switchingProject = true
    cancelPreview()
    state = { ...state, contentGeneration: state.contentGeneration + 1 }
    try {
      const res = await api.project(state.sessionId, key)
      if (disposed || request !== projectRequest) return false
      switchingProject = false
      lastFingerprint = undefined
      patch({
        status: 'ready',
        activeKey: key,
        projects: state.projects.some(p => p.key === key) ? state.projects : [...state.projects, { key, dir: res.dir, preview: null }],
        manifest: res.manifest,
        historyCursor: res.manifest.historyCursor,
        deck: res.deck,
        deckPages: Array.isArray(res.deck?.pages) ? res.deck.pages : [],
        currentPageData: null,
        currentPageRevision: -1,
        lastSeenRevision: res.revision,
        currentPage: reload
          ? Math.max(0, Math.min(state.currentPage, (Array.isArray(res.deck?.pages) ? res.deck.pages.length : 1) - 1))
          : 0,
        selection: null,
        draft: null,
        conflict: null,
        externalChange: null,
        pagesAst: {},
      })
      return true
    } catch (error) {
      if (disposed || request !== projectRequest) return false
      switchingProject = false
      const message = `打开工程失败：${(error as Error).message}`
      patch({ status: 'error', error: message })
      toast(message, 'error')
      return false
    }
  }

  /**
   * 轮询每次带回的 whole-session state 都走这里。
   * 轮询状态应用的四条规则：
   *   1. projects / canUndo / canRedo 直接刷；
   *   2. activeKey **只升不降**：轮询发现 host 的活动 key 变了 → 有草稿亮
   *      「外部已修改」、没草稿就切过去；本地没 activeKey（空面板）时跟着 host 走；
   *   3. activeKey 没变但 revision 变了 → 同样无 draft 静默重载、有 draft 亮提示；
   *   4. host 的 active 空了：若本地有草稿，不清面板——draft 属于人，轮询没资格收。
   */
  async function applyPoll(st: StatePayload, generation = state.contentGeneration) {
    if (disposed || switchingProject || generation !== state.contentGeneration) return
    const projects = Array.isArray(st.projects) ? st.projects : []
    const nextKey = st.activeKey ?? null
    // manifest 是「如果当前有 activeKey，就带上它的 revision」的轮廓（供「外部修改」判对）。
    const nextRevision = nextKey && st.manifest ? st.manifest.revision : -1
    // 保存期间的磁盘状态可能是本次写入回声；保存响应负责推进基线。
    if (state.saving || (nextKey === state.activeKey && nextRevision < state.lastSeenRevision)) return

    const patchBase: Partial<PptState> = {
      // 不保留 error：applyPoll 只在 /state 成功时被调用（失败走 init/轮询的 catch，根本到不了这里），
      // 一次成功的轮询就是「宿主恢复」的信号——重启竞态里 init 撞 400 后，这里负责把人救回面板，
      // 否则错误屏会一直挂到用户手动点「重试」。
      status: projects.length || nextKey ? 'ready' : 'empty',
      error: null,
      projects: projects.map(p => {
        const preview = p.preview
        if (preview && (invalidPreview.get(p.key) === previewStamp(preview) ||
          (p.key === nextKey && st.manifest?.fingerprint && preview.fingerprint !== st.manifest.fingerprint))) return { ...p, preview: null }
        const local = state.projects.find(item => item.key === p.key)?.preview
        // 相同内容的轮询可能先于渲染完成发出；已有索引保持到真实内容变化。
        if (!preview && local && p.key === nextKey && local.fingerprint === st.manifest?.fingerprint && local.revision === nextRevision) return { ...p, preview: local }
        return p
      }),
      openRequestId: st.openRequests?.find(r => r.key === nextKey && !(state.activeKey !== nextKey && (state.draft || state.conflict)))?.requestId,
      // canUndo/canRedo 由宿主 /state 的 manifest 轮廓给出（activeKey 工程才有意义）。
      canUndo: Boolean(st.manifest?.canUndo),
      canRedo: Boolean(st.manifest?.canRedo),
    }

    if (nextKey !== null && st.manifestError) {
      // 活动工程存在但读不出来（deck.pptd 解析失败、manifest 损坏等）：显示原因，而不是空工作台。
      patch({ ...patchBase, status: 'error', error: `工程读取失败：${st.manifestError}` })
      return
    }

    if (nextKey === null) {
      // host 说本会话没有活动工程：本地若**正好也没有**，就只是空面板；若有，是人正在编辑
      // 的工程（模型已改走/关掉那份了）——留着面板、亮「外部已修改」，不许把 draft 踹掉。
      if (state.activeKey) {
        patch({ ...patchBase, externalChange: { revision: state.lastSeenRevision } })
        return
      }
      patch(patchBase)
      return
    }

    const switched = state.activeKey !== nextKey
    if (switched) {
      if (state.activeKey && (state.draft || state.conflict)) {
        patch({ ...patchBase, externalChange: { revision: nextRevision } })
        return
      }
      if (!await switchProject(nextKey)) return
      // switchProject 里已经 patch 了 activeKey / revision；这里补轮询数据即可
      lastFingerprint = st.manifest?.fingerprint
      patch(patchBase)
      return
    }

    // 指纹包含同修订号合并编辑，修订号只用于乐观锁。
    const fingerprint = st.manifest?.fingerprint
    const contentChanged = Boolean(fingerprint && lastFingerprint && fingerprint !== lastFingerprint)
    if (nextRevision > state.lastSeenRevision || contentChanged) {
      if (state.draft || state.conflict) {
        patch({ ...patchBase, externalChange: { revision: nextRevision } })
        return
      }
      invalidateContent()
      lastFingerprint = fingerprint
      patch({
        ...patchBase,
        lastSeenRevision: nextRevision,
        historyCursor: st.manifest!.historyCursor,
        currentPageData: null,
        currentPageRevision: -1,
        pagesAst: {},
      })
      void actions.ensurePageLoaded()
      // revision 前进说明别人写过磁盘：可能加了页/删了页/换了序，页清单与 meta 得重拉，
      // 否则 ThumbStrip 按旧索引渲染、页数停在旧值。
      void actions.syncProjectPages()
      return
    }

    if (!state.draft && !state.saving && fingerprint) lastFingerprint = fingerprint
    patch({ ...patchBase, ...(st.manifest && !state.externalChange && !state.conflict ? { historyCursor: st.manifest.historyCursor } : {}) })
  }

  /**
   * 把草稿里的 op 送出去（不传参 = 刷整个草稿）。
   * 409 → 挂冲突横幅 + **草稿不动**（用户拿到横幅再决定），不要顺手把草稿清了；
   * 成功只剪掉「这一批」已送出的 op——在飞期间用户可能又 stage 了新 op，草稿已是另一个
   * 对象了，所以按发送时捕获的 ops 长度剪枝，残余换到新基线后重排一次 flush。
   */
  async function flush(): Promise<boolean> {
    if (!state.activeKey || !state.draft || !state.draft.ops.length) return false
    if (state.conflict) return false // 冲突未决不再重试：每个新 op 就再撞一次 409
    if (state.externalChange) return false // 本地 revision 已过期，写出去必然 409
    if (state.saving) {
      // 上一批还在飞：只记「还有草稿要送」，交给成功分支收尾时重排 flush。
      // 不能只 return——防抖 timer 已经响过、不会再来一次，否则在飞期间攒下的 op
      // 要等到用户下一次编辑才发得出去。
      flushPending = true
      return false
    }
    const key = state.activeKey
    const base = state.draft.baseRevision
    // 捕获发送时的数组与长度：await 之后 state.draft 可能已经追加了新 op（另一个对象）。
    const ops = state.draft.ops
    const sent = ops.length
    patch({ saving: true })
    try {
      // eslint-disable-next-line no-use-before-define -- flush 是 actions 共用入口
      const res = await api.edit(state.sessionId, key, base, ops)
      // 在飞期间有没有人又调了 flush（即攒下了新 op）；之后要据此重排一次。
      const morePending = flushPending
      flushPending = false
      if (state.activeKey !== key) {
        // 期间切了工程：这一批的 revision 属于旧工程，不落回当前状态。
        patch({ saving: false })
        return false
      }
      const preview = state.projects.find(p => p.key === key)?.preview
      invalidateContent()
      lastFingerprint = undefined
      const rest = state.draft && state.draft.ops.length > sent ? state.draft.ops.slice(sent) : []
      patch({
        saving: false,
        projects: preview ? state.projects.map(p => p.key === key ? { ...p, preview: null } : p) : state.projects,
        lastSeenRevision: res.revision,
        historyCursor: res.historyCursor,
        // 残余（在飞期间新 stage 的 op）换到新基线继续挂着；没有残余才清空草稿。
        draft: rest.length ? { baseRevision: res.revision, ops: rest } : null,
        conflict: null,
        externalChange: null,
      })
      const warnings = res.warnings ?? []
      if (warnings.length) {
        // 服务端把没应用上的 op 放在 warnings 里回来：不报出来用户会以为全都生效了。
        toast(
          warnings.length > 1
            ? `已保存，但有 ${warnings.length} 条提示，首条：${warnings[0]}`
            : `已保存，但有提示：${warnings[0]}`,
          'info',
        )
      }
      // 编辑成功 => 磁盘变了。
      // 结构性 op 改 deck.pages 的页序与数量，pagesAst 按索引缓存会直接错位 → 清缓存重拉。
      // 属性级 op（update_element 等）：**不清缓存**——旧 AST 留在屏上继续渲染，后台静默
      // 重拉、到位后原位替换。清空再拉会让画布闪一次空白（用户看到的「弹动」）。
      const structural = ops.some(
        (op) => op && typeof op === 'object' && STRUCTURAL_OPS.has(String((op as { op?: unknown }).op ?? '')),
      )
      if (structural) {
        patch({ currentPageData: null, currentPageRevision: -1, pagesAst: {} })
        void actions.ensurePageLoaded(true)
      } else {
        // 强制重拉：同 session 30s 内的连写会「并进」同一份快照（history.ts 的
        // merge window），revision **不前进**——只比 revision 会让第二笔之后的
        // 改动永远刷不到屏上（「保存一次之后就改不动了」）。
        void actions.ensurePageLoaded(true)
        void actions.ensurePageAst(state.currentPage, true)
        void actions.ensureAllPages()
      }
      void actions.syncProjectPages()
      // 在飞期间攒过新 op：基线已经推到 res.revision，按新基线再刷一次。
      if (morePending && rest.length) {
        if (disposed) void flush()
        else scheduleFlush()
      }
      return true
    } catch (error) {
      flushPending = false
      if (error instanceof ConflictError) {
        patch({ saving: false, conflict: { revision: error.revision } })
        return false
      }
      patch({ saving: false })
      toast(`保存失败：${(error as Error).message}`, 'error')
      return false
    }
  }

  async function refreshState() {
    const generation = state.contentGeneration
    try {
      const st = await api.state(state.sessionId)
      await applyPoll(st, generation)
    } catch { /* 下次轮询继续同步宿主状态。 */ }
  }

  /** 丢弃本地状态后按磁盘重载活动工程：deck、修订基线、当前页与全部缩略图一并刷新。 */
  async function reloadActive(): Promise<void> {
    const key = state.activeKey
    if (!key) return
    if (!(await switchProject(key, { force: true }))) return
    void actions.ensurePageLoaded(true)
    void actions.syncProjectPages()
  }

  const actions = {
    /**
     * 让正在 edit 的动作之前来一次：把 draft 刷成已提交（undo/redo 之前一笔 op 得先进 .history，
     * 不然 .history 看到的是「draft 不在历史里」时的旧游标；操作然后就会变成把还没提交的东西撤回）。
     */
    async applyDraft() {
      if (stageTimer) {
        clearTimeout(stageTimer)
        stageTimer = null
      }
      if (!state.draft) return true
      return flush()
    },

    /** 面板挂载时初始化：拉一次 /state，把 projects 与 active 排进 store。 */
    async init() {
      if (disposed) return
      try {
        patch({ status: 'loading', error: null, loadingHint: null })
        const st = await api.state(state.sessionId)
        // 成功：竞态预算清零，下一次失败重新计时。
        sessionRaceSince = -1
        await applyPoll(st)
      } catch (error) {
        if (disposed) return
        const message = (error as Error).message
        if (message.includes('无法解析会话工作目录')) {
          const now = Date.now()
          if (sessionRaceSince < 0) sessionRaceSince = now
          if (now - sessionRaceSince <= SESSION_RACE_BUDGET_MS) {
            // 等过 3 秒还没好，把提示从「正在打开工作台」换成「宿主正在就绪」，
            // 让用户知道没卡死，只是宿主还没登记完这个会话。
            const waited = now - sessionRaceSince
            patch({
              status: 'loading',
              error: null,
              loadingHint: waited >= 3000 ? '宿主正在就绪，请稍候…' : null,
            })
            if (sessionRaceTimer) clearTimeout(sessionRaceTimer)
            sessionRaceTimer = setTimeout(() => {
              sessionRaceTimer = null
              void actions.init()
            }, SESSION_RACE_RETRY_MS)
            return
          }
        }
        patch({ status: 'error', error: message, loadingHint: null })
      }
    },

    /** 轮询入口（index.tsx 的定时器调它）。 */
    applyPoll,

    /**
     * Inspector 换图按钮：POST /media/upload（宿主给文件名与白名单），response 的 src 拿来
     * 发 update_element set src（op 入队 = 同一杆）。
     */
    async uploadMedia(payload: { name?: string; mime?: string; data: string }) {
      if (!state.activeKey) throw new Error('还没有打开工程')
      return api.uploadMedia(state.sessionId, state.activeKey, payload)
    },

    /** Stage 元素翻索引：updateElement(id,patch) 的便捷版，直接 stage。 */
    async updateElement(elementId: string, patch: Record<string, unknown>) {
      if (!state.activeKey) return false
      const page = state.currentPage
      if (page < 0) return false
      const pagePath = state.deckPages[page]
      if (!pagePath) return false
      return actions.stage({ op: 'update_element', page: pagePath, elementId, patch })
    },

    /** ThumbStrip 拖拽页序 → move_page op。 */
    async movePage(pagePath: string, toIndex: number) {
      return actions.stage({ op: 'move_page', page: pagePath, toIndex })
    },

    /** ThumbStrip 复制按钮 → page_duplicate op。 */
    async duplicatePage(pagePath: string) {
      return actions.stage({ op: 'page_duplicate', page: pagePath })
    },

    /** ThumbStrip 删除按钮 → remove_page op。 */
    async removePage(pagePath: string) {
      return actions.stage({ op: 'remove_page', page: pagePath })
    },

    /** ThumbStrip 顶上的 「+ 新页」 → add_page op。 */
    async addPage() {
      return actions.stage({ op: 'add_page', content: { elements: [] } })
    },

    /** 「最近仓库」点一条项目：等保存 flush 了再切，免得丢 op。 */
    async openProject(key: string) {
      if (!key || key === state.activeKey) return
      if (state.draft || state.conflict) {
        toast('先处理上方的冲突/外部修改，再切工程', 'error')
        return
      }
      await switchProject(key)
    },

    /**
     * ThumbStrip 的点选走这里：翻页不动磁盘、也不动 revision，
     * 只更新屏上的 currentPage（草稿是 per 工程、不是 per 页，不用清）。
     * 顺带把页缓存打上过期标记——面板想看就得重新拉（翻页 → GET /page）。
     */
    setPage(page: number) {
      if (page === state.currentPage) return
      const cached = state.pagesAst[page]
      const valid = cached?.revision === state.lastSeenRevision
      patch({ currentPage: page, selection: null, currentPageData: valid ? cached.page : null,
        currentPageRevision: valid ? cached.revision : -1 })
      void actions.ensurePageLoaded()
    },

    /**
     * Stage/ElementOverlay/TextEditor 都需要页上的元素清单：
     * 走这里拉（已经有就复用，revision 过了就重拉）。
     * `force`：保存成功后按服务器页面重新加载。
     */
    async ensurePageLoaded(force = false): Promise<void> {
      if (!state.activeKey) return
      const page = state.currentPage
      if (page < 0 || page >= state.deckPages.length) {
        patch({ currentPageData: null, currentPageRevision: -1 })
        return
      }
      // force=true：调用方（保存成功后）知道磁盘变了，但 revision 可能没动。
      if (!force && state.currentPageData !== null && state.currentPageRevision === state.lastSeenRevision) return
      const key = state.activeKey
      const path = state.deckPages[page]
      const request = ++pageRequest
      const generation = state.contentGeneration
      const current = () => !disposed && generation === state.contentGeneration && request === pageRequest && state.currentPage === page && state.activeKey === key && state.deckPages[page] === path
      try {
        const res = await api.page(state.sessionId, key, path)
        if (!current() || res.revision < state.lastSeenRevision) return
        patch({ currentPageData: res.page, currentPageRevision: res.revision })
      } catch (error) {
        if (!current()) return
        patch({ currentPageData: null, currentPageRevision: -1 })
        toast(`第 ${page + 1} 页载入失败：${(error as Error).message}`, 'error')
      }
    },

    /** 空数组表示编辑画布上的空白。 */
    setSelection(ids: string[]) {
      patch({ selection: { page: state.currentPage, ids } })
    },

    exitCanvasEdit() {
      patch({ selection: null })
    },

    /** 工作台的媒体地址由活动工程的宿主路由提供。 */
    mediaUrl(src: string): string {
      const key = state.activeKey
      return key ? canvasMediaUrl(src, path => api.mediaUrl(state.sessionId, key, path)) : ''
    },

    /**
     * 拉某一页的 AST 进 pagesAst 缓存（ThumbStrip 的 DOM 缩略图按页渲染用）。
     * 已有缓存且 revision 未变则复用；失败静默（缩略图退化为占位）。
     * 竞态守卫：捕获请求时的 activeKey，响应回来比对——切了工程就把旧响应丢掉。
     * 并发守卫：同一页同时被滚动与选中触发时只发一次（in-flight 集合，force 与普通请求分开记）。
     */
    async ensurePageAst(pageIndex: number, force = false): Promise<void> {
      if (!state.activeKey) return
      if (pageIndex < 0 || pageIndex >= state.deckPages.length) return
      const hit = state.pagesAst[pageIndex]
      // 保存后从服务端重读页面。
      if (!force && hit && hit.revision === state.lastSeenRevision) return
      const key = state.activeKey
      const path = state.deckPages[pageIndex]
      const generation = state.contentGeneration
      const inflightKey = `${force ? 'force' : 'auto'}:${key}#${pageIndex}:${generation}`
      if (astInflight.has(inflightKey)) return
      astInflight.add(inflightKey)
      try {
        const res = await api.page(state.sessionId, key, path)
        if (disposed || state.activeKey !== key || state.contentGeneration !== generation || state.deckPages[pageIndex] !== path) return
        patch({
          pagesAst: { ...state.pagesAst, [pageIndex]: { page: res.page, revision: res.revision } },
        })
      } catch {
        /* 单页失败不阻断整列缩略图 */
      } finally {
        astInflight.delete(inflightKey)
      }
    },

    /** 并行拉齐所有页 AST（打开工程 / revision 变化后，ThumbStrip 一次性渲染整列）。 */
    async ensureAllPages(force = false): Promise<void> {
      if (!state.activeKey) return
      await Promise.all(state.deckPages.map((_, i) => actions.ensurePageAst(i, force)))
    },

    /**
     * 重拉 /project 同步页清单：add/remove/move_page 之后 deck.pages 会变。
     * 只刷新 deck/deckPages——lastSeenRevision 的权威是 /edit 响应（flush 已推进），
     * 这里不覆盖（否则一个迟到的旧 project 响应会把 revision 拽回去）。
     * 失败静默：轮询只在 revision 前进的分支里顺带调用本函数，所以这里失败就是静默丢一次，
     * 要等下一次有人写盘（或下一次 save 成功）才会再拉。
     */
    async syncProjectPages(): Promise<void> {
      const key = state.activeKey
      if (!key || disposed) return
      const generation = state.contentGeneration
      try {
        const res = await api.project(state.sessionId, key)
        if (disposed || state.activeKey !== key || state.contentGeneration !== generation) return
        patch({
          deck: res.deck,
          deckPages: Array.isArray(res.deck?.pages) ? res.deck.pages : [],
        })
      } catch {
        /* 同步失败静默：页清单短暂停在旧值，下次写盘后重拉 */
      }
    },

    /**
     * 累积一杆 op（TextEditor 提交、ThumbStrip 页操作都走这里）：
     * 只是先记入草稿 + 亮「save」，不立即 flush。草稿落地有三条路：
     * ①防抖窗口到期（scheduleFlush，见 STAGE_DEBOUNCE_MS）；②撤销/重做/导出前
     * 主动调 applyDraft；③面板卸载时 dispose 里的 flushNow 兜底。
     */
    async stage(op: unknown) {
      if (!state.activeKey) {
        toast('还没有打开工程', 'error')
        return false
      }
      if (state.conflict) {
        toast('先处理上方的冲突再改', 'error')
        return false
      }
      invalidateContent()
      patch(
        state.draft
          ? { draft: { ...state.draft, ops: [...state.draft.ops, op] } }
          : { draft: { baseRevision: state.lastSeenRevision, ops: [op] } },
      )
      // 不立即 flush：打字每次 onChange 都走 stage，若立即送就会「每敲一字整栏
      // 闪一下」。攒 400ms 再送（见下面的 stageTimer）；期间用户继续打字会顺延窗口。
      // 合批不丢最后一笔靠的下游：撤销/重做/导出前会先 applyDraft，面板卸载时 dispose
      // 里还有 flushNow 兜底。
      scheduleFlush()
      return true
    },

    /** 「撤回」：先刷 draft（撤回只追加，不清空），再调 POST /undo。 */
    async undo() {
      if (!state.activeKey) return
      if (!(await actions.applyDraft())) return
      if (!state.canUndo) return
      const key = state.activeKey
      try {
        const res = await api.undo(state.sessionId, key, state.lastSeenRevision)
        if (disposed || state.activeKey !== key) return
        invalidateContent()
        lastFingerprint = undefined
        patch({
          lastSeenRevision: res.revision,
          historyCursor: res.historyCursor,
          conflict: null,
          externalChange: null,
          currentPageData: null,
          currentPageRevision: -1,
          pagesAst: {},
          // 乐观更新按钮态：undo 成功后游标下降，前方必有快照可重做
          canUndo: false,
          canRedo: true,
        })
        void actions.ensurePageLoaded()
        void actions.syncProjectPages()
        void refreshState()
        toast('已撤销', 'info')
      } catch (error) {
        if (error instanceof ConflictError) {
          patch({ conflict: { revision: error.revision } })
          return
        }
        toast(`撤销失败：${(error as Error).message}`, 'error')
      }
    },

    async redo() {
      if (!state.activeKey) return
      if (!(await actions.applyDraft())) return
      if (!state.canRedo) return
      const key = state.activeKey
      try {
        const res = await api.redo(state.sessionId, key, state.lastSeenRevision)
        if (disposed || state.activeKey !== key) return
        invalidateContent()
        lastFingerprint = undefined
        patch({
          lastSeenRevision: res.revision,
          historyCursor: res.historyCursor,
          conflict: null,
          externalChange: null,
          currentPageData: null,
          currentPageRevision: -1,
          pagesAst: {},
          // redo 成功后游标必 > 0；是否还能继续重做以宿主 /state 为准，立即拉一次校准按钮态
          canUndo: true,
          canRedo: false,
        })
        void actions.ensurePageLoaded()
        void actions.syncProjectPages()
        void refreshState()
        toast('已重做', 'info')
      } catch (error) {
        if (error instanceof ConflictError) {
          patch({ conflict: { revision: error.revision } })
          return
        }
        toast(`重做失败：${(error as Error).message}`, 'error')
      }
    },

    /**
     * 「恢复到历史版本」：与 undo/redo 同为游标移动，只是目标显式（版本历史抽屉用）。
     * baseRevision 取 lastSeenRevision——和编辑同一条修订基线；409 时亮冲突横幅。
     */
    async restoreRevision(revision: number): Promise<boolean> {
      if (!state.activeKey) return false
      if (!(await actions.applyDraft())) return false
      const key = state.activeKey
      try {
        const res = await api.restoreHistory(state.sessionId, key, revision, state.lastSeenRevision)
        if (disposed || state.activeKey !== key) return false
        invalidateContent()
        lastFingerprint = undefined
        patch({
          lastSeenRevision: res.revision,
          historyCursor: res.historyCursor,
          conflict: null,
          externalChange: null,
          currentPageData: null,
          currentPageRevision: -1,
          pagesAst: {},
          selection: null,
          canUndo: revision > 0,
          canRedo: true,
        })
        void actions.ensurePageLoaded()
        void actions.syncProjectPages()
        void refreshState()
        toast(`已恢复到第 ${res.historyCursor} 版`, 'info')
        return true
      } catch (error) {
        if (error instanceof ConflictError) {
          patch({ conflict: { revision: error.revision } })
        }
        toast(`恢复失败：${(error as Error).message}`, 'error')
        return false
      }
    },

    /**
     * 「导出 .pptx」：宿主把 pptx 落到工程目录 `export/` 下，回相对路径 + 字节数。
     * 不走浏览器下载——桌面外壳的下载没有可回读的落点，磁盘上的文件才是确定的结果，
     * 所以这里只报告落点（store 不碰 DOM）。
     */
    async exportDeck(): Promise<{ relativePath: string; filename: string } | null> {
      if (!state.activeKey) return null
      try {
        const saved = await api.exportPptxToProject(state.sessionId, state.activeKey)
        const kb = Math.max(1, Math.round(saved.bytes / 1024))
        toast(`已导出 ${saved.relativePath || saved.filename}（${kb} KB）`, 'info', {
          file: saved.absolutePath || undefined,
          lingerMs: 10000,
        })
        return saved
      } catch (error) {
        toast(`导出失败：${(error as Error).message}`, 'error')
        return null
      }
    },

    /**
     * 「重载」横幅上的确认：用户点头把外部修订拉进来，**丢掉本地 draft**。
     * 只在「外部已修改」横幅上出现——那是它唯一存在的意义。
     */
    async acceptExternal() {
      patch({ externalChange: null, draft: null, conflict: null })
      await reloadActive()
    },

    /** 「冲突」横幅上的「采用服务端版本」：清冲突 + 清草稿，重载磁盘上的样子。 */
    async resolveConflictTheirs() {
      patch({ conflict: null, draft: null })
      await reloadActive()
    },

    /** 面板挂载态只控制成品预览，保留工程与未提交草稿。 */
    setPreviewEnabled(enabled: boolean) {
      if (disposed) return
      previewEnabled = enabled
      if (!enabled) cancelPreview()
      reconcilePreview()
      emit()
    },
    retryPreview() {
      const target = previewTarget()
      if (!target) return
      failedPreviews.delete(target.id)
      reconcilePreview()
      emit()
    },
    previewImageFailed(url?: string) {
      const target = previewTarget()
      if (!target) return
      const project = state.projects.find(p => p.key === target.key)
      if (url && previewViewOf(state.sessionId, project, target.revision, target.page).imageUrl !== url) return
      failedPreviews.set(target.id, '成品预览图片载入失败')
      const preview = project?.preview
      if (preview) invalidPreview.set(target.key, previewStamp(preview))
      patch({ projects: state.projects.map(p => p.key === target.key ? { ...p, preview: null } : p) })
    },
    flush,
    toast,
  }

  return {
    getSnapshot: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    actions,
    dispose() {
      if (disposed) return
      disposed = true
      projectRequest += 1
      cancelPreview()
      // 关闭面板/销毁 store：防抖窗里可能还压着没送出去的 op，先把最后一笔送掉再清 timer。
      // 冲突未决时不发——那必然再撞一次 409，草稿要留着让用户在横幅上决定。
      // 不 await：调用方是同步的卸载路径，请求由面板宿主侧继续跑完。
      if (state.draft && state.draft.ops.length && !state.conflict) void flushNow()
      for (const timer of toastTimers) clearTimeout(timer)
      toastTimers.clear()
      if (stageTimer) {
        clearTimeout(stageTimer)
        stageTimer = null
      }
      if (sessionRaceTimer) {
        clearTimeout(sessionRaceTimer)
        sessionRaceTimer = null
      }
      listeners.clear()
    },
  }
}

export type PptStore = ReturnType<typeof createPptStore>
