/** 底图、成品图与命中框共用逻辑画布；浏览器按元素绘制顺序和变换命中。 */
import * as React from 'react'
import type { PptStore } from '../store'
import { PptdView, type PptdPage } from './PptdView'
import { TextEditor } from './TextEditor'
import { deckTheme } from '../render/resolve'

export function Stage({ store, previewUrl }: { store: PptStore; previewUrl: string | null }) {
  const state = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [textId, setTextId] = React.useState<string | null>(null)
  const stage = React.useRef<HTMLDivElement>(null)
  const overlay = React.useRef<HTMLDivElement>(null)
  const page = state.currentPageData as PptdPage | null
  const editable = Boolean(page && page.pageType !== 'svg')
  const active = editable && state.selection !== null
  const selectedId = active ? state.selection?.ids[0] : undefined
  React.useEffect(() => { void store.actions.ensurePageLoaded() }, [store, state.activeKey, state.currentPage])

  React.useEffect(() => {
    if (!active) return
    const root = stage.current?.closest('.ppt-root')
    function outside(e: PointerEvent) {
      const target = e.target
      if (!(target instanceof Element) || overlay.current?.parentElement?.contains(target) ||
        root?.querySelector('.ppt-rail-right')?.contains(target)) return
      // 失焦会提交就地文本和数值字段，须在卸载编辑器前触发。
      if (document.activeElement instanceof HTMLElement && root?.contains(document.activeElement)) document.activeElement.blur()
      setTextId(null)
      store.actions.exitCanvasEdit()
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || !root?.contains(e.target as Node)) return
      e.preventDefault()
      e.stopPropagation()
      // Inspector 的失焦提交仍落到当前元素；就地编辑器的 Esc 由自身取消。
      overlay.current?.focus({ preventScroll: true })
      setTextId(null)
      store.actions.exitCanvasEdit()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape)
    }
  }, [active, store])

  return <div ref={stage} className="ppt-stage" data-page={state.currentPage + 1}>
    <PptdView page={page} size={state.deck?.size ?? [960, 540]} theme={deckTheme(state.deck)}
      resolveMedia={src => store.actions.mediaUrl(src)} className="ppt-stage-pptd" overlay={<>
        {page && previewUrl && <PreviewImage key={previewUrl} src={previewUrl} hidden={Boolean(textId && selectedId === textId)} page={state.currentPage + 1} />}
        {editable && <div ref={overlay} className="ppt-overlay" data-editing={active} role="group" tabIndex={0}
          aria-label={`第 ${state.currentPage + 1} 页画布，按 Enter 编辑`}
          onClick={e => { if (e.target === e.currentTarget) store.actions.setSelection([]) }}
          onKeyDown={e => {
            if (e.target === e.currentTarget && ['Enter', ' '].includes(e.key)) {
              e.preventDefault()
              store.actions.setSelection([])
            }
          }}>
          {page?.elements?.map(el => {
            const id = el.elementId
            if (!id || !el.bounds) return null
            const [x, y, w, h] = el.bounds
            const text = el.elementType === 'text'
            return <div key={id} role="button" tabIndex={active ? 0 : -1} aria-pressed={selectedId === id}
              data-element-id={id} data-element-type={el.elementType} aria-label={elementLabel(el)}
              className={`ppt-element${selectedId === id ? ' ppt-element-on' : ''}${text ? ' ppt-element-text' : ''}`}
              style={{ left: x, top: y, width: Math.max(1, w), height: Math.max(1, h), transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined }}
              title={active && text ? '双击、Enter 或 F2 改字' : undefined}
              onClick={() => store.actions.setSelection([id])}
              onDoubleClick={() => { if (text) setTextId(id) }}
              onKeyDown={e => {
                if (!['Enter', 'F2', ' '].includes(e.key)) return
                e.preventDefault()
                store.actions.setSelection([id])
                if (text && e.key !== ' ') setTextId(id)
              }} />
          })}
        </div>}
        {textId && selectedId === textId && <TextEditor store={store} elementId={textId}
          onCancel={() => { setTextId(null); store.actions.exitCanvasEdit(); overlay.current?.focus({ preventScroll: true }) }}
          onDone={() => {
            if (document.activeElement?.classList.contains('ppt-textedit')) overlay.current?.focus({ preventScroll: true })
            setTextId(null)
          }} />}
      </>} />
  </div>
}

function PreviewImage({ src, hidden, page }: { src: string; hidden: boolean; page: number }) {
  const [ready, setReady] = React.useState(false)
  return <img className="ppt-final-preview" src={src} alt={`第 ${page} 页成品预览`} draggable={false}
    style={{ visibility: !hidden && ready ? 'visible' : 'hidden' }}
    onLoad={() => setReady(true)} onError={() => setReady(false)} />
}

const TYPE_NAMES: Record<string, string> = {
  text: '文本',
  shape: '形状',
  line: '线条',
  image: '图片',
  icon: '图标',
  table: '表格',
  chart: '图表',
}

/** 元素框的可访问名：类型 + 文字前 20 字（无文字时用元素 ID）。 */
export function elementLabel(el: { elementType?: string; elementId?: string; content?: unknown }): string {
  const kind = TYPE_NAMES[el.elementType ?? ''] ?? '元素'
  const raw = (el.content as { text?: unknown } | undefined)?.text
  const text = typeof raw === 'string' ? raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : ''
  if (text) return `${kind}：${text.length > 20 ? `${text.slice(0, 20)}…` : text}`
  return `${kind} ${el.elementId ?? ''}`.trim()
}