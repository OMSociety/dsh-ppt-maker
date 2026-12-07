import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { anchorHostDependencySource, assertHostBundleMetafile } from '../scripts/host-bundle-policy.mjs'

describe('宿主字体依赖打包边界', () => {
  it.each([
    ['@deepseek-ai/libreoffice-kit', 5],
    ['@office-kit/pptx-preview/node', 1],
  ])('%s 的资源锚点保留在安装包，源码漂移拒绝构建', async (specifier, count) => {
    const filename = import.meta.resolve(specifier)
    const source = await readFile(new URL(filename), 'utf8')
    const anchored = anchorHostDependencySource(source, specifier)
    expect(anchored.match(/import\.meta\.resolve\(/g)).toHaveLength(count)
    expect(anchored).not.toContain('import.meta.url')
    expect(() => anchorHostDependencySource(source.replace('import.meta.url', 'changedLocation'), specifier)).toThrow('anchor drift')
    expect(() => anchorHostDependencySource(source + '\nconst extra = import.meta.url', specifier)).toThrow('Unmapped')
  })

  it('构建图必须包含字体解码链，同时保持 WASM 子集化链外置', () => {
    const inputs = Object.fromEntries(['fontkit','unicode-properties','unicode-trie','tiny-inflate'].map(name => [`node_modules/${name}/index.js`, {}]))
    const meta = { inputs, outputs: { 'lib/index.js': { imports: [{ external: true, path: 'node:fs' }, { external: true, path: 'subset-font' }] } } }
    expect(() => assertHostBundleMetafile(meta)).not.toThrow()
    expect(() => assertHostBundleMetafile({ ...meta, inputs: {} })).toThrow('missing inline dependency')
    expect(() => assertHostBundleMetafile({ ...meta, inputs: { ...inputs, 'node_modules/harfbuzzjs/index.js': {} } })).toThrow('resource layout')
    expect(() => assertHostBundleMetafile({ ...meta, outputs: { out: { imports: [{ external: true, path: 'fontkit' }] } } })).toThrow('Unexpected external')
    expect(() => assertHostBundleMetafile({ ...meta, outputs: { out: { imports: [{ external: false, path: './font-chunk.js' }] } } })).toThrow('single module')
  })
})
