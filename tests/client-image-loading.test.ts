// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, createElement, Fragment } from 'react'
import { createRoot, type Root } from 'react-dom/client'
// @ts-expect-error 根 tsconfig 不启用 JSX；组件由 tsconfig.client.json 校验。
import { PptdView } from '../client/components/PptdView'
import { acquireImage } from '../client/render/image-resource'

let root: Root
let container: HTMLDivElement
const fetchMock = vi.fn<typeof fetch>()
const createUrl = vi.fn(() => 'blob:test-image')
const revokeUrl = vi.fn()
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock.mockReset())
  vi.spyOn(URL, 'createObjectURL').mockImplementation(createUrl.mockClear())
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeUrl.mockClear())
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function view(src = 'media/missing.png', pageNumber = 3, svg = false) {
  return createElement(PptdView, {
    pageNumber, size: [960, 540],
    resolveMedia: (path: string) => `/media?src=${encodeURIComponent(path)}`,
    page: svg ? { pageType: 'svg', svgSource: { ref: src } } : {
      elements: [{ elementType: 'image', elementId: 'image-cover', src, bounds: [0, 0, 300, 200] }],
    },
  })
}

it.each([[404, 'missing', '图片文件不存在'], [403, 'http', '图片 HTTP 访问失败'], [500, 'http', '图片 HTTP 访问失败']] as const)(
  'HTTP %s 提供页面、elementId、相对 src 与错误类别', async (status, kind, label) => {
    fetchMock.mockResolvedValue(new Response('D:/private/absolute/secret.png', { status }))
    await act(async () => root.render(view()))
    const error = container.querySelector('[data-image-error]')!
    expect(error.getAttribute('data-image-error')).toBe(kind)
    expect(error.textContent).toContain(label)
    expect(error.textContent).toContain(String(status))
    expect(error.textContent).toContain('页面：3')
    expect(error.textContent).toContain('elementId：image-cover')
    expect(error.textContent).toContain('src：media/missing.png')
    expect(error.getAttribute('aria-label')).toBe(error.getAttribute('title'))
    expect(container.innerHTML).not.toContain('private')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  },
)

it('网络错误不回显异常路径', async () => {
  fetchMock.mockRejectedValue(new Error('C:/private/unreadable.png'))
  await act(async () => root.render(view()))
  expect(container.textContent).toContain('图片网络访问失败')
  expect(container.innerHTML).not.toContain('private')
})

it('成功响应只由 Blob 解码，解码失败定位到元素，换 src 后重新加载', async () => {
  fetchMock.mockImplementation(async () => new Response('image bytes'))
  await act(async () => root.render(view()))
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:test-image')
  await act(async () => container.querySelector('img')!.dispatchEvent(new Event('error')))
  expect(container.textContent).toContain('图片解码失败')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  await act(async () => root.render(view('media/replacement.png')))
  expect(container.querySelector('[data-image-error]')).toBeNull()
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:test-image')
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(revokeUrl).toHaveBeenCalledTimes(1)
})

it('同源缩略图和画布共享一个请求，最后一个卸载回收 Blob', async () => {
  fetchMock.mockImplementation(async () => new Response('image bytes'))
  await act(async () => root.render(createElement(Fragment, null, view(), view())))
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(createUrl).toHaveBeenCalledTimes(1)
  expect(container.querySelectorAll('img')).toHaveLength(2)
  await act(async () => root.render(view()))
  expect(revokeUrl).not.toHaveBeenCalled()
  await act(async () => root.render(null))
  expect(revokeUrl).toHaveBeenCalledTimes(1)
})

it('无效 src 的绝对路径不进入提示或网络请求', async () => {
  await act(async () => root.render(view('D:/private/absolute.png')))
  expect(container.textContent).toContain('图片缺少有效的工程媒体 src')
  expect(container.textContent).toContain('elementId：image-cover')
  expect(container.innerHTML).not.toContain('private')
  expect(fetchMock).not.toHaveBeenCalled()
})

it('SVG 页复用错误分类和页面定位，并以 SVG MIME 解码', async () => {
  fetchMock.mockResolvedValue(new Response('<svg/>'))
  await act(async () => root.render(view('media/svg/page.svg', 7, true)))
  expect(createUrl).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/svg+xml' }))
  await act(async () => container.querySelector('img')!.dispatchEvent(new Event('error')))
  expect(container.textContent).toContain('图片解码失败')
  expect(container.textContent).toContain('页面：7')
  expect(container.textContent).toContain('src：media/svg/page.svg')
})

it('失败后重新挂载同源可恢复，常驻失败缩略图不阻止请求', async () => {
  fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }))
  await act(async () => root.render(createElement(Fragment, null, view())))
  expect(container.textContent).toContain('图片文件不存在')
  fetchMock.mockImplementation(async () => new Response('restored bytes'))
  await act(async () => root.render(createElement(Fragment, null, view(), view())))
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:test-image')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('损坏文件修复后新挂载重新请求，常驻失败组件不保留损坏缓存', async () => {
  fetchMock.mockImplementation(async () => new Response('image bytes'))
  await act(async () => root.render(createElement(Fragment, null, view())))
  await act(async () => container.querySelector('img')!.dispatchEvent(new Event('error')))
  await act(async () => root.render(createElement(Fragment, null, view(), view())))
  expect(container.querySelector('[data-image-error="decode"]')).not.toBeNull()
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:test-image')
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('不同 SVG MIME 模式有独立的共享资源', async () => {
  fetchMock.mockImplementation(async () => new Response('image bytes'))
  const normal = acquireImage('/mode', false)
  const svg = acquireImage('/mode', true)
  await Promise.all([normal.result, svg.result])
  expect(fetchMock).toHaveBeenCalledTimes(2)
  normal.release()
  svg.release()
  await Promise.resolve()
  expect(revokeUrl).toHaveBeenCalledTimes(2)
})

it('最后一个消费者释放待办时取消，迟到响应不创建 Blob', async () => {
  let resolve!: (response: Response) => void
  fetchMock.mockImplementation(() => new Promise(done => { resolve = done }))
  const image = acquireImage('/pending')
  image.release()
  await Promise.resolve()
  expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true)
  resolve(new Response('late image'))
  await image.result
  expect(createUrl).not.toHaveBeenCalled()
})
