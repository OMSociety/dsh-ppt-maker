# Changelog

本项目的更改记录在此文件。

All notable changes to this project are documented in this file.

格式基于 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)；
版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)。

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.3.1] - 2027-01-02

### 变更

- PPTX 读写引擎 `@office-kit/pptx` 升至 0.31.0，质检使用的 `@office-kit/pptx-preview` 升至 0.24.0。文字行高和段间距的计算方式有变，已有工程导出前需重新运行全页 `ppt_check`。
- 图片尺寸读取库 `image-size` 升至 2.4.0。([#17](https://github.com/OMSociety/dsh-ppt-maker/pull/17))

### 修复

- PPTX 读写使用 `fflate` 0.8.4，修复部分 ZIP 文件解压时可能卡住的问题。([#16](https://github.com/OMSociety/dsh-ppt-maker/pull/16))

### Changed

- Updated `@office-kit/pptx` to 0.31.0 for PPTX processing and `@office-kit/pptx-preview` to 0.24.0 for quality checks. Line height and paragraph spacing calculations have changed. Rerun `ppt_check` on the entire deck before exporting an existing project.
- Updated `image-size` to 2.4.0 for reading image dimensions. ([#17](https://github.com/OMSociety/dsh-ppt-maker/pull/17))

### Fixed

- PPTX processing uses `fflate` 0.8.4 to fix a possible hang when extracting certain ZIP archives. ([#16](https://github.com/OMSociety/dsh-ppt-maker/pull/16))

## [2.3.0] - 2026-12-13

### 更新说明

- 本版本以 DSH `0.3.0-rc.1` 为基线，不再支持旧版 DSH。工作台读写工程时依赖宿主 WebServer 提供的所有者身份。
- 直接调用 `ppt_*` 工具的脚本请用 `try` / `catch` 处理执行失败，不再从返回值读取 `error`。`ppt_check` 正常返回后仍需检查 `pass`：`pass: false` 表示检查已完成，但存在阻断项。

### 变更

- 工作台只轮询右侧栏当前挂载的会话，切换后忽略上一会话的迟到响应。
- 12 个 `ppt_*` 工具只为成功加载 `ppt-maker` 技能的 Agent 展开，不再因一个 Agent 使用技能而出现在其他会话中。恢复或分叉会话时，仅依据该 Agent 自己的工具声明恢复。
- 开发依赖与类型声明对齐宿主的 React 19。
- `ppt-maker` 技能补充了按需使用 `/office` 的指引，涵盖演示文稿转换、轻改后看图、从 Word 和 Excel 取材以及按 PDF 原页重建幻灯片。

### 修复

- 12 个 `ppt_*` 工具执行失败时抛出异常，避免 DSH 将失败记为成功。错误消息保留错误码、可用的状态码及修订冲突或导出受阻的具体原因。`ppt_check` 完成检查但发现阻断项时仍正常返回 `pass: false`。

### 移除

- 移除工作台对旧版 `connection.requestRejection` 接口的调用。

### Upgrade Notes

- This release targets DSH `0.3.0-rc.1` and no longer supports earlier versions. The workbench requires the owner identity supplied by the host WebServer to read and write projects.
- Scripts that call `ppt_*` tools directly should catch exceptions instead of reading `error` from the return value. After `ppt_check` returns normally, inspect `pass`: `pass: false` means the check completed and found blockers.

### Changed

- The workbench polls only the session mounted in the right sidebar and ignores late responses after a session switch.
- Loading `ppt-maker` now exposes the 12 `ppt_*` tools only to the calling agent, not to unrelated sessions. Resumed and forked sessions restore tools only from the agent's own tool declarations.
- Development dependencies and types match the host's React 19 runtime.
- The `ppt-maker` skill explains when to use `/office` to convert presentations, review edited slides, draw on Word and Excel sources, and rebuild slides from PDF pages.

### Fixed

- All 12 `ppt_*` tools now throw on execution failure so DSH does not record failures as successes. Error messages retain the error code, status when available, and details of revision conflicts or blocked exports. A completed `ppt_check` still returns `pass: false` when it finds blockers.

### Removed

- Removed calls to the legacy `connection.requestRejection` API from the workbench.

## [2.2.1] - 2026-12-08

### 修复

- 宿主入口临时内联字体解析依赖及其调用链，支持依赖缓存清理后的重复激活；Worker、CLI 和字体资源保持安装包定位。跟踪 [DSH Discussion #15098](https://github.com/deepseek-ai/deepseek-harness/discussions/15098)。

### 新增

- 发布包提供内联依赖的许可、版权声明，以及 libreoffice-kit 0.1.2 的对应源码和资源定位改写脚本。
- 构建校验覆盖资源锚点、内联依赖和外置子集化资源；回归测试验证连续五轮依赖缓存清理后的工具注册与主题读取。

### Fixed

- The host entry temporarily bundles font-parsing dependencies and their callers to support repeated activation after dependency-cache eviction. Workers, CLI entry points, and font assets retain their installed package locations. Tracked in [DSH Discussion #15098](https://github.com/deepseek-ai/deepseek-harness/discussions/15098).

### Added

- The package includes licenses and copyright notices for bundled dependencies, plus the corresponding libreoffice-kit 0.1.2 source and resource-location transformation script.
- Build checks cover resource anchors, bundled dependencies, and external subsetting assets. Regression tests verify tool registration and theme discovery across five dependency-cache eviction cycles.

## [2.2.0] - 2026-12-08

### 移除

- 移除工程级 `title` 字段及 `ppt_create` / `ppt_import` 的同名参数。工程目录末级名称是唯一工程名；包含该字段的工程报告格式错误，不自动迁移。幻灯片和图表标题保持独立。

### 修复

- 质检按组合祖先关系过滤自身包含的重叠提示，沿绘制顺序查找文字背景；渐变使用保守对比度下界，复杂背景明确提示需视觉复核。
- 工作台折线与面积图使用显式线色和线宽，面积填充独立保留。
- 面板导出文件以构建快照的历史位置命名为“第 N 版”，导出落账同时记录展示版号与并发修订号。
- 图片加载失败提示包含页码、元素标识和工程内素材路径，区分文件缺失、HTTP 访问、网络及解码错误。
- 柱、线、面积组合图按每个系列写入原生图表类型，折线与面积系列保留显式线色和线宽。
- 工作台顶栏与历史面板统一显示“第 n 版”，编号对应当前历史位置；撤销、重做和恢复同步更新展示编号，并发控制使用独立修订计数。
- 未指定字体的文本写入西文与东亚字体，主题的标题、正文字体也有显式默认值。
- 图片可在保留原始素材和等比取景的同时使用自定义路径裁形。质检指出缺省字体和可能拉伸的 `fill` 图片，并逐条列出阻断项。
- 渲染和导出可在工作台查看对应工程的成品 PNG；工具区分已请求打开和已确认显示。

### 变更

- 工作台支持单击选中、双击改字与属性编辑；选中时保持成品预览，修改内容后显示当前编辑结果。
- 随包技能以简体中文组织任务路线、场景指南与三十套设计主题；主题维护通过 YAML 文档节点同步展示名称，并在全目录校验通过后写入。
- 持续集成验证 Python 辅助脚本的字体检查、图片预览与 PPTX 输出。
- 工作台保存后自动生成当前页成品预览，串行合并渲染请求并校验内容指纹；状态显示编辑预览、生成中或失败重试。
- 引擎按样式、文字、元素、表格、图表和页面职责组织内部模块，构建与保存由统一入口调度。
- 宿主路由测试使用真实 HTTP 传输，覆盖请求超时、响应中断及错误清理。

- **开发依赖**：`@types/node` 升到 26.6.11、`vitest` 升到 5.1.2；`react`、`react-dom`、`@types/react` 固定在 18.x，与宿主随包提供的 React 18 运行期保持一致。`dependabot.yml` 对这三者的 semver-major 更新加入 ignore，并把它们移出 dev-tooling 分组，避免分组按 patterns 命中就绕过 ignore 的更新类型限制。

### Removed

- Removed the project-level `title` field and the matching `ppt_create` / `ppt_import` parameters. The final directory name is the sole project name. Projects containing this field report a schema error without automatic migration; slide and chart titles remain independent.

### Fixed

- Quality checks exclude ancestor–descendant overlap pairs and inspect text backgrounds in paint order. Gradients use a conservative contrast lower bound; complex backgrounds request visual review.
- Workbench line and area charts honor explicit line colors and widths while preserving independent area fills.
- Panel export filenames use the build snapshot's history position as “第 N 版”; export records include both the display version and concurrency revision.
- Image failures identify the page, element, and project-relative media path, distinguishing missing files, HTTP access, network, and decoding errors.
- Combination charts preserve each column, line, and area series type, including explicit line colors and widths for line and area series.
- The workbench toolbar and history panel display the current history position as “第 n 版”. Undo, redo, and restore update both labels while concurrency checks use a separate revision counter.
- Text without a specified font carries explicit Latin and East Asian typefaces; theme heading and body fonts also have explicit defaults.
- Pictures support custom crop paths while retaining the original media and proportional framing. Quality checks identify defaulted fonts and potentially stretched `fill` pictures, and list each blocker.
- After rendering or export, the workbench displays the corresponding project's final PNGs. Tools distinguish open requests from confirmed display.

### Changed

- The workbench supports click-to-select, double-click text editing, and property changes. Selection retains the rendered preview; content changes display the current editable page.
- The bundled skill organizes task routes, scenario guides, and thirty design themes in Simplified Chinese. Theme maintenance updates display names through YAML document nodes and writes only after catalog validation succeeds.
- Continuous integration checks the Python helpers for font inspection, image previews, and PPTX output.
- Saving in the workbench automatically generates the current page's final preview, serializes and coalesces render requests, and validates content fingerprints. Status distinguishes editing, rendering, and retryable failures.
- Internal engine modules separate styles, text, elements, tables, charts, and slides, with a single build/save entry point.
- Host route tests use real HTTP transport and cover request deadlines, interrupted responses, and error cleanup.

- **Dev dependencies**: `@types/node` moves to 26.6.11 and `vitest` to 5.1.2; `react`, `react-dom` and `@types/react` stay on 18.x to match the React 18 runtime the host supplies. `dependabot.yml` ignores semver-major updates for all three and keeps them out of the dev-tooling group, so a pattern match cannot bypass the ignore's update-type limit.

## [2.1.0] - 2026-11-25

### 变更

- **工程创建与全量导入**只接受新目录或空目录。非空目标返回 `409 ProjectAlreadyExists`，已有文件保持原样。
- **协同编辑**用递增的 `manifest.revision` 检查每次内容变更，包括撤销和重做；`historyCursor` 单独标记撤销组。打开 2.0.4 工程时只读，首次成功变更时记录游标。
- **SVG 源**每次 `ppt_svg action: put` 都须传 `baseRevision`。写源与可选的挂页操作一起提交；版本冲突或页型错误时，两者都保持原样。
- **渲染与导出**从工程内的相对路径读取素材。使用外部图片时，先将图片保存到工程内，再引用本地文件。
- **导入说明**区分原生图表、保留组合关系的子元素、带可用绘图缓存的 SmartArt（展开并记为 `degraded`）和原位占位（`dropped`）。只需改字、换图或调页序时，可用 `ppt_patch` 保留未编辑部件。
- **包检查**以实际 npm 包成员核对导出与文件声明，缺件或打入本机 Python 环境标记均判失败。维护说明以 `package.json` 的 `dependencies` 为引擎版本依据。

### Changed

- **Project creation and full import** accept a new or empty directory. A non-empty target returns `409 ProjectAlreadyExists` with its contents intact.
- **Collaborative edits** use a monotonically increasing `manifest.revision` for content changes, including undo and redo. `historyCursor` tracks the undo group separately. Opening a 2.0.4 project is read-only; the first successful change records its cursor.
- **SVG sources** require `baseRevision` on every `ppt_svg action: put`. The source and optional page attachment commit together; a stale revision or an incompatible page leaves both untouched.
- **Rendering and export** read media using project-relative paths. Save external images in the project before referencing them.
- **Import guidance** distinguishes native charts, grouped child elements, SmartArt with a usable drawing cache (expanded and reported as `degraded`), and in-place placeholders (`dropped`). Use `ppt_patch` for text, image, or page-order changes when untouched parts must be preserved.
- **Package checks** compare declared exports and files with actual npm package members and fail on missing entries or an included local Python environment marker. Maintainers use `dependencies` in `package.json` as the source of engine versions.

## [2.0.4] - 2026-11-24

### 修复

- **右侧栏面板在 DSH 0.2.3-alpha.1 及之后的宿主上恢复可用。** 新宿主的 `connection` 不再提供 `requestRejection`，此前所有 `/ppt-maker/api/*` 请求被一律拒绝（403）。现在有 `requestRejection` 的宿主沿用它；没有时，路由按 handler 第三参 Peer 判定，仅 `principal.kind` 为 `owner` 的请求放行，其余 403。

### Fixed

- **The right-sidebar panel works again on DSH 0.2.3-alpha.1 and later.** The newer host's `connection` no longer provides `requestRejection`, so every `/ppt-maker/api/*` request was refused with 403. Hosts that provide `requestRejection` keep using it; otherwise the route checks the handler's third argument (Peer) and admits only `principal.kind === 'owner'`, answering 403 for everything else.
## [2.0.3] - 2026-11-24

### 修复

- **含 SVG 页的 .pptx 现在能被 PowerPoint 打开。** 导出时把 SVG 编译页并入主 deck 会复制出一套自己的母版，新母版的编号又与既有版式编号相同；PowerPoint 因此报「文件或目录损坏且无法读取」（0x80070570），而 LibreOffice、WPS 与 python-pptx 都能照常打开。现在 SVG 页挂到主 deck 既有版式上，包内只剩原有的母版。

### Fixed

- **A .pptx containing SVG pages now opens in PowerPoint.** Merging a compiled SVG page into the deck used to copy a second master whose ID collided with an existing layout ID, so PowerPoint reported a corrupt file (`0x80070570`) while LibreOffice, WPS and python-pptx opened it fine. SVG pages now attach to a layout of the existing master, leaving a single master in the package.

## [2.0.2] - 2026-11-24

### 新增

- **`export.transitionMs` 调整转场时长。** 毫秒数（1–60000），对所有 deck 级转场生效。

### 变更

- **默认转场改为平滑，平滑 2 秒、其余 0.7 秒。**

### Added

- **`export.transitionMs` sets the transition duration.** Milliseconds (1–60000), applied to every deck-level transition.

### Changed

- **The default transition is now Morph, at 2 seconds; the others run 0.7 seconds.**

## [2.0.1] - 2026-11-24

### 变更

- **默认页面转场改为平滑（`morph`）。** `export.transition` 的默认值与新建工程写入的值由 `fade` 改为 `morph`，导出写成 `<p159:morph option="byObject"/>`：相邻页保留同名元素时做位移与缩放动画，不识别平滑的软件回退为淡入淡出；`fade`、`auto`、`none` 仍可显式选用。

### 修复

- **插件安装不再被构建脚本拦截。** 依赖的 `@deepseek-ai/libreoffice-kit` 固定为 0.1.2：0.2.x 起新增的 `koffi` 带安装脚本，pnpm 默认拒绝执行，`dsh plugin add` 以 `ERR_PNPM_IGNORED_BUILDS` 失败，用户需手动放行；0.1.2 没有该依赖，安装不需要任何额外声明。

### Changed

- **The default page transition is now Morph (`morph`).** The default of `export.transition` and the value written into new projects change from `fade` to `morph`. The export writes `<p159:morph option="byObject"/>`, which animates movement and scaling between same-named objects on adjacent pages and falls back to a fade in software that does not know Morph; `fade`, `auto` and `none` stay selectable.

### Fixed

- **Installing the plugin is no longer blocked by a build script.** `@deepseek-ai/libreoffice-kit` is pinned to 0.1.2: from 0.2.x it pulls in `koffi`, which has an install script that pnpm refuses to run by default, so `dsh plugin add` failed with `ERR_PNPM_IGNORED_BUILDS` and the user had to allow the build by hand. 0.1.2 has no such dependency, so installation needs no extra declaration.
## [2.0.0] - 2026-11-23

### 更新说明

2.0.0 采用 PPTD `schema: 2`；`docs/pptd-spec.md` 提供全量自包含的工程格式与工作流规格，工具链对不支持的 schema 返回 `UnsupportedSchemaError` 及迁移指引。

### 新增

- **SVG 页面轨**：`.page` 支持 `pageType: svg`，整页 SVG 经 vendored 转换器编译为原生 DrawingML（文本框/自选图形，PowerPoint 内可逐元素编辑），与普通页统一构建、质检与导出。新增 `ppt_svg` 工具（put / compile，工具总数 12 个）与 `ppt_edit` 的 `update_svg_source` 操作；编译产物按 SVG 内容 + 转换器版本 + 主题哈希缓存；源页导入主画布时统一页面尺寸与坐标单位，无换行文本保持单行。转换器来自 ppt-master（MIT，Copyright (c) 2025-2026 Hugo He），Python 环境由 `scripts/prepare-vendor-env.mjs` 一键准备。
- **母版与版式**：`deck.masters` 声明真实 OOXML 母版/版式（共享装饰图形 + 占位框），页以 `layoutRef: {name}` 挂接；挂不存在的版式名返回 `UnknownLayoutError`（spec §3.4）。
- **图表**：`chart` 元素支持散点、气泡（每系列独立 x / y / size 列，可按列值分组成系列）、雷达（`areaColor: false` 画轮廓）与 K 线（`candlestick`，有无 `open` 分别写开高低收与高低收），图例按 `legend` 写出；支持横向条形图（`yAxis.type: "category"`）、堆叠、数值标签、坐标轴开关与空值；图表容器、系列与饼切片支持图案填充（`PatternFill`），绘图区位置写 `plotLayout`，饼 / 环形图支持 `innerRadius`、`startAngle` 与逐点标签 `dataLabels.points`。
- **逆向保真**：导入时原始 .pptx 存档至 `source/original.pptx`；导出以源存档为骨架，内容未变的页原样沿用（SmartArt、OLE 等未映射对象随之保留），改过的页按 PPTD 重建并挂回源版式，页上未映射对象按占位位置从源存档拷回原件，主题与母版来自源文件（spec §10.4）。媒体海报帧、嵌入对象替代图等预览图随占位导入，工作台据此显示。
- **逆向映射**：源文件的组合关系记入元素 `group` 并在重建页按原层级还原（spec §6.0）；原生条形、柱形、折线、面积、饼图、环形图、散点、气泡、雷达与股价图逆向为可编辑的 PPTD chart，系列色、逐点色、图案填充、绘图区位置与逐点标签按源文件解析（spec §10.5）；带绘图缓存的 SmartArt 展开为一组可编辑形状（spec §10.6）；文字渐变、文字描边、文字阴影与形状、背景的图案填充按原样导入导出（`content.gradient`、`content.outline`、`content.shadow`、`PatternFill`）。
- **PDF 导出**：`ppt_export` 传 `pdf` 时同时导出 PDF。
- **工作台**：SVG 页整页真实预览；table、chart 元素用 DOM / SVG 直渲，支持柱、折线、面积、饼 / 环形图、散点、气泡、雷达、K 线与图案填充；版本历史显示可读的编辑说明；README 预览由正式 client 组件与真实 PPTD 数据直接生成。
- **质量门**：文字溢出按工程实际字体的真实字形宽度量测（fontkit 量测器，解析失败自动回退启发式）；对比度判定细化到逐 run 文字颜色；`ppt_render` 结果列出每页预览图的绝对路径，供 `read_image` 看图；质检落账记录页面覆盖，未覆盖全页的落账不能放行整份导出（`QaCoverageIncomplete`）。
- **统一发布管线**：`src/core/release/` 收口模型导出与面板导出——QA 指纹门禁（deck + pages + media + 检查器版本 + SVG 转换器版本）→ 构建 + 字体嵌入 → postflight 回读（ZIP 重解析 + 库级校验）→ SHA-256 落账。面板导出在质检落账缺失、只覆盖部分页或已过期时就地跑全页规则质检，有阻断才以 409 `QaBlocked` 拦下并列出问题；导出文件命名为 `<工程目录名>-r<修订>.pptx`，落在工程 `export/` 下。
- **主题可执行化**：30 个设计系统主题各配机器可读 `theme.yml`（颜色/字体），`ppt_create` 选定主题后真实写入 `deck.theme`。
- **内置技能重写**：`skills/ppt-maker/SKILL.md` 按「定方向 → 建页 → 看渲染图改稿 → 质检 → 导出」组织，增加审稿自问角度与一次写对的字段要点。

### 变更

- `docs/pptd-spec.md` 重写为全量自包含规格（§0–§11 + 附录 A/B），不再承继上游快照。
- 写操作一律必带 `baseRevision`：`ppt_edit`、`ppt_undo`、`ppt_redo`、`ppt_svg` 挂页，以及面板的撤销、重做与历史恢复；基线过期返回 409 `RevisionMismatch` 并附最新 revision。
- 元素字段按规格校验：text 需 `content.text`，shape 需 `shapeName`，line 需 `viewBox` 与 `points`，`fill` 需对象，表格行列比例之和为 1，图表数据按 spec §11.6 的九个错误码校验。文本、备注、标题等字面字段按原文处理，`$` 引用只在样式字段解析。
- 面板路由：同源判定要求 Origin 与 Host 同主机（局域网地址可用）；`/ppt-maker/api/*` 的所有请求先经 `ctx.connection.requestRejection` 完成宿主统一访问检查，401/403 在路由解析、会话工作目录解析与请求体读取之前结束；内部错误统一返回 500 且不回显路径，缺失文件返回 404；SVG 媒体响应带 `nosniff` 与沙箱 CSP。
- `ppt_check` 结果标明质检覆盖页；校验阻断的错误消息直接列出前 5 条问题。字体嵌入幂等且产物字节确定，`check:build` 按内容哈希比对 `lib/` 产物。

### 移除

- `skills/ppt-maker/reference/pptd.md`（增量承继的上游快照）：全部条款已内化进 `docs/pptd-spec.md`。
- 1.x PPTD 工程格式支持：协议直接换代到 `schema: 2`，不含旧格式兼容层。
- `customFonts` 字段：字体文件放工程 `assets/fonts/`，写了 `customFonts` 返回 `SchemaError`。
- 逆向导入写入的 `page.title`。

### 修复

- `ppt_render` 与面板的 PPTX 预览统一经 PDF 渲染，按请求 DPI 输出完整画布，Windows 显示缩放（如 125%）下不再放大裁切。
- `ppt_import` 对缺失或空白 `source` 返回可序列化的 `InvalidArgument`；同页重复 `shapeId` 生成唯一元素 ID 并保持占位、报告与动画引用一致；`transition.effect` 为 `none` 时省略页面转场，点击动画映射为 `onClick`（[#13](https://github.com/OMSociety/dsh-ppt-maker/issues/13)）。
- 逆向导入：非文本框形状内的文字拆为形状加叠放文本并记入降级报告；`normAutofit` 缩放计入字号与行距；连接线按实际端点、翻转与箭头导入；合并单元格的覆盖格省略；图片按真实格式保存扩展名；组合内的形状只导入一次。
- 导出：元素 `opacity` 写入实色与渐变填充、实色描边、图片和文字透明度，无法写入时给出警告；表格跳过旋转并警告；文本元素 `content.align` 的水平对齐写入 PPTX；自定义形状路径支持 `S`、`Q`、`A` 指令。
- 原生表格挂「无样式、无网格」表格样式，单元格边框逐边显式写出（未写的边按规格默认黑色 1px，`null` 为无线），WPS 与 PowerPoint 不再叠加内置样式的白色网格线；单元格未写 `align` 时按规格默认 `[center, middle]` 写入垂直居中；表格末行未单独设置样式时继续应用 `bodyStyles`。
- 质检：对比度在元素无填充时回落到页面背景；`fontEmbed: off` 时许可证检查不误报；字形量测按实际字重注册字体。
- 工作台：外部改动与冲突横幅按当前工程重新加载；导出不推进编辑基线；重做后刷新撤销状态；请求超时给出提示；带属性的富文本往返保真，超链接安全渲染，脚本类标签连同内容剔除；版本历史只显示最后一次请求的预览；抽屉支持焦点管理与 Esc；画布元素可键盘操作并带无障碍标签；最后一页不可删且删除前确认；越界元素给出提示；缩略图文字对齐与画布一致；表格按逐边边框渲染；工程读取失败时显示错误；画布缩放与位置对齐到设备像素，贴边色块边缘不再透出底色细线。
- `ppt_open` 与 `ppt_import` 在面板桥晚于工具就绪时仍能发出打开请求；`ppt_open` 无面板桥时如实说明未发出请求；`ppt_patch` 报告保留与丢失的部件数。

### Added

- **SVG page track**: `.page` supports `pageType: svg`; the vendored converter compiles each full-page SVG into native DrawingML (text boxes and shapes, editable element by element in PowerPoint), with the same build, quality-check, and export pipeline as native pages. The `ppt_svg` tool (put / compile; 12 tools in total) and the `update_svg_source` operation in `ppt_edit` are new; compiled artifacts are cached by SVG content + converter version + theme hash; source pages imported into the main canvas share its page size and coordinate units, and non-wrapping text stays on one line. The converter comes from ppt-master (MIT, Copyright (c) 2025-2026 Hugo He), and `scripts/prepare-vendor-env.mjs` prepares its Python environment.
- **Masters and layouts**: `deck.masters` declares real OOXML masters/layouts (shared decorative shapes + placeholder frames), and pages attach through `layoutRef: {name}`; unknown layout names return `UnknownLayoutError` (spec §3.4).
- **Charts**: `chart` elements support scatter and bubble (per-series x / y / size columns, groupable by a column value), radar (`areaColor: false` draws an outline) and candlestick (with or without `open`, written as open-high-low-close or high-low-close), with legends following `legend`; horizontal bars (`yAxis.type: "category"`), stacking, value labels, axis switches, and null values; pattern fills (`PatternFill`) on chart containers, series, and pie slices; `plotLayout` for plot-area placement; and `innerRadius`, `startAngle`, and per-point labels (`dataLabels.points`) on pie and doughnut charts.
- **Import fidelity**: the original .pptx is archived at `source/original.pptx` during import; export uses that archive as the skeleton, keeping unchanged pages as-is (unmapped objects such as SmartArt and OLE stay intact) and rebuilding edited pages from PPTD on their source layouts while copying unmapped objects back from the archive at their placeholder positions, with theme and masters taken from the source file (spec §10.4). Preview images such as media poster frames and OLE fallback pictures import with the placeholder and show in the workbench.
- **Import mapping**: source groups are recorded in each element's `group` path and rebuilt pages restore the original nesting (spec §6.0); native bar, column, line, area, pie, doughnut, scatter, bubble, radar, and stock charts import as editable PPTD charts, with series colors, per-point colors, pattern fills, plot-area placement, and per-point labels resolved from the source file (spec §10.5); SmartArt graphics with a drawing cache expand into a group of editable shapes (spec §10.6); gradient text, text outlines, text shadows, and pattern fills on shapes and backgrounds round-trip as authored (`content.gradient`, `content.outline`, `content.shadow`, `PatternFill`).
- **PDF export**: `ppt_export` accepts `pdf` to write a PDF alongside the .pptx.
- **Workbench**: full-page SVG previews; direct DOM/SVG rendering for table and chart elements, covering bar, line, area, pie, doughnut, scatter, bubble, radar and candlestick charts with pattern fills; readable edit descriptions in the version history; README previews generated directly from the production client components and real PPTD data.
- **Quality gates**: text overflow is measured with real glyph widths from the project's fonts (fontkit measurer, with heuristic fallback when parsing fails); contrast checks use per-run text colors; `ppt_render` lists the absolute path of every preview image for `read_image`; quality-check records include page coverage, and partial-page checks cannot authorize full-deck export (`QaCoverageIncomplete`).
- **Unified release pipeline**: `src/core/release/` handles both model-driven and panel exports—QA fingerprint gate (deck + pages + media + checker version + SVG converter version) → build + font embedding → postflight readback (ZIP reparse + library validation) → SHA-256 record. Panel export runs a full-deck rule check on the spot when the QA record is missing, partial, or stale, and only a blocker stops it with 409 `QaBlocked` listing the issues; exported files are named `<project folder>-r<revision>.pptx` under the project's `export/`.
- **Executable themes**: each of the 30 design-system themes has a machine-readable `theme.yml` (colors/fonts), and `ppt_create` writes the selected theme into `deck.theme`.
- **Rewritten built-in skill**: `skills/ppt-maker/SKILL.md` follows direction → building pages → reviewing rendered images → quality check → export, with self-review questions for design and field-level guidance for getting pages right the first time.

### Changed

- `docs/pptd-spec.md` is now a complete, self-contained specification (§0–§11 + appendices A/B) rather than an extension of an upstream snapshot.
- Every write requires `baseRevision`: `ppt_edit`, `ppt_undo`, `ppt_redo`, `ppt_svg` page attachment, and the panel's undo, redo, and history restore; a stale baseline returns 409 `RevisionMismatch` with the latest revision.
- Element fields are validated against the spec: text needs `content.text`, shape needs `shapeName`, line needs `viewBox` and `points`, `fill` must be an object, table row/column ratios sum to 1, and chart data is checked with the nine error codes in spec §11.6. Literal fields such as text, notes, and titles are taken verbatim; `$` references resolve only in style fields.
- Panel routes: same-origin checks require Origin and Host to name the same host (LAN addresses work); every `/ppt-maker/api/*` request first passes through `ctx.connection.requestRejection` for unified host access checks, with 401/403 responses ending before route parsing, session working-directory resolution, and request-body reading; internal errors return 500 without echoing paths, missing files return 404, and SVG media responses carry `nosniff` and a sandbox CSP.
- `ppt_check` results state which pages were checked; validation-blocker messages list the first five issues. Font embedding is idempotent with byte-deterministic output, and `check:build` compares `lib/` artifacts by content hash.

### Removed

- `skills/ppt-maker/reference/pptd.md` (the incremental upstream snapshot): all clauses are incorporated into `docs/pptd-spec.md`.
- Support for the 1.x PPTD project format: the protocol moves directly to `schema: 2` without a legacy compatibility layer.
- The `customFonts` field: font files go in the project's `assets/fonts/`, and `customFonts` returns `SchemaError`.
- `page.title` written by import.

### Fixed

- `ppt_render` and the panel render PPTX previews through PDF at the requested DPI with the full canvas preserved, so Windows display scaling (for example 125%) no longer enlarges and crops them.
- `ppt_import` returns a serializable `InvalidArgument` for a missing or blank `source`; duplicate `shapeId` values on one page produce unique element IDs while preserving placeholder, report, and animation references; `transition.effect` set to `none` omits the page transition, and click animations map to `onClick` ([#13](https://github.com/OMSociety/dsh-ppt-maker/issues/13)).
- Import: text inside non-text-box shapes is split into a shape plus an overlaid text element and recorded as degraded; `normAutofit` scaling is applied to font size and line spacing; connectors import with their real endpoints, flips, and arrows; covered cells of merged ranges are omitted; images keep an extension matching their real format; shapes inside groups are imported once.
- Export: element `opacity` is written to solid and gradient fills, solid strokes, images, and text, with a warning where it cannot be written; tables skip rotation with a warning; horizontal alignment from a text element's `content.align` is written to PPTX; custom shape paths support the `S`, `Q`, and `A` commands.
- Native tables use the "No Style, No Grid" table style and write every cell border side explicitly (unwritten sides take the spec default of 1px black, `null` means no line), so WPS and PowerPoint no longer add the built-in style's white grid lines; cells without `align` take the spec default `[center, middle]`, including vertical centering; the last table row continues to use `bodyStyles` when it has no dedicated style.
- Quality checks: contrast falls back to the page background when an element has no fill; license checks no longer misfire with `fontEmbed: off`; glyph measurement registers fonts by actual weight.
- Workbench: external-change and conflict banners reload the current project; export leaves the edit baseline unchanged; redo refreshes undo state; request timeouts show a message; rich text with attributes round-trips intact, links render safely, and script-like tags are dropped with their content; version history shows only the latest requested preview; drawers manage focus and close on Esc; canvas elements are keyboard-operable with accessible labels; the last page cannot be deleted and deletion asks for confirmation; out-of-canvas elements show a notice; thumbnail text alignment matches the canvas; tables render per-edge borders; project read failures show an error; the canvas scale and position snap to device pixels, so edge-to-edge blocks no longer show a thin line of the background color.
- `ppt_open` and `ppt_import` send open requests even when the panel bridge becomes ready after the tools; without a panel bridge `ppt_open` states that no request was sent; `ppt_patch` reports kept and lost part counts.

## [1.0.1] - 2026-11-02

### 新增

- `tests/corpus/` 随仓库分发 20 份脱敏 pptx；干净克隆可直接运行 25 个语料用例。
- `scripts/desensitize-corpus.mjs`：语料脱敏（地点、日期、届次换成占位），带 `--check` 复查模式。
- `THIRD_PARTY_NOTICES.md`：列出内联进 `lib/index.js` 的第三方代码及其许可。
- `.github/workflows/ci.yml`：安装、类型检查、挂载核对、构建漂移核对与轻量单测。

### 变更

- `package-lock.json` 的解析地址统一到 `registry.npmjs.org`（原混有 38 条镜像地址，npm 12 默认拒绝从非 registry 主机取包，`npm ci` 直接失败）。
- `allowScripts` 按包名放行 `esbuild`，不再钉死已被上游抬走的 `0.27.7`。
- `dsh.manifestVersion` 补为 `1`。

### 修复

- 干净克隆上 `npm ci` 因镜像地址失败的问题。

### Added

- `tests/corpus/` ships 20 desensitized pptx files with the repository; a clean clone can run all 25 corpus cases directly.
- `scripts/desensitize-corpus.mjs` desensitizes the corpus (locations, dates, and edition numbers replaced with placeholders) and provides a `--check` verification mode.
- `THIRD_PARTY_NOTICES.md` lists third-party code bundled into `lib/index.js` and its licenses.
- `.github/workflows/ci.yml` runs installation, type checking, mount verification, build-drift verification, and lightweight unit tests.

### Changed

- Resolution URLs in `package-lock.json` now consistently use `registry.npmjs.org` (previously mixed with 38 mirror URLs; npm 12 rejects fetching from non-registry hosts by default, causing `npm ci` to fail).
- `allowScripts` permits `esbuild` by package name instead of pinning the superseded upstream version `0.27.7`.
- `dsh.manifestVersion` is set to `1`.

### Fixed

- `npm ci` failures caused by mirror URLs in clean clones.
