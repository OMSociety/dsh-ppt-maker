import { realpath } from 'node:fs/promises'
import { buildProjectDeck, saveRawProjectPptx } from './export-pipeline.js'
import { renderProjectPreviews, type ProjectPreviewIndex } from './preview.js'
import { createPreviewQueue } from './preview-queue.js'
import { loadProject, ProjectError, resolveProjectDir, withProjectLock } from './project/store.js'
import { computeProjectFingerprint } from './release/fingerprint.js'

interface AutoPreviewResult {
  ok: true
  revision: number
  preview: ProjectPreviewIndex
  warnings: string[]
}

function checkCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw new ProjectError('PreviewCancelled', '成品预览请求已取消', { status: 409 })
}

/** 工程锁和转换器可继续收尾；请求等待者在取消时立即释放。 */
function waitForRequest<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const detach = () => signal.removeEventListener('abort', abort)
    const abort = () => { detach(); reject(new ProjectError('PreviewCancelled', '成品预览请求已取消', { status: 409 })) }
    signal.addEventListener('abort', abort, { once: true })
    work.then(value => { detach(); resolve(value) }, error => { detach(); reject(error) })
    if (signal.aborted) abort()
  })
}

/** 队列随宿主路由实例创建与销毁，转换资源不跨插件生命周期复用。 */
export function createAutoPreviewRenderer() {
  const queue = createPreviewQueue<AutoPreviewResult>()
  const lifetime = new AbortController()
  let disposed = false
  return {
    async render(cwd: string, dir: string, options: { page: number; revision: number; signal?: AbortSignal }): Promise<AutoPreviewResult> {
      if (!Number.isSafeInteger(options.page) || options.page < 1 || !Number.isSafeInteger(options.revision) || options.revision < 0) {
        throw new ProjectError('InvalidPreviewRequest', 'page 必须是正整数，revision 必须是非负整数', { status: 400 })
      }
      if (disposed || options.signal?.aborted) throw new ProjectError('PreviewCancelled', '成品预览请求已取消', { status: 409 })
      const requestSignal = options.signal ? AbortSignal.any([options.signal, lifetime.signal]) : lifetime.signal
      return waitForRequest((async () => {
        const project = await realpath(resolveProjectDir(cwd, dir))
        checkCancelled(requestSignal)
        const fingerprint = await withProjectLock(project, async () => {
          checkCancelled(requestSignal)
          const loaded = await loadProject(cwd, dir)
          checkCancelled(requestSignal)
          if (loaded.manifest.revision !== options.revision) throw new ProjectError('StalePreview', '工程修订已更新，请请求当前成品预览', { status: 409 })
          if (options.page > loaded.deck.pages.length) throw new ProjectError('InvalidPreviewRequest', '预览页码超出工程范围', { status: 400 })
          return computeProjectFingerprint(cwd, dir)
        })
        checkCancelled(requestSignal)
        const identity = `${options.revision}:${fingerprint}:${options.page}`
        return queue.request(project, identity, async signal => {
          checkCancelled(signal)
          const pipeline = await buildProjectDeck(cwd, dir)
          if (pipeline.revision !== options.revision || pipeline.fingerprint !== fingerprint) {
            throw new ProjectError('StalePreview', '工程内容已更新，请请求当前成品预览', { status: 409 })
          }
          checkCancelled(signal)
          const bytes = await saveRawProjectPptx(pipeline)
          checkCancelled(signal)
          const rendered = await renderProjectPreviews(cwd, pipeline, bytes, { pages: [options.page], signal })
          return {
            ok: true,
            revision: pipeline.revision,
            preview: rendered.preview,
            warnings: [...pipeline.buildWarnings, ...rendered.missingFonts.map(face => `预览缺少字体：${face}`)]
          }
        }, requestSignal)
      })(), requestSignal)
    },
    dispose() { disposed = true; lifetime.abort(); queue.dispose() }
  }
}
