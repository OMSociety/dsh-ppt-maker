/**
 * 工具结果按 output.schema 做值级校验（测试用）。
 *
 * 覆盖宿主 output.schema 允许的关键词子集：type / properties / required / items /
 * enum / const / oneOf / additionalProperties。返回违规路径列表，空数组即通过。
 */

import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'
import { EventEmitter } from 'node:events'
import type { ToolDef } from '../../src/tools/shared.js'

type Json = Record<string, unknown>

/** 用 RC.1 原生根校验插件定义，按调用 Agent 查询，而不是读取无作用域的目录。 */
export function toolHost(cwd: string, id = 's-e2e') {
  const tools = new NativeToolRegistry()
  const agent = { session: { id, requestHeader: () => undefined } }
  const events = new EventEmitter()
  const skills: unknown[] = []
  const cleanups: Array<() => void> = []
  const ctx = {
    tools,
    agents: { get: (key: string) => key === id ? agent : undefined, list: () => [agent] },
    sessions: { get: (key: string) => key === id ? { header: { cwd } } : undefined },
    skills: { register: (def: unknown) => { skills.push(def); return () => skills.splice(skills.indexOf(def), 1) } },
    on(event: string, handler: (...args: never[]) => void) {
      const listener = handler as (...args: unknown[]) => void
      events.on(event, listener)
      return () => { events.off(event, listener) }
    },
    effect(fn: () => void | (() => void)) {
      const off = fn()
      if (off) cleanups.push(off)
    }
  }
  const reveal = () => events.emit('tools/result', { agent, name: 'skill', arguments: { name: 'ppt-maker' } }, { isError: false })
  const get = (name: string) => tools.get(name, agent) as ToolDef | undefined
  async function call(name: string, args: Json): Promise<Json & { ok: boolean }> {
    const tool = get(name)
    if (!tool) throw new Error(`Agent 无法调用 ${name}`)
    const value = await tool.execute(args, { agent })
    const issues = schemaViolations(value, tool.output.schema)
    if (issues.length) throw new Error(`${name}: ${issues.join('; ')}`)
    return value as Json & { ok: boolean }
  }
  const dispose = () => { for (const off of cleanups.splice(0).reverse()) off() }
  return { ctx, agent, events, skills, reveal, get, call, dispose }
}

function typeOf(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'number'
  return typeof value
}

function typeMatches(expected: unknown, value: unknown): boolean {
  const actual = typeOf(value)
  const list = Array.isArray(expected) ? expected : [expected]
  return list.some((t) => t === actual || (t === 'number' && actual === 'integer'))
}

export function schemaViolations(value: unknown, schema: unknown, at = '$'): string[] {
  if (typeof schema !== 'object' || schema === null) return []
  const s = schema as Json
  const out: string[] = []
  if (Array.isArray(s.oneOf)) {
    const passing = s.oneOf.filter((branch) => schemaViolations(value, branch, at).length === 0)
    if (passing.length !== 1) out.push(`${at}: oneOf 命中 ${passing.length} 个分支`)
    return out
  }
  if (s.type !== undefined && !typeMatches(s.type, value)) {
    return [`${at}: 期望 ${JSON.stringify(s.type)}，实际 ${typeOf(value)}`]
  }
  if (s.const !== undefined && JSON.stringify(value) !== JSON.stringify(s.const)) out.push(`${at}: 期望常量 ${JSON.stringify(s.const)}`)
  if (Array.isArray(s.enum) && !s.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) {
    out.push(`${at}: 不在 enum ${JSON.stringify(s.enum)}`)
  }
  if (typeOf(value) === 'object') {
    const obj = value as Json
    const props = (s.properties ?? {}) as Json
    for (const key of (s.required as string[] | undefined) ?? []) {
      if (!(key in obj) || obj[key] === undefined) out.push(`${at}.${key}: 必填字段缺失`)
    }
    for (const [key, v] of Object.entries(obj)) {
      if (v === undefined) continue
      if (key in props) out.push(...schemaViolations(v, props[key], `${at}.${key}`))
      else if (s.additionalProperties === false) out.push(`${at}.${key}: schema 未声明该字段`)
      else if (typeof s.additionalProperties === 'object') out.push(...schemaViolations(v, s.additionalProperties, `${at}.${key}`))
    }
  }
  if (Array.isArray(value) && s.items !== undefined) {
    value.forEach((item, i) => out.push(...schemaViolations(item, s.items, `${at}[${i}]`)))
  }
  return out
}

/**
 * schema 声明了但真实成功返回从未出现过的顶层字段（跨多次调用累计）。
 * 用来抓「schema 宣称有、实现早已不返回」的漂移。
 */
export function neverReturnedFields(schema: unknown, successes: unknown[]): string[] {
  const props = Object.keys(((schema as Json | null)?.properties ?? {}) as Json)
  const seen = new Set<string>()
  for (const r of successes) {
    for (const [k, v] of Object.entries((r ?? {}) as Json)) if (v !== undefined) seen.add(k)
  }
  return props.filter((p) => !seen.has(p))
}
