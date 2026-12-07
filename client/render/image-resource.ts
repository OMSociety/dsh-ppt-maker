export type ImageFailure = { kind: 'missing' | 'http' | 'network' | 'decode' | 'source'; status?: number }
export type ImageResource = { url: string; failure?: never } | { url?: never; failure: ImageFailure }

type Entry = { users: number; controller: AbortController; promise: Promise<ImageResource>; url?: string }
const resources = new Map<string, Entry>()

/** 同一媒体 URL 的可见画布共享请求与 Blob；最后一个使用者卸载后回收。 */
export function acquireImage(src: string, svg = false): { result: Promise<ImageResource>; release: () => void } {
  const key = `${svg ? 'svg' : 'image'}:${src}`
  let entry = resources.get(key)
  if (!entry) {
    const controller = new AbortController()
    const created: Entry = { users: 0, controller, promise: Promise.resolve({ failure: { kind: 'network' } }) }
    created.promise = (async (): Promise<ImageResource> => {
      try {
        const response = await fetch(src, { signal: controller.signal })
        if (!response.ok) return { failure: { kind: response.status === 404 ? 'missing' : 'http', status: response.status } }
        const bytes = await response.blob()
        if (controller.signal.aborted) return { failure: { kind: 'network' } }
        created.url = URL.createObjectURL(svg ? new Blob([bytes], { type: 'image/svg+xml' }) : bytes)
        return { url: created.url }
      } catch {
        return { failure: { kind: 'network' } }
      }
    })()
    resources.set(key, created)
    void created.promise.then(result => {
      if (result.failure && resources.get(key) === created) resources.delete(key)
    })
    entry = created
  }
  entry.users++
  const current = entry
  let released = false
  return {
    result: current.promise,
    release() {
      if (released) return
      released = true
      current.users--
      queueMicrotask(() => {
        if (current.users) return
        if (resources.get(key) === current) resources.delete(key)
        current.controller.abort()
        if (current.url) URL.revokeObjectURL(current.url)
      })
    },
  }
}

export function invalidateDecodedImage(src: string, svg: boolean, url: string): void {
  const key = `${svg ? 'svg' : 'image'}:${src}`
  if (resources.get(key)?.url === url) resources.delete(key)
}

export function imageFailureText(failure: ImageFailure): string {
  switch (failure.kind) {
    case 'missing': return '图片文件不存在（HTTP 404）'
    case 'http': return `图片 HTTP 访问失败（${failure.status}）`
    case 'network': return '图片网络访问失败'
    case 'decode': return '图片解码失败'
    case 'source': return '图片缺少有效的工程媒体 src'
  }
}
