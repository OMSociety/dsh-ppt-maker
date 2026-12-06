import { ProjectError } from './project/store.js'

interface Waiter<T> {
  resolve(value: T): void
  reject(error: unknown): void
  detach(): void
}
interface Job<T> {
  project: string
  identity: string
  run(signal: AbortSignal): Promise<T>
  controller: AbortController
  waiters: Set<Waiter<T>>
}

const cancelled = () => new ProjectError('PreviewCancelled', '成品预览请求已取消', { status: 409 })
const superseded = () => new ProjectError('StalePreview', '成品预览请求已被更新的请求替代', { status: 409 })

/** 自动预览共享串行转换资源，每个工程只保留最新待办。 */
export function createPreviewQueue<T>() {
  const pending = new Map<string, Job<T>>()
  let running: Job<T> | undefined
  let disposed = false

  function finish(job: Job<T>, error?: unknown, value?: T) {
    for (const waiter of job.waiters) {
      waiter.detach()
      if (error !== undefined) waiter.reject(error)
      else waiter.resolve(value as T)
    }
    job.waiters.clear()
  }

  async function drain() {
    if (running || disposed) return
    const next = pending.values().next().value as Job<T> | undefined
    if (!next) return
    pending.delete(next.project)
    running = next
    try {
      const result = await next.run(next.controller.signal)
      if (next.controller.signal.aborted) finish(next, cancelled())
      else finish(next, undefined, result)
    } catch (error) {
      finish(next, error)
    } finally {
      running = undefined
      void drain()
    }
  }

  return {
    request(project: string, identity: string, run: Job<T>['run'], signal?: AbortSignal): Promise<T> {
      if (disposed || signal?.aborted) return Promise.reject(cancelled())
      let job = running?.project === project && running.identity === identity && !running.controller.signal.aborted
        ? running : pending.get(project)
      if (job && job.identity !== identity) {
        pending.delete(project)
        job.controller.abort()
        finish(job, superseded())
        job = undefined
      }
      if (!job) {
        job = { project, identity, run, controller: new AbortController(), waiters: new Set() }
        pending.set(project, job)
      }
      const target = job
      const result = new Promise<T>((resolve, reject) => {
        const abort = () => {
          target.waiters.delete(waiter)
          waiter.detach()
          reject(cancelled())
          if (!target.waiters.size) {
            target.controller.abort()
            if (pending.get(project) === target) pending.delete(project)
          }
        }
        const waiter: Waiter<T> = { resolve, reject, detach: () => signal?.removeEventListener('abort', abort) }
        target.waiters.add(waiter)
        signal?.addEventListener('abort', abort, { once: true })
      })
      void drain()
      return result
    },
    dispose() {
      disposed = true
      for (const job of pending.values()) {
        job.controller.abort()
        finish(job, cancelled())
      }
      pending.clear()
      if (running) {
        running.controller.abort()
        finish(running, cancelled())
      }
    }
  }
}
