import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hostInlinePackages } from './host-bundle-policy.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const directory = path.join(root, 'third_party/host-bundle')
const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'))
const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
assert.equal(manifest.schemaVersion, 1, 'Unsupported host license manifest schema')
assert.equal(new Set(manifest.packages.map(item => item.name)).size, manifest.packages.length, 'Duplicate package attribution')
assert.deepEqual(manifest.packages.map(item => item.name).sort(), [...hostInlinePackages].sort(), 'Inline packages and license inventory differ')
const artifacts = new Map()
for (const artifact of manifest.artifacts) {
  assert(!artifacts.has(artifact.path), `Duplicate license artifact: ${artifact.path}`)
  assert(!path.isAbsolute(artifact.path) && !artifact.path.split(/[\\/]/).includes('..'), `Unsafe license artifact path: ${artifact.path}`)
  const bytes = await readFile(path.join(directory, artifact.path))
  assert.equal(digest(bytes), artifact.sha256, `License/source artifact drift: ${artifact.path}`)
  assert(artifact.source, `Missing artifact provenance: ${artifact.path}`)
  artifacts.set(artifact.path, artifact)
}
for (const item of manifest.packages) {
  assert.equal(lock.packages[`node_modules/${item.name}`]?.version, item.version, `Locked inline version differs: ${item.name}`)
  const installed = JSON.parse(await readFile(path.join(root, 'node_modules', item.name, 'package.json'), 'utf8'))
  assert.equal(installed.version, item.version, `Installed inline version differs: ${item.name}`)
  assert(item.notices.length > 0, `Missing attribution: ${item.name}`)
  for (const notice of item.notices) assert(artifacts.has(notice), `Untracked attribution: ${notice}`)
}
assert(artifacts.has(manifest.source.archive), 'Missing covered-source archive')
assert.equal(manifest.source.package, '@deepseek-ai/libreoffice-kit')
assert.equal(manifest.source.version, manifest.packages.find(item => item.name === manifest.source.package)?.version)
assert.equal(manifest.source.transform, 'scripts/host-bundle-policy.mjs')
for (const [entry, hash] of Object.entries(manifest.source.publishedEntries)) {
  assert.equal(digest(await readFile(path.join(root, 'node_modules', manifest.source.package, entry))), hash, `Covered-source correspondence drift: ${entry}`)
}
const sourceNotice = await readFile(path.join(directory, 'SOURCE.md'), 'utf8')
assert(sourceNotice.includes(manifest.source.commit) && sourceNotice.includes(manifest.source.archive), 'Source notice does not identify covered source')
console.log(`[check-host-bundle-licenses] ${manifest.packages.length} packages; ${artifacts.size} hashed license/source artifacts; adapter entry hashes match`)
