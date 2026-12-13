import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.js'
import { toolHost } from './__fixtures__/schema-check.js'

const invocation = { type: 'user/message', data: { source: { kind: 'skill-invocation', name: 'ppt-maker' } } }

describe('按 Agent 加载 ppt_*', () => {
  it('模型成功加载只影响调用者，重复加载幂等，卸载和再启用不遗留状态', () => {
    const { ctx, agent, events, reveal, dispose } = toolHost('')
    const child = { session: { id: 'child' } }
    const exec = { name: 'skill', arguments: { name: 'ppt-maker' } }
    apply(ctx)
    events.emit('tools/result', exec, { isError: false })
    events.emit('tools/result', { ...exec, agent }, { isError: true })
    events.emit('tools/result', { ...exec, agent }, {})
    events.emit('tools/result', { ...exec, agent, arguments: { name: 'other' } }, { isError: false })
    expect(ctx.tools.getAll(agent)).toHaveLength(0)
    reveal()
    reveal()
    expect(ctx.tools.getAll(agent)).toHaveLength(12)
    expect(ctx.tools.get('ppt_create', agent)).toBeDefined()
    expect(ctx.tools.getAll(child)).toHaveLength(0)
    expect(ctx.tools.get('ppt_create', { ...agent })).toBeUndefined()
    dispose()
    expect(ctx.tools.getAll()).toHaveLength(0)
    expect(events.eventNames()).toEqual([])
    apply(ctx)
    expect(ctx.tools.getAll(agent)).toHaveLength(0)
    reveal()
    expect(ctx.tools.getAll(agent)).toHaveLength(12)
    dispose()
  })

  it('显式技能调用必须来自当前会话对象；同 ID 的旧会话与普通文本无效', () => {
    const { ctx, agent, events, dispose } = toolHost('')
    apply(ctx)
    events.emit('session/event', { ...agent.session }, invocation)
    events.emit('session/event', agent.session, { type: 'user/message', data: { text: '/ppt-maker' } })
    expect(ctx.tools.getAll(agent)).toHaveLength(0)
    events.emit('session/event', agent.session, invocation)
    expect(ctx.tools.getAll(agent)).toHaveLength(12)
    dispose()
  })

  it('启动和创建 Agent 时只根据其自身请求头恢复，PTC 和空声明不展开', () => {
    const { ctx, agent, events, dispose } = toolHost('')
    const restored = (id: string, tools: unknown) => ({ session: { id, requestHeader: () => ({ tools }) } })
    const resumed = restored('resumed', [{ name: 'ppt_edit' }])
    const fork = restored('fork', [{ name: 'ppt_check' }])
    const ptc = restored('ptc', [{ name: 'run_code' }])
    apply({ ...ctx, agents: { ...ctx.agents, list: () => [agent, resumed] } })
    expect(ctx.tools.getAll(resumed)).toHaveLength(12)
    expect(ctx.tools.getAll(agent)).toHaveLength(0)
    for (const next of [fork, ptc, restored('unknown', [null, { name: 'ppt_unknown' }])]) {
      events.emit('agent/created', { agent: next })
      expect(ctx.tools.getAll(next)).toHaveLength(next === fork ? 12 : 0)
    }
    dispose()
  })

  it('同名冲突使重复挂载明确失败，原工具组仍可正常使用', () => {
    const { ctx, agent, reveal, dispose } = toolHost('')
    apply(ctx)
    expect(() => apply(ctx)).toThrow(/ppt_create/)
    reveal()
    expect(ctx.tools.getAll(agent)).toHaveLength(12)
    dispose()
    expect(ctx.tools.getAll()).toHaveLength(0)
  })
})
