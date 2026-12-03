import type { ProjectEntry } from '../api'

export type WorkbenchViewMode = 'edit' | 'preview'

export interface PreviewViewModel {
  /** 工程是否已有成品记录；决定预览按钮是否可用。 */
  available: boolean
  /** 成品版本与当前 manifest 不同；此时只能显示编辑 DOM。 */
  stale: boolean
  /** 当前应显示成品 PNG，而不是编辑 Stage。 */
  showPreview: boolean
  /** 当前页的成品地址；无记录、版本失配或缺页时为 null。 */
  imageUrl: string | null
}

export function previewImageUrl(sessionId: string, key: string, page: number, revision: number, fingerprint: string, generatedAt: string): string {
  return `/ppt-maker/api/preview?sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}&page=${page}&v=${revision}&fp=${encodeURIComponent(fingerprint)}&t=${encodeURIComponent(generatedAt)}`
}

export function previewViewOf(
  sessionId: string,
  project: ProjectEntry | null | undefined,
  revision: number,
  pageIndex: number,
  mode: WorkbenchViewMode,
): PreviewViewModel {
  const preview = project?.preview ?? null
  const fresh = Boolean(preview && preview.revision === revision)
  const image = fresh && project
    ? preview!.images.find((item) => item.page === pageIndex + 1) ?? null
    : null
  const showPreview = mode === 'preview' && Boolean(image)
  return {
    available: Boolean(preview),
    stale: Boolean(preview && revision >= 0 && preview.revision !== revision),
    showPreview,
    imageUrl: showPreview && image && project && preview
      ? previewImageUrl(sessionId, project.key, image.page, preview.revision, preview.fingerprint, preview.generatedAt)
      : null,
  }
}
