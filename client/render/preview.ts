import type { ProjectEntry } from '../api'

export function previewImageUrl(sessionId: string, key: string, page: number, revision: number, fingerprint: string, generatedAt: string): string {
  return `/ppt-maker/api/preview?sessionId=${encodeURIComponent(sessionId)}&key=${encodeURIComponent(key)}&page=${page}&v=${revision}&fp=${encodeURIComponent(fingerprint)}&t=${encodeURIComponent(generatedAt)}`
}

export function previewViewOf(sessionId: string, project: ProjectEntry | null | undefined, revision: number, pageIndex: number) {
  const preview = project?.preview
  const stale = Boolean(preview && preview.revision !== revision)
  const image = !stale && preview?.images.find(item => item.page === pageIndex + 1)
  return {
    stale,
    imageUrl: image && project && preview
      ? previewImageUrl(sessionId, project.key, image.page, revision, preview.fingerprint, preview.generatedAt)
      : null,
  }
}
