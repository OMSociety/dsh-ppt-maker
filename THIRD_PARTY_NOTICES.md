# 第三方声明

`lib/index.js` 是把 `src/` 与部分运行时依赖一起打包成的单文件，随包分发（`dsh plugin add` 只安装不构建）。
下面列出被**内联进该产物**的第三方代码及其许可；其余依赖作为普通 npm 依赖安装，各自带许可文件，不在本文件重复。

## 宿主 bundle 的许可与源码

内联范围由 [host bundle policy](scripts/host-bundle-policy.mjs) 定义。完整许可文本、版权声明、版本与校验值见 [host-bundle manifest](third_party/host-bundle/manifest.json) 和 [许可目录](third_party/host-bundle/licenses/)。

| 包 | 版本 | 许可 |
|---|---|---|
| yaml | 2.9.1 | ISC |
| fflate | 0.8.4 | MIT |
| @xmldom/xmldom | 0.9.12 | MIT |
| @deepseek-ai/libreoffice-kit | 0.1.2 | MPL-2.0，另保留上游 NOTICE |
| @office-kit/pptx-preview | 0.23.0 | MIT |
| fontkit | 2.0.4 | MIT，含 base64-arraybuffer 署名 |
| @swc/helpers | 0.5.23 | Apache-2.0 |
| base64-js | 1.5.1 | MIT |
| brotli | 1.3.3 | MIT；Google decoder 文件为 Apache-2.0 |
| clone | 2.1.2 | MIT |
| dfa | 1.2.0 | MIT |
| fast-deep-equal | 3.1.3 | MIT |
| restructure | 3.0.2 | MIT |
| tiny-inflate | 1.0.3 | MIT |
| tslib | 2.8.1 | 0BSD |
| unicode-properties | 1.4.1 | MIT |
| unicode-trie | 2.0.0 | MIT |

LibreOffice Kit 的 MPL-2.0 源码以[对应上游源归档](third_party/host-bundle/libreoffice-kit-0.1.2-source.tar.gz)随包提供；源码版本、构建方法、修改内容及在线获取方式见 [SOURCE.md](third_party/host-bundle/SOURCE.md)。资源定位修改的可编辑源码由随包的 [host-bundle-policy.mjs](scripts/host-bundle-policy.mjs) 提供。源码与修改保留 MPL-2.0 权利，项目自有代码采用 [MIT-NA](LICENSE)；第三方代码适用各自许可。

`brotli` 的 Google 版权及 Apache 头见 [decoder 声明](third_party/host-bundle/licenses/brotli-Apache-NOTICE.txt)，Apache 完整条款见 [Apache-2.0 文本](third_party/host-bundle/licenses/swc-helpers-LICENSE)。LibreOffice adapter 的 [NOTICE](third_party/host-bundle/licenses/deepseek-ai-libreoffice-kit-NOTICE) 保留 DeepSeek MIT 内容及 LibreOffice/ASF 字体名称数据来源。

## 基础内联组件声明

### yaml

ISC 许可，Copyright Eemeli Aro <eemeli@gmail.com>。

```
Permission to use, copy, modify, and/or distribute this software for any purpose
with or without fee is hereby granted, provided that the above copyright notice
and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS
OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER
TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

### fflate

MIT 许可，Copyright (c) 2026 Arjun Barrett。

### @xmldom/xmldom

MIT 许可，Copyright 2019 - present Christopher J. Brody and other contributors，
Copyright 2012 - 2017 @jindw <jindw@xidea.org> and other contributors。

MIT 许可正文（上述两个 MIT 组件同文）：

```
Permission is hereby granted, free of charge, to any person obtaining a copy of
this software and associated documentation files (the "Software"), to deal in
the Software without restriction, including without limitation the rights to
use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## 作为普通依赖安装（未内联）

`@office-kit/pptx`、`@resvg/resvg-js`、`image-size`、`subset-font` 与宿主提供的
`@deepseek-ai/dsh-native-command` 保持外部模块加载，各自许可随其包提供。

LibreOffice Kit 和 preview 的资源仍使用其完整安装包：worker、原生引擎、引擎源码材料及声明保留原包布局；preview 字体的 OFL-1.1 / Apache-2.0 文本由其 `fonts/LICENSES.md` 提供。它们的 JavaScript 内联范围与声明见上表。

## Vendored：ppt-master SVG → DrawingML 转换器

`skills/ppt-maker/vendor/ppt-master/` 收录自 [ppt-master](https://github.com/hugohe3/ppt-master)
（commit `7e0df6705de0cd24345210d31f07fcb5a32b6900`）的 SVG → 原生 DrawingML PPTX 转换器，
MIT 许可，**Copyright (c) 2025-2026 Hugo He**。许可全文见该目录下的 `LICENSE`；
版权头在各源文件中原样保留。

本副本在 `svg_to_pptx/drawingml/elements.py` 对 SVG 无换行文本使用固定 DrawingML
文本框。转换器行为与缓存版本由本仓库独立维护。

收录范围为 `svg_to_pptx.pptx_package.builder` 的 import 闭包。
MIT 许可条款及 `LICENSE` 中的版权声明随本副本完整分发。

该目录 `pptx_shapes/data/` 下的数据文件带各自许可：Apache-2.0 与 MIT
（见同目录 `LICENSE-APACHE-2.0.txt`、`LICENSE-OPEN-XML-SDK-MIT.txt`、`NOTICE.md`）。

Python 侧依赖（`python-pptx`、`XlsxWriter`、`skia-pathops`、`uharfbuzz`、`lxml`、`Pillow`）
由 `scripts/prepare-vendor-env.mjs` 按 `skills/ppt-maker/vendor/requirements.txt` 的 pin 版本
安装到本地虚拟环境，作为普通依赖各自带许可文件，不随本包分发。

## README 预览的 DSH 宿主外观

`scripts/preview/main.tsx` 的标签页结构、尺寸与主题变量取自
[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的
`packages/client/ui-dockkit` 与 `packages/client/ui-theme`，MIT 许可，
**Copyright (c) 2026 DeepSeek**。MIT 许可正文见本文「MIT 许可正文」。
工作台本体仍渲染本项目的正式 client 组件。

## 技能与语料

`skills/ppt-maker/` 与 `tests/corpus/` 是本项目的自有内容；语料已脱敏，不含来源机构的专名与真实人名，
生成与复查办法见 `scripts/desensitize-corpus.mjs`。
