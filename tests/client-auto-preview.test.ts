// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { api, PREVIEW_TIMEOUT_MS, PreviewRenderError, type ProjectPreview } from '../client/api'
import { createPptStore, type PptStore } from '../client/store'
import { PreviewImage } from '../client/components/PreviewImage'

const deck = { size: [960, 540] as [number, number], pages: ['pages/01.page', 'pages/02.page', 'pages/03.page'] }
const preview = (revision = 1, page = 1, fingerprint = 'fp'): ProjectPreview => ({
  revision, fingerprint, generatedAt: fingerprint, images: [{ page, path: `.previews/${page}.png` }],
})
const payload = (revision = 1, fingerprint = 'fp', image: ProjectPreview | null = null) => ({
  ok: true as const, cwd: 'C:/ws', projects: [{ key: 'k', dir: 'deck', preview: image }], activeKey: 'k',
  openRequests: [], manifest: { revision, historyCursor: revision, fingerprint, canUndo: true, canRedo: true },
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
let store: PptStore
let root: Root | undefined
let container: HTMLDivElement | undefined
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(api, 'state').mockResolvedValue(payload())
  vi.spyOn(api, 'project').mockImplementation(async (_s, key) => ({ ok: true, key, dir: 'deck', revision: 1, manifest: { historyCursor: 1 }, deck, pages: [] }))
  vi.spyOn(api, 'page').mockResolvedValue({ ok: true, revision: 1, path: deck.pages[0], page: { elements: [] } })
  vi.spyOn(api, 'edit').mockResolvedValue({ ok: true, revision: 1, historyCursor: 1, appliedOps: ['update_element'], merged: true })
  vi.spyOn(api, 'undo').mockResolvedValue({ ok: true, revision: 2, historyCursor: 0, undoneOps: [] })
  vi.spyOn(api, 'redo').mockResolvedValue({ ok: true, revision: 3, historyCursor: 1, undoneOps: [] })
  vi.spyOn(api, 'restoreHistory').mockResolvedValue({ revision: 4, historyCursor: 0, undoneOps: [], warnings: [] })
  vi.spyOn(api, 'renderPreview').mockImplementation(async (_s, _k, page, revision) => ({ ok: true, revision, preview: preview(revision, page), warnings: [] }))
  store = createPptStore('s')
})
afterEach(async () => {
  store.dispose()
  if (root) await act(async () => root?.unmount())
  root = undefined
  container?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('current-page auto preview', () => {
  it('opens after 600ms; selection and thumbnails do not enqueue renders', async () => {
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(599)
    expect(api.renderPreview).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(api.renderPreview).toHaveBeenCalledWith('s', 'k', 1, 1, expect.any(AbortSignal))
    store.actions.setSelection(['text'])
    await store.actions.ensureAllPages()
    await vi.advanceTimersByTimeAsync(600)
    expect(api.renderPreview).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().projects[0].preview?.images[0].page).toBe(1)
    expect(store.getSnapshot().previewStatus).toBe('ready')
  })

  it('waits 600ms after the final save and rejects same-revision late renders', async () => {
    const first = deferred<Awaited<ReturnType<typeof api.renderPreview>>>()
    vi.mocked(api.renderPreview).mockReturnValueOnce(first.promise)
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    await store.actions.updateElement('text', { content: { text: 'one' } })
    await vi.advanceTimersByTimeAsync(400)
    await store.actions.updateElement('text', { content: { text: 'two' } })
    await vi.advanceTimersByTimeAsync(400)
    first.resolve({ ok: true, revision: 1, preview: preview(1, 1, 'late'), warnings: [] })
    await vi.advanceTimersByTimeAsync(599)
    expect(api.renderPreview).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().projects[0].preview).toBeNull()
    await vi.advanceTimersByTimeAsync(1)
    expect(api.renderPreview).toHaveBeenCalledTimes(2)
    expect(store.getSnapshot().projects[0].preview?.fingerprint).toBe('fp')
  })

  it('keeps one in-flight and only the latest page pending', async () => {
    const first = deferred<Awaited<ReturnType<typeof api.renderPreview>>>()
    vi.mocked(api.renderPreview).mockReturnValueOnce(first.promise)
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    store.actions.setPage(1)
    await vi.advanceTimersByTimeAsync(600)
    store.actions.setPage(2)
    await vi.advanceTimersByTimeAsync(600)
    expect(api.renderPreview).toHaveBeenCalledTimes(1)
    first.resolve({ ok: true, revision: 1, preview: preview(), warnings: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect(api.renderPreview).toHaveBeenCalledTimes(2)
    expect(vi.mocked(api.renderPreview).mock.calls[1][2]).toBe(3)
  })

  it('uses indexed current preview and schedules only a missing page', async () => {
    vi.mocked(api.state).mockResolvedValue(payload(1, 'fp', preview()))
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    expect(api.renderPreview).not.toHaveBeenCalled()
    store.actions.setPage(1)
    await vi.advanceTimersByTimeAsync(600)
    expect(vi.mocked(api.renderPreview).mock.calls[0][2]).toBe(2)
  })

  it('blocks preview while save fails and preserves the save error', async () => {
    vi.mocked(api.edit).mockRejectedValue(new Error('disk full'))
    await store.actions.init()
    await store.actions.updateElement('text', { content: { text: 'edit' } })
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.renderPreview).not.toHaveBeenCalled()
    expect(store.getSnapshot().draft).not.toBeNull()
    expect(store.getSnapshot().toast?.text).toContain('保存失败')
    expect(store.getSnapshot().previewStatus).toBe('editing')
  })

  it.each(['RendererUnavailable', 'StalePreview'])('does not loop on %s and allows explicit retry', async code => {
    vi.mocked(api.renderPreview).mockRejectedValueOnce(new PreviewRenderError(code, code === 'StalePreview' ? 409 : 500))
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    await store.actions.applyPoll(payload())
    store.actions.setSelection(['text'])
    await vi.advanceTimersByTimeAsync(10000)
    expect(api.renderPreview).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().previewStatus).toBe('error')
    expect(store.getSnapshot().conflict).toBeNull()
    expect(store.getSnapshot().toast).toBeNull()
    store.actions.retryPreview()
    await vi.advanceTimersByTimeAsync(600)
    expect(api.renderPreview).toHaveBeenCalledTimes(2)
  })

  it('same-revision external fingerprint change schedules a new generation', async () => {
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    const generation = store.getSnapshot().contentGeneration
    await store.actions.applyPoll(payload(1, 'external'))
    expect(store.getSnapshot().contentGeneration).toBeGreaterThan(generation)
    await vi.advanceTimersByTimeAsync(600)
    expect(api.renderPreview).toHaveBeenCalledTimes(2)
  })

  it('defers a same-revision save echo until the save has settled', async () => {
    const save = deferred<Awaited<ReturnType<typeof api.edit>>>()
    vi.mocked(api.edit).mockReturnValueOnce(save.promise)
    await store.actions.init()
    await store.actions.updateElement('text', { content: { text: 'saved' } })
    await vi.advanceTimersByTimeAsync(400)
    await store.actions.applyPoll(payload(1, 'saved'))
    expect(store.getSnapshot().externalChange).toBeNull()
    save.resolve({ ok: true, revision: 1, historyCursor: 1, appliedOps: [], merged: true })
    await vi.advanceTimersByTimeAsync(0)
    const generation = store.getSnapshot().contentGeneration
    await store.actions.applyPoll(payload(1, 'saved'))
    expect(store.getSnapshot().contentGeneration).toBe(generation)
    expect(store.getSnapshot().externalChange).toBeNull()
  })

  it('discards a poll sent before a merged save even when it arrives after save success', async () => {
    await store.actions.init()
    const pollGeneration = store.getSnapshot().contentGeneration
    await store.actions.updateElement('text', { content: { text: 'saved' } })
    await vi.advanceTimersByTimeAsync(400)
    vi.mocked(api.renderPreview).mockResolvedValueOnce({ ok: true, revision: 1, preview: preview(1, 1, 'saved'), warnings: [] })
    await store.actions.applyPoll(payload(1, 'old'), pollGeneration)
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getSnapshot().previewStatus).toBe('ready')
    expect(store.getSnapshot().projects[0].preview?.fingerprint).toBe('saved')
  })

  it('rejects a render fingerprint that differs from the observed content', async () => {
    vi.mocked(api.renderPreview).mockResolvedValue({ ok: true, revision: 1, preview: preview(1, 1, 'wrong'), warnings: [] })
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getSnapshot().projects[0].preview).toBeNull()
    expect(store.getSnapshot().previewStatus).toBe('error')
  })

  it('PNG failure stays on DOM until explicit retry and ignores an obsolete image event', async () => {
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    store.actions.previewImageFailed()
    await store.actions.applyPoll(payload(1, 'fp', preview()))
    await vi.advanceTimersByTimeAsync(3000)
    expect(api.renderPreview).toHaveBeenCalledTimes(1)
    expect(store.getSnapshot().previewStatus).toBe('error')
    store.actions.retryPreview()
    await vi.advanceTimersByTimeAsync(600)
    expect(api.renderPreview).toHaveBeenCalledTimes(2)
    expect(store.getSnapshot().previewStatus).toBe('ready')
    store.actions.previewImageFailed('/obsolete.png')
    expect(store.getSnapshot().previewStatus).toBe('ready')
  })

  it('undo, redo and history restore use the same scheduler', async () => {
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    await store.actions.undo()
    await vi.advanceTimersByTimeAsync(600)
    await store.actions.redo()
    await vi.advanceTimersByTimeAsync(600)
    await store.actions.restoreRevision(0)
    await vi.advanceTimersByTimeAsync(600)
    expect(vi.mocked(api.renderPreview).mock.calls.map(call => call[3])).toEqual([1, 2, 3, 4])
  })

  it('project switching aborts requests and discards their late success', async () => {
    const first = deferred<Awaited<ReturnType<typeof api.renderPreview>>>()
    vi.mocked(api.renderPreview).mockReturnValueOnce(first.promise)
    await store.actions.init()
    await vi.advanceTimersByTimeAsync(600)
    const signal = vi.mocked(api.renderPreview).mock.calls[0][4]!
    await store.actions.openProject('other')
    expect(signal.aborted).toBe(true)
    first.resolve({ ok: true, revision: 1, preview: preview(1, 1, 'late'), warnings: [] })
    await vi.advanceTimersByTimeAsync(600)
    expect(store.getSnapshot().projects.find(p => p.key === 'other')?.preview?.fingerprint).toBe('fp')
    expect(api.renderPreview).toHaveBeenCalledTimes(2)
  })

  it('unmount cancels timers and requests; remount resumes, dispose stays stopped', async () => {
    await store.actions.init()
    store.actions.setPreviewEnabled(false)
    await vi.advanceTimersByTimeAsync(600)
    expect(api.renderPreview).not.toHaveBeenCalled()
    const first = deferred<Awaited<ReturnType<typeof api.renderPreview>>>()
    vi.mocked(api.renderPreview).mockReturnValueOnce(first.promise)
    store.actions.setPreviewEnabled(true)
    await vi.advanceTimersByTimeAsync(600)
    store.dispose()
    expect(vi.mocked(api.renderPreview).mock.calls[0][4]?.aborted).toBe(true)
    first.resolve({ ok: true, revision: 1, preview: preview(), warnings: [] })
    await vi.advanceTimersByTimeAsync(1000)
    expect(api.renderPreview).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('preview API and image transition', () => {
  it('uses AbortController timeout and preserves render-specific error semantics', async () => {
    vi.mocked(api.renderPreview).mockRestore()
    vi.stubGlobal('fetch', vi.fn((_url, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    })))
    const result = api.renderPreview('s', 'k', 2, 7)
    const check = expect(result).rejects.toThrow('成品预览生成超过 120 秒')
    await vi.advanceTimersByTimeAsync(PREVIEW_TIMEOUT_MS)
    await check
    expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string)).toEqual({ sessionId: 's', key: 'k', page: 2, revision: 7 })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps the loaded same-generation image until the replacement onLoad', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const draw = async (src: string, key = 'generation-1') => act(async () => root!.render(
      React.createElement(PreviewImage, { key, src, hidden: false, page: 1, onError: vi.fn() }),
    ))
    await draw('/one.png')
    expect(container.querySelector('img')?.style.visibility).toBe('hidden')
    await act(async () => container!.querySelector('img')!.dispatchEvent(new Event('load')))
    await draw('/two.png')
    expect([...container.querySelectorAll('img')].map(img => img.style.visibility)).toEqual(['visible', 'hidden'])
    await act(async () => container!.querySelectorAll('img')[1].dispatchEvent(new Event('load')))
    expect(container.querySelectorAll('img')).toHaveLength(1)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/two.png')
    await draw('/three.png', 'generation-2')
    expect(container.querySelectorAll('img')).toHaveLength(1)
    expect(container.querySelector('img')?.style.visibility).toBe('hidden')
  })
})
