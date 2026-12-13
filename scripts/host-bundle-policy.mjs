import { readFile } from 'node:fs/promises'
import { isBuiltin } from 'node:module'
import path from 'node:path'

/** One module generation owns the font decoder's JavaScript dependency graph. */
export const hostInlinePackages = [
  'yaml', 'fflate', '@xmldom/xmldom',
  '@deepseek-ai/libreoffice-kit', '@office-kit/pptx-preview',
  'fontkit', '@swc/helpers', 'base64-js', 'brotli', 'clone', 'dfa',
  'fast-deep-equal', 'restructure', 'tiny-inflate', 'tslib',
  'unicode-properties', 'unicode-trie',
]

export const hostExternalPackages = [
  '@office-kit/pptx', '@resvg/resvg-js', 'image-size', 'subset-font',
  '@deepseek-ai/dsh-native-command', '@deepseek-ai/dsh-tools/pipeline',
]

const anchors = {
  '@deepseek-ai/libreoffice-kit': {
    version: '0.1.2',
    suffix: '/@deepseek-ai/libreoffice-kit/lib/index.js',
    expressions: [
      'createRequire(import.meta.url)',
      'new URL("./cli.js", import.meta.url)',
      'new URL("./index.js", import.meta.url)',
      'new URL("./font-snapshot-worker.js", import.meta.url)',
      'new URL("./worker.js", import.meta.url)',
    ],
  },
  '@office-kit/pptx-preview/node': {
    version: '0.23.0',
    suffix: '/@office-kit/pptx-preview/dist/node.js',
    expressions: ['new URL("../fonts/", import.meta.url)'],
  },
}

/** Published dependency assets remain relative to their installed package entries. */
export function anchorHostDependencySource(source, specifier) {
  const rule = anchors[specifier]
  if (!rule) throw new Error(`Unknown host resource anchor: ${specifier}`)
  let output = source
  for (const expression of rule.expressions) {
    if (output.split(expression).length !== 2) {
      throw new Error(`Host resource anchor drift in ${specifier}: expected one ${expression}`)
    }
    output = output.replace(expression, expression.replace('import.meta.url', `import.meta.resolve(${JSON.stringify(specifier)})`))
  }
  if (/import\.meta\.url|\b__dirname\b|\b__filename\b/.test(output)) {
    throw new Error(`Unmapped host resource locator in ${specifier}`)
  }
  return output
}

/** Check executable imports, including imports emitted from bundled dependencies. */
export function assertHostBundleMetafile(metafile) {
  if (!metafile) throw new Error('Host bundle validation requires an esbuild metafile')
  for (const output of Object.values(metafile.outputs)) {
    for (const dependency of output.imports) {
      if (!dependency.external) throw new Error(`Host bundle must be a single module: ${dependency.path}`)
      if (isBuiltin(dependency.path)) continue
      if (hostExternalPackages.some(name => dependency.path === name || dependency.path.startsWith(`${name}/`))) continue
      throw new Error(`Unexpected external host dependency: ${dependency.path}`)
    }
  }
  const inputs = Object.keys(metafile.inputs).map(filename => filename.replaceAll('\\', '/'))
  for (const name of ['fontkit', 'unicode-properties', 'unicode-trie', 'tiny-inflate']) {
    if (!inputs.some(filename => filename.includes(`/node_modules/${name}/`) || filename.startsWith(`node_modules/${name}/`))) {
      throw new Error(`Host bundle is missing inline dependency: ${name}`)
    }
  }
  if (inputs.some(filename => /(?:^|\/)node_modules\/(?:subset-font|harfbuzzjs|fontverter|wawoff2|woff2sfnt-sfnt2woff)\//.test(filename))) {
    throw new Error('Font subsetting packages must retain their installed resource layout')
  }
}

/** @returns {import('esbuild').Plugin} */
export function hostBundlePolicy() {
  return {
    name: 'host-bundle-policy',
    setup(build) {
      build.initialOptions.metafile = true
      const seen = new Set()
      build.onStart(() => { seen.clear() })
      build.onLoad({ filter: /[\\/](?:@deepseek-ai[\\/]libreoffice-kit[\\/]lib[\\/]index\.js|@office-kit[\\/]pptx-preview[\\/]dist[\\/]node\.js)$/ }, async ({ path: filename }) => {
        const normalized = filename.replaceAll('\\', '/')
        const entry = Object.entries(anchors).find(([, rule]) => normalized.endsWith(rule.suffix))
        if (!entry) throw new Error(`Unexpected resource-bearing module: ${filename}`)
        const [specifier, rule] = entry
        const manifest = JSON.parse(await readFile(path.resolve(path.dirname(filename), '../package.json'), 'utf8'))
        if (manifest.version !== rule.version) {
          throw new Error(`Host resource anchor requires ${specifier}@${rule.version}, found ${manifest.version}`)
        }
        const contents = anchorHostDependencySource(await readFile(filename, 'utf8'), specifier)
        seen.add(specifier)
        return { contents, loader: 'js' }
      })
      build.onEnd(result => {
        if (result.errors.length) return
        for (const specifier of Object.keys(anchors)) {
          if (!seen.has(specifier)) throw new Error(`Host resource anchor was not applied: ${specifier}`)
        }
        assertHostBundleMetafile(result.metafile)
      })
    },
  }
}
