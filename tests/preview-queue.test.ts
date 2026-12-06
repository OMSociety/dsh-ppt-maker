import { describe, expect, it, vi } from 'vitest'
import { createPreviewQueue } from '../src/core/preview-queue.js'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0))

describe('自动预览串行队列', () => {
  it('合并相同内容请求，各工程共享单个转换槽', async () => {
    const queue = createPreviewQueue<number>()
    const first = deferred<number>()
    const run = vi.fn(() => first.promise)
    const a = queue.request('a', 'fp:1', run)
    const duplicate = queue.request('a', 'fp:1', run)
    const second = vi.fn(async () => 2)
    const b = queue.request('b', 'fp:1', second)
    expect(run).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
    first.resolve(1)
    expect(await Promise.all([a, duplicate, b])).toEqual([1, 1, 2])
    expect(second).toHaveBeenCalledTimes(1)
    queue.dispose()
  })

  it('每工程仅保留最新待办，同revision不同指纹不能合并', async () => {
    const queue = createPreviewQueue<number>()
    const first = deferred<number>()
    const a = queue.request('a', 'r1:fp1', () => first.promise)
    const obsolete = vi.fn(async () => 2)
    const b = queue.request('a', 'r1:fp2', obsolete).catch(e => e.code)
    const c = queue.request('a', 'r1:fp3', async () => 3)
    expect(await b).toBe('StalePreview')
    first.resolve(1)
    expect(await Promise.all([a, c])).toEqual([1, 3])
    expect(obsolete).not.toHaveBeenCalled()
    queue.dispose()
  })

  it('一个订阅取消不取消共享作业；全部取消后底层signal终止，槽位等实际结束才释放', async () => {
    const queue = createPreviewQueue<number>()
    const first = deferred<number>()
    const ac = new AbortController()
    const bc = new AbortController()
    let signal!: AbortSignal
    const a = queue.request('a', 'one', s => { signal = s; return first.promise }, ac.signal).catch(e => e.code)
    const b = queue.request('a', 'one', async () => 99, bc.signal).catch(e => e.code)
    ac.abort()
    expect(await a).toBe('PreviewCancelled')
    expect(signal.aborted).toBe(false)
    bc.abort()
    expect(await b).toBe('PreviewCancelled')
    expect(signal.aborted).toBe(true)
    const run = vi.fn(async () => 3)
    const c = queue.request('b', 'one', run)
    await tick()
    expect(run).not.toHaveBeenCalled()
    first.resolve(1)
    expect(await c).toBe(3)
    queue.dispose()
  })

  it('取消待办和销毁均拒绝订阅，失败后仍可运行下一作业', async () => {
    const queue = createPreviewQueue<number>()
    const first = deferred<number>()
    const a = queue.request('a', 'one', () => first.promise).catch(e => e.message)
    const ac = new AbortController()
    const never = vi.fn(async () => 2)
    const b = queue.request('b', 'one', never, ac.signal).catch(e => e.code)
    ac.abort()
    expect(await b).toBe('PreviewCancelled')
    const c = queue.request('c', 'one', async () => 3)
    first.reject(new Error('converter failed'))
    expect(await a).toBe('converter failed')
    expect(await c).toBe(3)
    expect(never).not.toHaveBeenCalled()
    const stuck = deferred<number>()
    const d = queue.request('d', 'one', () => stuck.promise).catch(e => e.code)
    const e = queue.request('e', 'one', never).catch(e => e.code)
    queue.dispose()
    expect(await Promise.all([d, e])).toEqual(['PreviewCancelled', 'PreviewCancelled'])
    await expect(queue.request('f', 'one', never)).rejects.toMatchObject({ code: 'PreviewCancelled' })
    stuck.resolve(4)
    await tick()
    expect(never).not.toHaveBeenCalled()
  })
})
