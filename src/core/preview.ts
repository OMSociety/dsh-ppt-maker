import { randomUUID } from 'node:crypto'
import { renameSync } from 'node:fs'
import { lstat, mkdir, readFile, realpath, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { renderPptxImages, type PipelineResult } from './export-pipeline.js'
import { ProjectError, resolveProjectDir, withProjectLock } from './project/store.js'
import { computeProjectFingerprint } from './release/fingerprint.js'

export interface ProjectPreviewIndex {
  revision: number
  fingerprint: string
  generatedAt: string
  images: Array<{ page: number; path: string }>
}

const pageName = (page: number) => `page-${String(page).padStart(2, '0')}.png`
const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === 'ENOENT'

async function previewDirectory(cwd: string, dir: string, create = false) {
  const root = await realpath(cwd)
  const project = await realpath(resolveProjectDir(cwd, dir))
  const rel = path.relative(root, project)
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('预览工程位于会话目录之外')
  const target = path.join(project, '.previews')
  if (create) await mkdir(target, { recursive: true })
  if (!(await lstat(target)).isDirectory() || path.relative(target, await realpath(target)) !== '') throw new Error('预览目录必须是工程内的实体目录')
  return target
}

async function currentIndex(cwd: string, dir: string, target: string): Promise<ProjectPreviewIndex | null> {
  const file = path.join(target, 'index.json')
  try {
    if (!(await lstat(file)).isFile()) return null
    const idx = JSON.parse(await readFile(file, 'utf8')) as ProjectPreviewIndex
    if (!idx || !Array.isArray(idx.images) || typeof idx.generatedAt !== 'string' || !idx.images.every((i) => i && Number.isSafeInteger(i.page) && i.page > 0 && i.path === `.previews/${pageName(i.page)}`)) return null
    const manifest = JSON.parse(await readFile(path.join(target, '..', 'manifest.json'), 'utf8'))
    if (idx.revision !== manifest.revision || idx.fingerprint !== await computeProjectFingerprint(cwd, dir)) return null
    return idx
  } catch (err) {
    if (missing(err) || err instanceof SyntaxError) return null
    throw err
  }
}

export async function readPreviewIndex(cwd: string, dir: string) {
  return withProjectLock(resolveProjectDir(cwd, dir), async () => {
    try { return await currentIndex(cwd, dir, await previewDirectory(cwd, dir)) }
    catch (err) { if (missing(err)) return null; throw err }
  })
}

export async function readPreviewImage(cwd: string, dir: string, page: number, expectedRevision?: number, expectedFingerprint?: string) {
  return withProjectLock(resolveProjectDir(cwd, dir), async () => {
    try {
      const target = await previewDirectory(cwd, dir)
      const idx = await currentIndex(cwd, dir, target)
      if (!idx || (expectedRevision !== undefined && idx.revision !== expectedRevision) || (expectedFingerprint !== undefined && idx.fingerprint !== expectedFingerprint) || !idx.images.some((i) => i.page === page)) return null
      const file = path.join(target, pageName(page))
      return (await lstat(file)).isFile() ? await readFile(file) : null
    } catch (err) { if (missing(err)) return null; throw err }
  })
}

function checkPreviewCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ProjectError('PreviewCancelled', '成品预览请求已取消', { status: 409 })
}

export async function renderProjectPreviews(cwd: string, pipeline: PipelineResult, pptxBytes: Uint8Array, options: { pages?: number[]; dpi?: number; signal?: AbortSignal } = {}) {
  checkPreviewCancelled(options.signal)
  const rendered = await renderPptxImages(pptxBytes, { pages: options.pages, dpi: options.dpi ?? 96 })
  const staged: Array<{ tmp: string; target: string }> = []
  const stage = async (target: string, data: Uint8Array | string) => {
    checkPreviewCancelled(options.signal)
    const tmp = `${target}.${randomUUID()}.tmp`
    staged.push({ tmp, target })
    await writeFile(tmp, data, { flag: 'wx' })
  }
  try {
    return await withProjectLock(pipeline.dir, async () => {
      checkPreviewCancelled(options.signal)
      const target = await previewDirectory(cwd, pipeline.dir, true)
      const manifest = JSON.parse(await readFile(path.join(pipeline.dir, 'manifest.json'), 'utf8'))
      if (manifest.revision !== pipeline.revision || await computeProjectFingerprint(cwd, pipeline.dir) !== pipeline.fingerprint) {
        throw new ProjectError('StalePreview', '工程在渲染期间有改动，请重新渲染', { status: 409 })
      }
      const previous = await currentIndex(cwd, pipeline.dir, target)
      const entries = new Map(previous?.images.map((i) => [i.page, i]))
      const images: Array<{ page: number; path: string; absolutePath: string; width: number; height: number }> = []
      for (const image of rendered.result.images) {
        const page = image.page ?? image.index + 1
        const name = pageName(page)
        const absolutePath = path.join(target, name)
        await stage(absolutePath, await readFile(image.path))
        entries.set(page, { page, path: `.previews/${name}` })
        images.push({ page, path: path.relative(cwd, absolutePath).replaceAll('\\', '/'), absolutePath, width: image.width, height: image.height })
      }
      const preview: ProjectPreviewIndex = { revision: pipeline.revision, fingerprint: pipeline.fingerprint, generatedAt: new Date().toISOString(), images: [...entries.values()].sort((a, b) => a.page - b.page) }
      await stage(path.join(target, 'index.json'), JSON.stringify(preview, null, 2) + '\n')
      const latestManifest = JSON.parse(await readFile(path.join(pipeline.dir, 'manifest.json'), 'utf8'))
      if (latestManifest.revision !== pipeline.revision || await computeProjectFingerprint(cwd, pipeline.dir) !== pipeline.fingerprint) {
        throw new ProjectError('StalePreview', '工程在渲染期间有改动，请重新渲染', { status: 409 })
      }
      checkPreviewCancelled(options.signal)
      // 工程锁保护索引合并；同步提交段让取消事件不能插入最终检查与发布之间。
      for (const file of staged) renameSync(file.tmp, file.target)
      return { images, missingFonts: rendered.result.missingFonts, preview }
    })
  } finally {
    try { await Promise.all(staged.map(file => rm(file.tmp, { force: true }))) }
    finally { await rendered.cleanup() }
  }
}
