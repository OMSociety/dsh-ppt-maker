import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  build: vi.fn(), save: vi.fn(), render: vi.fn(), load: vi.fn(), fingerprint: vi.fn(), realpath: vi.fn(), lock: vi.fn(),
}))
vi.mock('node:fs/promises', () => ({ realpath: mocks.realpath }))
vi.mock('../src/core/export-pipeline.js', () => ({ buildProjectDeck: mocks.build, saveRawProjectPptx: mocks.save }))
vi.mock('../src/core/preview.js', () => ({ renderProjectPreviews: mocks.render }))
vi.mock('../src/core/release/fingerprint.js', () => ({ computeProjectFingerprint: mocks.fingerprint }))
vi.mock('../src/core/project/store.js', () => ({
  loadProject: mocks.load,
  resolveProjectDir: (_cwd: string, dir: string) => dir,
  withProjectLock: mocks.lock,
  ProjectError: class extends Error { constructor(public code: string, message: string, public options: unknown) { super(message) } },
}))
import { createAutoPreviewRenderer } from '../src/core/auto-preview.js'

beforeEach(() => {
  vi.resetAllMocks()
  mocks.realpath.mockImplementation(async dir => dir)
  mocks.lock.mockImplementation((_path: string, fn: () => unknown) => fn())
  mocks.load.mockResolvedValue({ manifest: { revision: 1 }, deck: { pages: ['a', 'b'] } })
  mocks.fingerprint.mockResolvedValue('fp1')
  mocks.build.mockResolvedValue({ revision: 1, fingerprint: 'fp1', buildWarnings: ['build warning'] })
  mocks.save.mockResolvedValue(new Uint8Array([1]))
  mocks.render.mockResolvedValue({ preview: { revision: 1, fingerprint: 'fp1', images: [{ page: 2 }] }, missingFonts: ['Missing'] })
})

describe('保存后的正式预览', () => {
  it('只请求指定页，使用裸字节且透传构建及字体警告', async () => {
    const service = createAutoPreviewRenderer()
    const result = await service.render('cwd', 'deck', { page: 2, revision: 1 })
    expect(result).toMatchObject({ ok: true, revision: 1, preview: { fingerprint: 'fp1' }, warnings: ['build warning', '预览缺少字体：Missing'] })
    expect(mocks.save).toHaveBeenCalledWith(expect.objectContaining({ revision: 1 }))
    expect(mocks.render).toHaveBeenCalledWith('cwd', expect.anything(), new Uint8Array([1]), { pages: [2], signal: expect.any(AbortSignal) })
    service.dispose()
  })
  it('拒绝非法页码、越界页码和过期修订，不进入转换', async () => {
    const service = createAutoPreviewRenderer()
    for (const page of [0, -1, 1.2, 3]) {
      await expect(service.render('cwd', 'deck', { page, revision: 1 })).rejects.toMatchObject({ code: 'InvalidPreviewRequest' })
    }
    await expect(service.render('cwd', 'deck', { page: 1, revision: 0 })).rejects.toMatchObject({ code: 'StalePreview' })
    expect(mocks.build).not.toHaveBeenCalled()
    service.dispose()
  })
  it('同revision内容变化也拒绝，不发布排队前的工程结果', async () => {
    const service = createAutoPreviewRenderer()
    mocks.build.mockResolvedValue({ revision: 1, fingerprint: 'fp2' })
    await expect(service.render('cwd', 'deck', { page: 1, revision: 1 })).rejects.toMatchObject({ code: 'StalePreview' })
    expect(mocks.render).not.toHaveBeenCalled()
    service.dispose()
  })
  it.each(['abort', 'dispose'] as const)('等待工程锁时 %s 立即释放请求，锁释放后不读取工程', async mode => {
    const service = createAutoPreviewRenderer()
    const ac = new AbortController()
    let enter!: () => void
    let unlock!: () => void
    const entered = new Promise<void>(resolve => { enter = resolve })
    const held = new Promise<void>(resolve => { unlock = resolve })
    mocks.lock.mockImplementation(async (_path: string, fn: () => unknown) => {
      enter()
      await held
      return fn()
    })
    const request = service.render('cwd', 'deck', { page: 1, revision: 1, signal: ac.signal })
    const rejected = expect(request).rejects.toMatchObject({ code: 'PreviewCancelled' })
    await entered
    if (mode === 'abort') ac.abort()
    else service.dispose()
    await rejected
    expect(mocks.load).not.toHaveBeenCalled()
    unlock()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(mocks.load).not.toHaveBeenCalled()
    expect(mocks.build).not.toHaveBeenCalled()
    service.dispose()
  })
  it('裸字节保存期间取消后不启动转换器', async () => {
    const service = createAutoPreviewRenderer()
    const ac = new AbortController()
    mocks.save.mockImplementation(async () => { ac.abort(); return new Uint8Array([1]) })
    await expect(service.render('cwd', 'deck', { page: 1, revision: 1, signal: ac.signal })).rejects.toMatchObject({ code: 'PreviewCancelled' })
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(mocks.render).not.toHaveBeenCalled()
    service.dispose()
  })
  it('取消和插件销毁拒绝请求，转换异常原样传出', async () => {
    const service = createAutoPreviewRenderer()
    const ac = new AbortController()
    ac.abort()
    await expect(service.render('cwd', 'deck', { page: 1, revision: 1, signal: ac.signal })).rejects.toMatchObject({ code: 'PreviewCancelled' })
    mocks.render.mockRejectedValue(new Error('converter failed'))
    await expect(service.render('cwd', 'deck', { page: 1, revision: 1 })).rejects.toThrow('converter failed')
    service.dispose()
    await expect(service.render('cwd', 'deck', { page: 1, revision: 1 })).rejects.toMatchObject({ code: 'PreviewCancelled' })
  })
})
