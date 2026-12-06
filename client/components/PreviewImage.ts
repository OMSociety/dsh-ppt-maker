import * as React from 'react'

/** 同内容代数内，新图载入后替换已显示的 PNG；内容变化由父级 key 隔离。 */
export function PreviewImage({ src, hidden, page, onError }: { src: string; hidden: boolean; page: number; onError: () => void }) {
  const [loaded, setLoaded] = React.useState<string | null>(null)
  return React.createElement(React.Fragment, null,
    loaded && loaded !== src ? React.createElement('img', {
      className: 'ppt-final-preview', src: loaded, alt: '', draggable: false,
      style: { visibility: hidden ? 'hidden' : 'visible' },
    }) : null,
    React.createElement('img', {
      key: src, className: 'ppt-final-preview', src, alt: `第 ${page} 页成品预览`, draggable: false,
      style: { visibility: !hidden && loaded === src ? 'visible' : 'hidden' },
      onLoad: () => setLoaded(src), onError,
    }),
  )
}
