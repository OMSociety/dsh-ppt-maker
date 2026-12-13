/**
 * 客户端入口：把 PPT 创客挂到 **官方右侧栏**（`sidebarRightTabs` + `sidebar.right.pane.tab`）。
 *
 * 轮询（3s）承担「宿主 → 浏览器」的唯一推送：
 *   - `openRequest` 出现 → 自动打开/展开面板（模型调 ppt_import / ppt_open 后用户立刻看到）
 *   - `active.revision` 变了 → 通知面板（干净就静默重载，有草稿只亮「外部已修改」）
 *
 * 右侧栏挂载方式与 `dsh-fishpai/client/index.tsx` 一致（同为右侧栏面板）。
 * 两个关键事实：
 *   1. `ctx.inject(deps, cb)` 回调**不是同步执行**的（cordis 在 Fiber._reload 里先
 *      `await Promise.resolve()` 再跑 apply），「注册完同步回头检查」这类判断必然落空；
 *   2. 「界面上当前的会话」在多会话形态里由**右侧栏座位的挂载态**公开
 *      （`ISidebarRight.mounted`），读不到就不能猜（猜错会把别的会话的 openRequest 算到当前头上）。
 */
import * as React from 'react'
import { SkeletonPanel, Title } from './panel'
import { createPptStore, type PptStore } from './store'
import { ensureStyles } from './styles'
import { PptMark } from './icons'
import { api } from './api'

export const name = 'dsh-ppt-maker'

/**
 * 客户端硬依赖：槽位系统（注册面板并提供所属会话）。
 * 右侧栏本身走 `ctx.inject` 的延迟注入——它缺席时面板槽位只是不注册，**不拖垮插件**。
 */
export const inject = ['slots']

const TAB_ID = 'dsh-ppt-maker'
const TAB_KIND = 'ppt'
const POLL_MS = 3000

export function apply(ctx: any): void {
  const stores = new Map<string, PptStore>()
  const disposeStyles = ensureStyles()
  ctx.effect(() => () => disposeStyles(), 'ppt-maker: 面板样式')

  // mounted 是 openTab 实际作用的前台会话。没有挂载时暂停轮询。
  let seat: { mounted: { getSnapshot(): string | undefined }; openTab(kind: string): void } | undefined

  const storeFor = (sessionId: string): PptStore => {
    let store = stores.get(sessionId)
    if (!store) {
      store = createPptStore(sessionId)
      stores.set(sessionId, store)
    }
    return store
  }

  /** 后台保留的面板仍属于槽位指定的会话，不随前台切换重绑。 */
  function PanelHost({ sessionId }: { sessionId: string }) {
    const store = React.useMemo(() => (sessionId ? storeFor(sessionId) : null), [sessionId])
    if (!sessionId || !store) {
      return React.createElement('div', { className: 'ppt-root' }, 'PPT 创客：拿不到当前会话，请在一个会话里打开。')
    }
    return React.createElement(SkeletonPanel, { store })
  }

  // ── 官方右侧栏席位 ─────────────────────────────────────────
  let seatHandle: any = null
  try {
    seatHandle = ctx.inject(['sidebarRightTabs', 'sidebarRight'], (injected: any) => {
      const { sidebarRightTabs: tabs, sidebarRight } = injected

      const disposers: Array<() => void> = []
      disposers.push(
        tabs.register({
          id: TAB_ID,
          kind: TAB_KIND,
          priority: 'extension',
          title: () => 'PPT 工作台',
          guide: [
            {
              // guide 条目契约要求稳定 id：注册时的唯一性检查与渲染 key 都按它走。
              id: 'workbench',
              order: 40,
              title: () => 'PPT 工作台',
              description: () => '逆向导入 / 编辑 / 导出 .pptx；所见即所得',
              // 不给 icon 的话，新标签页的引导列表画一个默认的立方体占位。
              icon: PptMark,
            },
          ],
        }),
      )

      const slots = ctx.slots
      if (slots && typeof slots.inject === 'function') {
        disposers.push(
          slots.inject('sidebar.right.pane.tab', () =>
            slots.register({ name: 'sidebar.right.pane.tab', key: TAB_ID }, PanelHost),
          ),
        )
        disposers.push(
          slots.inject('sidebar.right.pane.tab.title', () =>
            slots.register({ name: 'sidebar.right.pane.tab.title', key: TAB_ID }, Title),
          ),
        )
      }

      seat = sidebarRight

      const dispose = () => {
        for (const off of disposers.reverse()) {
          try {
            off()
          } catch {
            /* 卸载失败不影响其它席位 */
          }
        }
        if (seat === sidebarRight) seat = undefined
      }
      return dispose
    })
  } catch (error) {
    console.warn('[dsh-ppt-maker] 官方右侧栏席位注入失败：', error)
  }

  // ── 轮询：唯一的「宿主 → 页面」推送 ───────────────────────────
  ctx.effect(() => {
    let stopped = false
    let warned = false
    let polling = false
    let lastOpened: string | undefined
    const tick = async () => {
      if (polling || stopped || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) return
      const current = seat
      if (!current) return
      try {
        const sessionId = current.mounted.getSnapshot()
        if (!sessionId) return
        polling = true
        const store = stores.get(sessionId)
        const generation = store?.getSnapshot().contentGeneration
        const st = await api.state(sessionId)
        warned = false
        if (stopped || seat !== current || current.mounted.getSnapshot() !== sessionId || document.visibilityState === 'hidden') return
        const req = st.openRequests?.find((r) => r.key === st.activeKey)
        if (req && req.requestId !== lastOpened) {
          current.openTab(TAB_KIND)
          lastOpened = req.requestId
        }
        if (store === stores.get(sessionId)) await store?.actions.applyPoll(st, generation)
      } catch (error) {
        // 宿主刚起来时路由可能还没注册：每个「未就绪期」只报一次，别每 3 秒刷屏
        if (!warned) {
          warned = true
          console.warn('[dsh-ppt-maker] 轮询失败（宿主路由可能尚未就绪）：', error)
        }
      } finally {
        polling = false
      }
    }
    const timer = setInterval(() => void tick(), POLL_MS)
    void tick()
    return async () => {
      stopped = true
      clearInterval(timer)
      // 席位的 dispose 是异步的（cordis 的 `fiber.dispose(): Promise`）：不 await 的话
      // 面板的槽位注销可能还排在微任务里，紧接着的重新挂载就会撞上旧席位。
      // effect 的清理链本身支持返回 Promise（cordis 会把每个 disposer 串进同一条 then 链）。
      try {
        await seatHandle?.dispose?.()
      } catch {
        /* 席位已随 fiber 销毁时不重复报错 */
      }
      for (const store of stores.values()) store.dispose()
      stores.clear()
    }
  }, 'ppt-maker: 轮询与生命周期')
}
