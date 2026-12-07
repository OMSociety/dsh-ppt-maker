// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, Fragment } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { api, type HistoryEntry } from '../client/api'
import { createPptStore, type PptStore } from '../client/store'
// @ts-expect-error 根 tsconfig 不启用 JSX；组件由 tsconfig.client.json 完整校验。
import { Toolbar } from '../client/components/Toolbar'
// @ts-expect-error 根 tsconfig 不启用 JSX；组件由 tsconfig.client.json 完整校验。
import { HistoryDrawer } from '../client/components/HistoryDrawer'
// @ts-expect-error 根 tsconfig 不启用 JSX；组件由 tsconfig.client.json 完整校验。
import { ProjectList } from '../client/components/ProjectList'

const deck = { size: [960, 540] as [number, number], pages: ['pages/01.page'] }
const entries: HistoryEntry[] = [0, 1, 3, 4].map(revision => ({
  revision, parentRevision: Math.max(0, revision - 1), createdAt: '2026-12-07T00:00:00Z',
  windowStartedAt: '2026-12-07T00:00:00Z', sessionId: 's', ops: ['update_page'],
  mergedCount: 1, anchor: revision === 0,
}))
let store: PptStore
let root: Root
let container: HTMLDivElement
let onClose: ReturnType<typeof vi.fn>

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(api, 'state').mockResolvedValue({
    ok: true, cwd: 'C:/ws', projects: [{ key: 'k', dir: 'deck', preview: null }], activeKey: 'k', openRequests: [],
    manifest: { revision: 13, historyCursor: 4, canUndo: true, canRedo: false },
  })
  vi.spyOn(api, 'project').mockResolvedValue({ ok: true, key: 'k', dir: 'deck', revision: 13, manifest: { historyCursor: 4 }, deck, pages: [{ path: deck.pages[0] }] })
  vi.spyOn(api, 'page').mockResolvedValue({ ok: true, path: deck.pages[0], revision: 13, page: { elements: [] } })
  vi.spyOn(api, 'listHistory').mockResolvedValue({ revision: 4, entries })
  vi.spyOn(api, 'getHistoryPages').mockImplementation(async (_session, _key, revision) => ({
    revision, deck, pages: [{ path: deck.pages[0], page: { elements: [] } }], warnings: [],
  }))
  vi.spyOn(api, 'undo').mockResolvedValue({ ok: true, revision: 14, historyCursor: 3, undoneOps: ['update_page'] })
  vi.spyOn(api, 'restoreHistory').mockResolvedValue({ revision: 14, historyCursor: 1, undoneOps: ['update_page'], warnings: [] })
  store = createPptStore('s')
  store.actions.setPreviewEnabled(false)
  await store.actions.init()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  onClose = vi.fn()
  await act(async () => root.render(createElement(Fragment, null,
    createElement(Toolbar, { store, previewStale: false, historyOpen: true }),
    createElement(HistoryDrawer, { store, onClose }),
  )))
})

afterEach(async () => {
  await act(async () => root.unmount())
  store.dispose()
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const textOf = (selector: string) => container.querySelector(selector)?.textContent?.trim()
function row(revision: number): HTMLButtonElement {
  const result = [...container.querySelectorAll<HTMLButtonElement>('.ppt-history-row')]
    .find(button => button.querySelector('.ppt-history-rev')?.textContent?.startsWith(`第 ${revision} 版`))
  expect(result).toBeDefined()
  return result!
}

describe('工程目录名称', () => {
  it.each(['示例工程', '演示/示例工程/', 'C:\\演示\\示例工程\\'])('列表与顶栏从 %s 显示同一 basename，保持工程 key', async (dir) => {
    await act(async () => {
      await store.actions.applyPoll({
        cwd: 'C:/ws', projects: [{ key: 'k', dir, preview: null }], activeKey: 'k', openRequests: [],
        manifest: { revision: 13, historyCursor: 4, canUndo: true, canRedo: false },
      })
      root.render(createElement(Fragment, null,
        createElement(Toolbar, { store, previewStale: false }),
        createElement(ProjectList, { store }),
      ))
    })
    expect(textOf('.ppt-toolbar-project strong')).toBe('示例工程')
    expect(textOf('.ppt-projrow-title')).toBe('示例工程')
    expect(textOf('.ppt-projrow-meta')).toBe('key k')
    const openProject = vi.spyOn(store.actions, 'openProject').mockResolvedValue()
    await act(async () => container.querySelector<HTMLButtonElement>('.ppt-projrow')!.click())
    expect(openProject).toHaveBeenCalledWith('k')
  })
})

describe('历史展示版本', () => {
  it('顶栏与抽屉使用同一游标，列表、预览与恢复按钮显示第 N 版', async () => {
    expect(store.getSnapshot()).toMatchObject({ lastSeenRevision: 13, historyCursor: 4 })
    expect(textOf('.ppt-toolbar-project')).toContain('第 4 版')
    expect(textOf('.ppt-history-head-meta')).toBe('当前第 4 版')
    expect([...container.querySelectorAll('.ppt-history-rev')].map(element => element.textContent)).toEqual([
      '第 4 版当前', '第 3 版', '第 1 版', '第 0 版锚点',
    ])
    await act(async () => row(1).click())
    expect(api.getHistoryPages).toHaveBeenCalledWith('s', 'k', 1)
    expect(textOf('.ppt-history-preview-label')).toBe('正在预览第 1 版')
    const restore = container.querySelector<HTMLButtonElement>('.ppt-history-actions button')!
    expect(restore.textContent).toBe('恢复到第 1 版')
    expect(restore.disabled).toBe(false)
    expect(container.textContent).not.toMatch(/\br\d+\b|第 13 版/)
    await act(async () => restore.click())
    expect(api.restoreHistory).toHaveBeenCalledWith('s', 'k', 1, 13)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('抽屉保持打开时撤销即时同步当前标签与恢复按钮', async () => {
    await act(async () => row(4).click())
    expect(container.querySelector<HTMLButtonElement>('.ppt-history-actions button')?.disabled).toBe(true)
    const undo = container.querySelector<HTMLButtonElement>('button[title="撤销上一步修改"]')!
    await act(async () => undo.click())
    expect(api.undo).toHaveBeenCalledWith('s', 'k', 13)
    expect(store.getSnapshot()).toMatchObject({ lastSeenRevision: 14, historyCursor: 3 })
    expect(textOf('.ppt-toolbar-project')).toContain('第 3 版')
    expect(textOf('.ppt-history-head-meta')).toBe('当前第 3 版')
    expect(row(3).querySelector('.ppt-history-tag-on')?.textContent).toBe('当前')
    expect(row(4).querySelector('.ppt-history-tag-on')).toBeNull()
    expect(textOf('.ppt-history-preview-label')).toBe('正在预览第 4 版')
    expect(container.querySelector<HTMLButtonElement>('.ppt-history-actions button')?.disabled).toBe(false)
    expect(api.listHistory).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
    expect(container.textContent).not.toMatch(/\br\d+\b|第 14 版/)
  })
})
