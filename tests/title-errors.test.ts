import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { registerCreateTool } from '../src/tools/create.js'
import { registerImportTool } from '../src/tools/import.js'
import type { ToolDef, ToolErrorResult } from '../src/tools/shared.js'
import { writeReverseProject } from '../src/core/reverse/writeProject.js'
import type { ReverseMapResult } from '../src/core/reverse/types.js'

let cwd: string
beforeEach(async () => { cwd = await mkdtemp(path.join(tmpdir(), 'ppt-title-errors-')) })
afterEach(async () => { await rm(cwd, { recursive: true, force: true }) })

describe('title 拒绝提示', () => {
  it.each([
    { register: registerCreateTool, args: { dir: 'proj' }, directory: 'dir' },
    { register: registerImportTool, args: { source: 'missing.pptx', targetDir: 'proj' }, directory: 'targetDir' }
  ])('$directory：工具错误提供可执行建议，并在读取会话或写盘前拒绝', async ({ register, args, directory }) => {
    const defs: ToolDef[] = []
    register({ tools: { register: (def) => { defs.push(def) } } })
    for (const title of ['独立名称', '', null, undefined]) {
      const result = await defs[0].execute({ ...args, title }, {}) as ToolErrorResult
      expect(result).toMatchObject({
        ok: false,
        error: {
          code: 'InvalidArgument', status: 400,
          message: expect.stringContaining('移除 title 参数'),
          detail: { field: 'title', suggestion: expect.stringContaining(`${directory} 的末级目录名`) }
        }
      })
      const rendered = defs[0].output.render({}, result as never)
      expect(JSON.stringify(rendered)).toContain('suggestion')
      expect(JSON.stringify(rendered)).toContain('移除 title 参数')
    }
    expect(await readdir(cwd)).toEqual([])
  })

  it.each(['parameter', 'deck'] as const)('逆向写入 %s：准确指出字段且不创建目录、不修改输入', async (location) => {
    const mapped: ReverseMapResult = {
      deck: { schema: 2, size: [960, 540], pages: [], ...(location === 'deck' ? { title: '独立名称' } : {}) },
      pages: [], media: [],
      report: {
        profile: 'reverse', source: { path: 'source.pptx', sha1: '', slideCount: 0, size: [960, 540] },
        summary: { pages: 0, elements: 0, placeholders: 0, dropped: 0, degraded: 0, unmodeledParts: [] },
        dropped: [], degraded: []
      }
    }
    const options = { cwd, dir: 'proj', ...(location === 'parameter' ? { title: '独立名称' } : {}) }
    const before = JSON.stringify({ mapped, options })
    await expect(writeReverseProject(mapped, options)).rejects.toMatchObject({
      code: 'InvalidArgument', status: 400,
      detail: {
        field: location === 'parameter' ? 'title' : 'mapped.deck.title',
        suggestion: expect.stringContaining(location === 'parameter' ? '移除 title 参数' : '保留页面正文和图表标题')
      }
    })
    expect(JSON.stringify({ mapped, options })).toBe(before)
    expect(await readdir(cwd)).toEqual([])
  })
})
