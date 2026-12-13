import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.js'
import { neverReturnedFields, schemaViolations, toolHost } from './__fixtures__/schema-check.js'

describe('宿主注册契约', () => {
  it('12 个工具通过 RC.1 注册校验，参数可序列化，只有成功值进入渲染', () => {
    const host = toolHost('')
    apply(host.ctx)
    const defs = host.ctx.tools.getAll()
    expect(defs.map(def => def.name).sort()).toEqual([
      'ppt_check', 'ppt_create', 'ppt_edit', 'ppt_export', 'ppt_import', 'ppt_open',
      'ppt_patch', 'ppt_redo', 'ppt_render', 'ppt_svg', 'ppt_themes', 'ppt_undo'
    ])
    for (const def of defs) {
      expect(JSON.parse(JSON.stringify(def.parameters)), def.name).toStrictEqual(def.parameters)
      expect(def.parameters).toMatchObject({ type: 'object' })
      expect(def.output.schema).toMatchObject({ type: 'object', properties: { ok: { type: 'boolean' } } })
      expect(def.output.schema.required, def.name).toContain('ok')
      expect(schemaViolations({ ok: false }, def.output.schema), def.name).toContain('$.ok: 期望常量 true')
      const blocks = def.output.render({}, { ok: true })
      expect(blocks[0], def.name).toMatchObject({ type: 'text', text: expect.any(String) })
      expect(JSON.parse(JSON.stringify(blocks))).toStrictEqual(blocks)
    }
    host.dispose()
  })

  it('值级 schema 校验器自身有效：缺必填、类型错、未声明字段都报出来', () => {
    const schema = {
      type: 'object',
      required: ['ok', 'path'],
      additionalProperties: false,
      properties: { ok: { type: 'boolean' }, path: { type: 'string' }, n: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } } }
    }
    expect(schemaViolations({ ok: true, path: 'a', n: 1, tags: ['x'] }, schema)).toEqual([])
    expect(schemaViolations({ ok: true }, schema)).toEqual(['$.path: 必填字段缺失'])
    expect(schemaViolations({ ok: true, path: 'a', n: 1.5 }, schema)[0]).toContain('$.n')
    expect(schemaViolations({ ok: true, path: 'a', tags: [1] }, schema)[0]).toContain('$.tags[0]')
    expect(schemaViolations({ ok: true, path: 'a', extra: 1 }, schema)).toEqual(['$.extra: schema 未声明该字段'])
    expect(neverReturnedFields(schema, [{ ok: true, path: 'a' }])).toEqual(['n', 'tags'])
  })
})
