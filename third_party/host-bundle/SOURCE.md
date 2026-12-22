# Host bundle source and licenses

The host bundle combines the packages listed in [manifest.json](manifest.json). Each package retains its stated license; the project's [MIT-NA license](../../LICENSE) applies to its own code. Full license and attribution texts are in [licenses/](licenses/).

## LibreOffice Kit source

The MPL-2.0-covered adapter is `@deepseek-ai/libreoffice-kit@0.1.2`. Its Source Code Form is supplied in [libreoffice-kit-0.1.2-source.tar.gz](libreoffice-kit-0.1.2-source.tar.gz), including TypeScript implementation files, build configuration, license notices, and engine recipes from the upstream source repository.

- Repository: <https://github.com/deepseek-ai/dsh-libreoffice-kit>
- Commit: `1c7b83356495551c9ec65eb2e9cc9521fb79fa4c`
- Source download: <https://codeload.github.com/deepseek-ai/dsh-libreoffice-kit/tar.gz/1c7b83356495551c9ec65eb2e9cc9521fb79fa4c>
- Archive SHA256: `d4940fdf4ff942480b9b774bdf967a7e6a08ff74a21e48ba537be4cc541ad740`
- License: [Mozilla Public License 2.0](licenses/deepseek-ai-libreoffice-kit-LICENSE)
- Upstream attribution: [NOTICE](licenses/deepseek-ai-libreoffice-kit-NOTICE)

The source archive extracts to `dsh-libreoffice-kit-1c7b83356495551c9ec65eb2e9cc9521fb79fa4c/`. The adapter source is under `packages/entry/src/`. The source and its modifications are available under MPL-2.0; the combined executable does not restrict recipients' rights to that covered source.

### Resource-location modification

The supplied [host bundle policy](../../scripts/host-bundle-policy.mjs) is the editable source of the build-time transformation. It maps five expressions in the adapter's built entry from `import.meta.url` to `import.meta.resolve("@deepseek-ai/libreoffice-kit")`. CLI, API, conversion-worker, font-worker, and package resolution use the installed upstream package as their resource anchor. The matching upstream TypeScript locations are `engine.ts`, `runtime.ts`, `font-snapshot-state.ts`, and `index.ts` under `packages/entry/src/`.

The same policy maps the font-directory locator in `@office-kit/pptx-preview@0.23.0` to `import.meta.resolve("@office-kit/pptx-preview/node")`. The preview code retains its [MIT license](licenses/office-kit-pptx-preview-LICENSE). Fonts and engine payloads are obtained from their installed dependency packages, with those packages' own licenses and source materials.

### Reproduce the adapter and transformation

Use Node.js 22.19.0 or newer. In a scratch directory outside this plugin, extract the archive and install the following isolated tool versions in its parent directory. These match the relevant versions in the supplied upstream lockfile; the override fixes the bundler used for the comparison.

```json
{
  "private": true,
  "type": "module",
  "dependencies": {
    "typescript": "6.0.3",
    "tsdown": "0.22.14",
    "tsx": "4.23.13",
    "@types/node": "22.20.2",
    "fflate": "0.8.2",
    "fontkit": "2.0.4",
    "saxes": "6.0.0"
  },
  "overrides": { "rolldown": "1.2.8" }
}
```

Run `npm install --ignore-scripts` in that scratch parent. From the extracted source directory run:

```sh
node ../node_modules/typescript/bin/tsc -b packages/entry/tsconfig.json
node ../node_modules/tsdown/dist/run.mjs --config packages/entry/tsdown.config.ts
```

The adapter's four rebuilt JavaScript entry files have the SHA256 values in `source.publishedEntries` in [manifest.json](manifest.json). Those hashes also identify the corresponding entries in the published npm 0.1.2 archive. This procedure builds the Node adapter; native engines are separate dependency payloads.

To obtain the exact locally modified input to the host bundler, import `anchorHostDependencySource` from the supplied policy and call it with the rebuilt entry text and `"@deepseek-ai/libreoffice-kit"`. For the preview entry, use its published entry text and `"@office-kit/pptx-preview/node"`. The policy asserts the expected expression counts before applying either transformation. The plugin's source repository and build configuration are available at <https://github.com/OMSociety/dsh-ppt-maker>.

## Attribution details

- The Apache-2.0 text supplied with `@swc/helpers` also supplies the complete Apache terms for the Google decoder portions in `brotli`. Their original headers are retained in [brotli-Apache-NOTICE.txt](licenses/brotli-Apache-NOTICE.txt).
- `fontkit` uses its upstream [MIT license](licenses/fontkit-LICENSE). Its base64 decoding attribution is covered by the additional [base64-arraybuffer license](licenses/base64-arraybuffer-LICENSE).
- `dfa` and the MIT portions of `brotli` have MIT declarations in their published READMEs and package manifests. The accompanying notices preserve that declaration and the package author attribution, with the full MIT permission text.
- `tslib` is distributed under [0BSD](licenses/tslib-LICENSE.txt), with its [copyright notice](licenses/tslib-CopyrightNotice.txt).
- The source archive retains the MPL and Apache Software Foundation header in `packages/entry/src/native-font-names.ts`, together with its exact LibreOffice Core source reference.
