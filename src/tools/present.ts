import { sessionIdOf, type PanelState, type PluginToolCtx } from './shared.js'

export interface PanelPresentation {
  panelOpened: boolean
  panelState: PanelState
  panelReason?: string
  panelKey?: string
}

/** 工程操作与侧栏呈现分别报告；侧栏故障不改变已落盘的工程结果。 */
export async function presentProject(
  ctx: PluginToolCtx,
  exec: unknown,
  cwd: string,
  dir: string,
  options: { open?: boolean; focus?: boolean; wait?: boolean } = {}
): Promise<PanelPresentation> {
  let panelKey: string | undefined
  try {
    const bridge = ctx.pptMaker
    const sessionId = sessionIdOf(exec)
    if (!bridge || !sessionId) {
      return { panelOpened: false, panelState: 'unavailable', panelReason: '当前没有可接收确认的侧栏桥接' }
    }
    const focus = options.open !== false && options.focus === true
    const { key } = bridge.registerProject(sessionId, cwd, dir, focus)
    panelKey = key
    const current = bridge.panelStatus(sessionId, key)
    if (current.state === 'already-open') return { panelOpened: true, panelState: current.state, panelKey }
    if (!focus) return { panelOpened: false, panelState: current.state, panelKey, panelReason: '工程已登记，本次未请求打开侧栏' }
    const request = bridge.requestOpen(sessionId, key)
    if (options.wait !== false && await bridge.waitForPanelOpen(sessionId, key, request.requestId)) {
      return { panelOpened: true, panelState: 'opened', panelKey }
    }
    return { panelOpened: false, panelState: 'pending', panelReason: '已请求打开，尚未收到可见面板的确认', panelKey }
  } catch (error) {
    return { panelOpened: false, panelState: 'unavailable', panelReason: `侧栏桥接失败：${error instanceof Error ? error.message : String(error)}`, panelKey }
  }
}
