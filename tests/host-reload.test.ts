import { spawn } from 'node:child_process'
import path from 'node:path'
import { expect, it } from 'vitest'

it('实际安装入口在独立 Node 进程中反复清理依赖缓存后仍可注册工具并读主题', async () => {
  const result = await new Promise<{ code: number | null; output: string }>((resolve, reject) => {
    const child = spawn(process.execPath, ['--expose-internals', path.resolve('tests/__fixtures__/host-reload.cjs'), process.cwd()], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    })
    let output = ''
    const collect = (chunk: Buffer) => { output += chunk.toString() }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    const timeout = setTimeout(() => { child.kill(); reject(new Error(`重载测试超时\n${output}`)) }, 45_000)
    child.on('error', error => { clearTimeout(timeout); reject(error) })
    child.on('close', code => { clearTimeout(timeout); resolve({ code, output }) })
  })
  expect(result.code, result.output).toBe(0)
  expect(result.output.match(/tools=12 themes=30 PASS/g)).toHaveLength(5)
}, 50_000)
