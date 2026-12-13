import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import type { ToolDef } from './tools/shared.js'

type Session = { id: string; requestHeader(): { tools?: unknown } | undefined }
type Agent = { session: Session }
type Dispose = () => void

export interface LazyCtx {
  tools: { include(registry: AgentToolRegistry): Dispose }
  agents: { get(id: string): Agent | undefined; list(): readonly Agent[] }
  on(event: string, handler: (...args: never[]) => void): Dispose
}

const skill = 'ppt-maker'

/** 定义一次性加入宿主目录；每个 Agent 的可见集合由宿主注册表按对象身份维护。 */
export function armLazyTools(ctx: LazyCtx, definitions: readonly ToolDef[]): Dispose {
  const registry = new AgentToolRegistry()
  const names = definitions.map(tool => tool.name)
  const reveal = (agent: Agent) => registry.set(agent as Parameters<typeof registry.set>[0], names)
  const restore = (agent: Agent) => {
    // Native 恢复或分叉时可能保留上次的工具声明；PTC 只声明 run_code，须重新加载技能。
    const tools = agent.session.requestHeader()?.tools
    if (Array.isArray(tools) && tools.some(tool => names.includes(tool?.name))) reveal(agent)
  }
  const offs: Dispose[] = []
  const dispose = () => {
    for (const off of offs.splice(0).reverse()) off()
  }
  try {
    // 整组通过宿主的 schema 校验后才发布；同名冲突由 include 拒绝。
    for (const tool of definitions) offs.push(registry.register(tool as Parameters<typeof registry.register>[0]))
    offs.push(ctx.tools.include(registry))
    offs.push(ctx.on('tools/result', (exec: { name: string; agent?: Agent; arguments?: { name?: string } }, result: { isError: boolean }) => {
      if (exec.agent && exec.name === 'skill' && exec.arguments?.name === skill && result.isError === false) reveal(exec.agent)
    }))
    offs.push(ctx.on('session/event', (session: Session, event: { type: string; data: { source?: { kind: string; name?: string } } }) => {
      if (event.type !== 'user/message' || event.data.source?.kind !== 'skill-invocation' || event.data.source.name !== skill) return
      const agent = ctx.agents.get(session.id)
      if (agent?.session === session) reveal(agent)
    }))
    offs.push(ctx.on('agent/created', ({ agent }: { agent: Agent }) => restore(agent)))
    for (const agent of ctx.agents.list()) restore(agent)
    return dispose
  } catch (error) {
    dispose()
    throw error
  }
}
