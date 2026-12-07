import { defineConfig } from 'tsup'
import { hostBundlePolicy, hostExternalPackages, hostInlinePackages } from './scripts/host-bundle-policy.mjs'

/**
 * Single-file ESM build → lib/index.js (committed with the package;
 * plugin/index.mjs is a thin shell re-exporting it).
 *
 * Font decoding and preview JavaScript share one module generation. Engine
 * workers, fonts and native resources remain in their installed packages.
 */
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node22.19',
  splitting: false,
  outDir: 'lib',
  // 产物是固定单文件 index.js，clean 没有收益；client.js 由 build-client.mjs
  // 写入同一目录，clean: true 会让「只跑 tsup」把浏览器半侧产物一起抹掉。
  clean: false,
  dts: false,
  sourcemap: false,
  // `yaml` is CJS: inlining it into ESM leaves esbuild's `__require` shim with
  // no `require` in scope ("Dynamic require of \"process\" is not supported").
  // Defining it from import.meta.url keeps the bundle single-file + working.
  banner: {
    js: [
      "import { createRequire as __pptCreateRequire } from 'node:module';",
      'const require = __pptCreateRequire(import.meta.url);',
      '// dsh-ppt-maker — built artifact (tsup). Do not edit; edit src/ and run `npm run build`.'
    ].join('\n')
  },
  noExternal: hostInlinePackages,
  external: hostExternalPackages,
  esbuildPlugins: [hostBundlePolicy()]
})
