---
name: ppt-maker
description: 设计、生成、重做与导出逐元素可编辑的 PPT 演示文稿。优先使用注册的十二个 ppt_* 工具完成创建、批量编辑、撤销重做、SVG 页面编译、光栅渲染、规则与视觉质检、PPTX/PDF 导出，以及既有 .pptx 逆向建工程或局部轻改。内置学术、咨询、金融、促销、工作五族共 30 套设计系统。当用户要求制作或修改 PPT、PowerPoint、PPTX、幻灯片、演示文稿、答辩、汇报、路演、讲义、课件、信息图、海报，或要求套用设计风格、美化既有演示文稿、转换 .pptd 与 .pptx 时使用。
---

# ppt-maker：制作结构清晰、视觉统一、逐元素可编辑的演示文稿

本技能面向演示文稿的设计、制作、改稿与导出任务。最终交付的 `.pptx` 由纯 TypeScript 引擎在本地构建，除随包附带的占位保留原件（如未展开的 SmartArt、OLE、音视频等）与 SVG 页经转换器生成的矢量组外，其余原生文本框、形状、图表与表格在 PowerPoint 或 WPS 中均可直接选中编辑。操作全程优先调用插件注册的十二个 `ppt_*` 工具（参数 `dir` 为相对当前会话工作目录的工程路径）。

## 一、任务路线选择（先选路，再动手）

先看交付目标。只想看已有文件的几页或把 `.pptx` 转成 PDF、ODP 时，用下方的 Office 工具即可，无需建工程。制作或改稿时按下表选路：

| 用户带来了什么、想得到什么 | 第一步动作 | 验收与完成条件 |
|---|---|---|
| 提纲、文档或素材，要新做一套文稿 | 明确受众、核心判断、已有素材与交付格式；用 `ppt_create` 建工程，先做代表页验证视觉方向再铺开全套 | 全页 `ppt_check` 无阻断项，`ppt_render` 逐页看图无瑕疵，`ppt_export` 导出并交付成品路径 |
| 已有 `.pptx`，只要改字、换图或调页序 | 定位目标页与对象，直接调用 `ppt_patch` 另存新文件（不建 PPTD 工程） | 核对改动、输出路径与 `lostParts`，按下方指引复看改动页 |
| 已有 `.pptx`，要重排、换风格或系统改稿 | 调用 `ppt_import` 逆向建工程，先读 `import.report.yml` 确认 `dropped` 与 `degraded` 保真边界，再按需改稿 | 用户关注的页面完成改稿并验收；向用户如实交代保留沿用页与降级/占位边界 |
| 已有 PPTD 工程，要继续修改 | 读取 `<dir>/manifest.json` 获取当前 `revision` 与页面列表，仅修改本次目标范围 | 变更已落盘，重渲预览与全页 `ppt_check` 对应当前最新内容 |

### 按需使用 Office 工具

仅在下列步骤需要时加载宿主的 `office` 技能，下一步确认所需工具可用。转换和重算返回临时文件，先用新文件名复制到会话工作目录，保留原稿；后续读写和交付用副本。工具不可用时，说明哪一步没能完成；若缺少可读原稿，请用户提供转换件。普通 PPTD 工程直接走第二节。

- **只看或转存**：用 `document_render` 指定 `pages` 看原稿，或用 `document_convert` 转成目标格式。已有 PDF 只需拆页时，用 `pypdf` 另存选页。
- **改 `.ppt` 或 `.odp`**：用 `document_convert` 转为 `pptx`，对照原稿检查字体、图表和嵌入对象。轻改前在转换件中重新定位目标，形状 ID 可能已变。单独说明转换造成的差异，`lostParts` 和导入报告只反映后续改动。原生 `.pptx` 直接处理，不做格式往返。
- **从 Word、Excel 取材**：按 `office` 的 Python 环境指引，用 `python-docx` 提取段落和表格，用 `openpyxl` 读取数据；`.doc`、`.xls` 先转为 `.docx`、`.xlsx`。图表依赖公式而结果缺失或可能过期时，先用 `document_recalculate` 重算，再用 `data_only=True` 读取副本。核对单位与数值后用 `ppt_edit` 制作原生图表，不把空值或错误值当作零。
- **从 PDF 或图片重建**：用 `pypdf` 提取 PDF 文字与页面尺寸，用 `document_render` 逐页核对版式；扫描页需看图或另做 OCR，图片原稿直接看图。按新稿路线用 `ppt_create`、`ppt_edit` 重建可编辑元素，复杂矢量页用 `ppt_svg`，不要把整页截图当作可编辑页面。
- **轻改后看图**：把 `ppt_patch` 返回的 `out` 作为 `document_render` 的 `input`，按成品页码（从 1 起）检查改动页的换行、遮挡、溢出与字体，调序后核对新顺序。必要时渲染原页对照。无法看图时说明未做视觉核验。

## 二、共用工程主线

新建文稿、逆向重排与既有工程续改均沿同一条工程主线推进：**明确需求 → 建工程 → 定风格与建代表页 → 批量建页 → 渲染看图 → 写入同步 → 质检 → 导出交付**。

### 1. 明确需求与素材边界

- 动手前先理清四个问题：**受众是谁、看完要理解或决定什么、全套只能记住一句话是哪句、以什么方式观看**（现场投屏、发送阅读、打印或展陈）。
- 先完整读取用户提供的全部文件与链接。材料撑不起篇幅时主动检索补充（用户明确要求不扩展除外）；信息缺失或页数、风格存在歧义时，用 `ask_user_question` 每次聚焦一个问题，将推荐方案排在第一位并标注 `(Recommended)`。
- 严禁编造数据、引用或案例；缺失事实如实标注占位或假设。

### 2. 创建或定位工程

- 新建工程调用 `ppt_create`（传入空目录或新目录 `dir`，目录末级名称就是工程名，支持中文，选用内置主题时同时传入 `designSystem` 与 `theme`）。若返回 `409 ProjectAlreadyExists`，更换新目录以保护已有文件。
- 续改工程直接读取 `<dir>/manifest.json`，以其中的 `revision` 作为后续编辑基线。

### 3. 定视觉方向并建代表页

- 确定贯穿全套的视觉方案（详见第三节索引）。选用 `executable: true` 的内置主题时，`deck.theme` 已预置 `colors`、`textStyles` 与 `tableStyles`，页内元素通过 `$key` 引用（如 `color: "$primary"`、`style: "$title"`）。
- 页眉、页脚、品牌角标等跨页共享元素写入 `deck.masters` 母版与版式，各页通过 `layoutRef: { name: "<版式名>" }` 挂接，避免逐页重复绘制。
- 页数较多时，先制作封面与 1–2 页代表性正文页，调用 `ppt_render` 出图确认方向后再批量扩展全套。

### 4. 渲染看图与视觉审稿

- `ppt_render` 会构建最终 `.pptx` 字节并经 LibreOffice + PDFium 光栅化为每页 PNG（输出至 `<dir>/.previews/page-NN.png`）。
- 每次渲染后，对返回的每个 `absolutePath` 调用 `read_image` 逐页目视检查：
  - **视觉焦点**：本页唯一核心结论是否一眼突出，其余元素是否起到衬托而非干扰作用；
  - **对齐与间距**：同列元素左边缘是否严格对齐，图标与文字是否居中，组间留白是否大于组内间距；
  - **文字与对比度**：大字号标题与多行正文是否被裁切或溢出文本框，文字与底色对比是否清晰；
  - **跨页连贯性**：相邻页面在边距、字阶与配色上是否统一，同时避免连续多页机械套用同一种版式。
- 细节拿不准时传入 `dpi: 288` 放大渲染复查，改完重渲直至无明显缺陷。

### 5. 写入操作与乐观锁同步

- 所有工程写入操作（`ppt_edit`、`ppt_undo`、`ppt_redo`、`ppt_svg` 的 `action: "put"`）均为原子提交，且必须传入 `baseRevision`。
- `baseRevision` 取**上一次写操作返回的 `revision`**（`ppt_create` 后为 `0`），不要自行根据历史条数推算。
- **遇到 `409 RevisionMismatch` 时**：错误消息中的 `expected` 是冲突发生时的工程修订号，`actual` 是本次提交的基线。先重读工程文件核对最新改动，再增量修改，严禁只替换修订号重试。

### 6. 质检门禁与导出交付

- `ppt_check` 成功执行不代表通过质检。若 `pass: false`，先按 `issues` 修复阻断项，再全页复检。`ppt_export` 被阻断时工具调用失败；从错误消息查看原因和报告位置，不要宣称已交付。
- **规则质检（`ppt_check`）**：默认检查全部页面，基于工程实际字体字形量测文字溢出，并检查元素出界、重叠、结构完整性、对比度与缺失字体，结果写入 `<dir>/manifest.json` 的 `qaReport`：
  - **首次未检（`QaReportMissing`）**：导出前尚未运行过 `ppt_check`，当前工程没有质检落账，须先跑一次全页 `ppt_check`；
  - **报告过期（`StaleQaReport`）**：质检后只要修改过工程，QA 指纹即失效并被 `ppt_export` 拒绝，重新运行全页 `ppt_check` 即可；
  - **覆盖不全（`QaCoverageIncomplete`）**：带 `pages` 参数的局部抽检结果不能用于放行整份导出，导出前必须运行不带 `pages` 的全页检查；
  - **已检未过（存在 `blocker`）**：根据返回的 `page`、`elementId` 与 `suggestion` 逐项修复后重检；
  - **警告（`warning`）**：逐条核对。未指定可继承字体的文本默认使用西文 `Calibri` 与中文 `Microsoft YaHei`，品牌用字应显式声明；有意的图文叠放（如白字压色块）会触发重叠提示，确认符合设计意图即可放行；
  - **AI 视觉层（`ai: true`）**：追加多模态视觉建议，仅作参考不阻断导出；若当前模型路由不支持图像，工具会降级返回 PNG 路径列表供自行 `read_image` 复核。
- **成品导出（`ppt_export`）**：校验 QA 指纹通过后构建 `.pptx`、执行字体嵌入并做成品 ZIP 回读校验（`postflight`），任一环节出错均拒绝落盘。`skipCheck: true` 仅跳过 QA 指纹门禁（`postflight` 仍强制执行），不可作为常规质检失败后的绕过手段。用户需要 PDF 时传入 `pdf: "<路径>.pdf"` 同步输出。
- **交付与工作台状态**：交付时提供工程目录与导出文件路径。创建、导入、渲染与导出成功时工具会自动请求右侧栏工作台定位到对应工程：返回值 `panelOpened: true` 表示面板已确认打开，`panelState: "pending"` 表示请求尚在队列中，此时不要向用户声称面板已展开；用户要求切换工程时单独调用 `ppt_open`。

## 三、按需查阅索引（遇到什么问题 → 打开哪份文档）

不必通读全部参考文件，按当前任务按需查阅即可：

| 遇到的问题或任务 | 打开哪份文档（相对本技能目录） |
|---|---|
| 确定某类文稿的论证骨架、内容密度、图表选型与常见忌讳 | 先读 `reference/slides_categories.md`，再打开对应的七类场景指南之一：`reference/slides_categories/academic-research.md`（学术研究）、`analysis-decision.md`（分析决策）、`brand-creative.md`（品牌创意）、`business-plan.md`（商业计划）、`education-training.md`（教育培训）、`management-report.md`（管理汇报）、`tech-engineering.md`（技术工程） |
| 选用内置设计系统，查清某套主题的色值作用域、16:9 字阶、标志组件与禁用红线 | 先调 `ppt_themes` 获取目录，再读 `reference/design_system/<族>/<主题>/design.md` |
| 制作单页海报、信息图或自定义宽高比画布 | `reference/general-poster.md` |
| 挑选跨平台字体配对、系统回落字族或嵌入自定义字体文件 | `reference/fonts.md`（选型与跨平台回落）与 `reference/local-fonts.md`（规范名与本机实装名映射） |
| 查找 177 个 OOXML 预设形状名（`shapeName`）与 `adjustments` 调整参数 | `reference/shapes.md` |
| 为页面或元素配置动画 preset、页面转场与时长参数 | `reference/animation-tokens.md` |
| 核对 YAML 精确字段、样式继承链、图表数据列格式、逆向规则或错误码定义 | 插件包根目录的 `docs/pptd-spec.md`（相对本技能目录为 `../../docs/pptd-spec.md`） |

## 四、工具速查表（12 个 `ppt_*` 工具）

| 工具名 | 核心职责 | 关键参数与返回字段 |
|---|---|---|
| `ppt_themes` | 列出内置五族 30 套设计系统主题 | 可选 `designSystem`；返回 `themes[{ designSystem, theme, name, path, executable }]` |
| `ppt_create` | 在新目录或空目录初始化 PPTD 工程 | 必填 `dir`；可选 `size`、`designSystem`、`theme`、`open`；返回 `manifest`（`revision: 0`） |
| `ppt_edit` | 对工程执行原子批量编辑（任一 op 失败整批回滚） | 必填 `dir`、`baseRevision`、`ops[]`（`add_page`/`remove_page`/`move_page`/`update_page`/`page_duplicate`/`add_element`/`update_element`/`remove_element`/`update_svg_source`）；返回 `revision`、`warnings` |
| `ppt_undo` / `ppt_redo` | 沿历史快照游标撤销或重做 | 必填 `dir`、`baseRevision`；可选 `steps`；返回 `revision`、`undoneOps`/`redoneOps` |
| `ppt_svg` | 写入 SVG 页源并挂接页面，或立即编译早检 | `action: "put"`（带 `baseRevision`、`name`、`svg`、可选 `page`）或 `"compile"`（带 `ref`）；返回 `ref`、`revision`、`compiled` |
| `ppt_render` | 构建最终 `.pptx` 字节并光栅化为每页 PNG | 必填 `dir`；可选 `pages`、`dpi`（默认 `96`）；返回 `images[{ page, path, absolutePath }]` |
| `ppt_check` | 运行规则质检（可选附加 AI 视觉建议） | 必填 `dir`；可选 `pages`、`ai`；返回 `pass`、`issues[]`、`warnings[]` |
| `ppt_export` | 校对 QA 指纹、嵌入字体并导出 `.pptx`（可同步导出 `.pdf`） | 必填 `dir`、`out`；可选 `pdf`、`skipCheck`；返回 `path`、`pdf`、`sha256`、`fontsUsed`、`warnings` |
| `ppt_import` | 将既有 `.pptx` 全量逆向为可编辑 PPTD 工程 | 必填 `source`；可选 `targetDir`、`mode`（`"full"`/`"surgical"`）；返回 `projectDir`、`revision`、`droppedList`、`degradedList` |
| `ppt_patch` | 对 `.pptx` 做外科手术式轻改并另存 | 必填 `source`、`ops[]`（`set_text`/`replace_image`/`move_page`）；可选 `out`；返回 `out`、`lostParts`、`appliedOps` |
| `ppt_open` | 请求右侧栏工作台定位到指定 PPTD 工程 | 必填 `dir`；返回 `panelState`、`panelOpened` |

## 五、一次写对的格式硬约束

### 1. 文本、形状与几何

- **文本样式写入 `content`**：`fontSize`、`color`、`bold`、`fontFamily`、`align`、`lineHeight`、`letterSpacing`、`padding`、`outline`、`shadow` 均放在 `content` 对象内；元素顶层只放 `elementId`、`elementType`、`bounds`、`rotation`、`opacity`、`group` 等通用属性。
- **文本框高度留足余量**：单行高度按 `fontSize × 1.3` 起算并额外留出数像素缓冲，多行按行数倍增；大字号标题框过矮会触发文字溢出 `blocker`。默认内边距 `content.padding` 为 `[3.6, 7.2, 3.6, 7.2]`（上、右、下、左，单位 px），需与色块或基线严格齐平时设为 `[0, 0, 0, 0]`。
- **形状不能内嵌文字**：带文字的色块或标签必须拆成底层的 `shape` 与上层的 `text` 两个元素（可用同一 `group` 路径绑定为整体）。
- **填充必须写成对象**：例如 `fill: { type: "solid", color: "#D0021B" }`，渐变填充至少包含 2 个色标，预设图案写 `fill: { type: "pattern", preset: "...", foreground: "#...", background: "#..." }`；直接写十六进制字符串会被校验拒绝。
- **自定义路径与画布出血**：`shapeName: "custom"` 必须同时声明 `viewBox: [w, h]` 与 `path`（支持 `M L H V C S Q A Z`），且 `viewBox` 宽高比必须与 `bounds` 宽高比一致，否则图形会被拉伸变形。元素超出画布边界会触发出界错误——需要「圆角被页边裁切」或「斜带贯穿页边」效果时，用 `custom` 路径直接绘制裁切后的轮廓，使 `bounds` 保持在画布范围内。
- **线条元素**：`elementType: "line"` 必须同时提供 `viewBox` 与至少包含两个坐标点的 `points`；粗斜带建议用细长 `custom` 平行四边形代替以获得更稳健的端点控制。

### 2. 图片取景、适配与可编辑轮廓

- **素材自包含**：先将本地或下载的图片存入工程 `<dir>/media/` 目录，再在 `.page` 中写相对路径（如 `src: "media/cover.jpg"`），禁止引用工程外路径或远程 URL。
- **三步处理顺序**：引擎固定按 **`crop`（归一化取景框） → `fit`（缩放适配） → `cropShape`（最终裁剪轮廓）** 顺序处理：
  - `fit: "cover"`（默认）：保持原图纵横比等比缩放并铺满目标框，超出部分裁切，人物与物体不发生拉伸变形；
  - `fit: "contain"`：保持纵横比完整放入目标框内，不裁切任何边缘；
  - `fit: "fill"`：按目标框宽高独立拉伸（仅用于明确需要艺术变形的场景）。
- **可编辑斜边 / 异形裁剪**：使用原图配合 `fit: "cover"` 与 `cropShape`（支持 `reference/shapes.md` 预设名或 `custom` 矢量路径）。后续调整斜边角度只需修改 `cropShape.path` 顶点坐标，无需重新处理源图：

```yaml
- elementId: hero-photo
  elementType: image
  bounds: [520, 90, 380, 420]
  src: media/site-photo.jpg
  fit: cover
  cropShape:
    shapeName: custom
    viewBox: [380, 420]
    path: "M0 0 L380 0 L380 420 L120 420 Z"
```

### 3. 图表与表格

- **原生 8 类图表**：`chart` 元素无顶层 `type`，由 `series[i].type` 决定，原生支持 `bar`、`line`、`area`、`pie`（含环形 `innerRadius`）、`scatter`、`bubble`、`radar`、`candlestick`。`bar`、`line`、`area` 三类可在同一张直角坐标图内混排；`pie`、`scatter`、`bubble`、`radar`、`candlestick` 各自仅能与同类系列同图，不与柱/线/面积混排（例如同一图内可放多个 `scatter` 或多个 `radar` 系列）。
- **扩展图表强分流（硬约束）**：`waterfall`（瀑布）、`heatmap`（热力）、`treemap`（矩形树图）、`sunburst`（旭日）、`sankey`（桑基）以及所有曲面图、三维图表在原生 PPTX 引擎中无对应写入接口，直接用 `chart` 写出会在导出时退化为占位框。需要此类图表时，**一律改用 `ppt_svg` 矢量页绘制**（或用基础形状组合实现简易结构）。
- **高频图表配置**：横向条形图设 `yAxis.type: "category"` 且 `encode: { x: "数值列", y: "类别列" }`；环形图中心大字可通过 `dataLabels.points` 单独开启某切片标签并用 `offset` 移至圆心、同时设置 `size: { w, h }` 防折行；雷达图后序系列覆盖前序系列，纯描边系列（`areaColor: false`）应排在填充系列之后。
- **表格约束**：`rows` 为二维数组，`columnWidths` 与 `rowHeights` 均为总和为 `1` 的比例数组；四边描边按 `[上, 右, 下, 左]` 顺序配置（`null` 表示无框线）；表格不支持旋转。

## 六、专项工作流

### 1. SVG 页面轨（复杂整页与扩展图表）

当单页包含复杂渐变、自由矢量插画或瀑布/桑基/热力等扩展图表时，走 SVG 页面轨：

1. 调用 `ppt_edit` 新增 `pageType: "svg"` 且 `svgSource: { ref: "media/svg/<名称>.svg" }` 的页面（`elements` 必须保持为空数组 `[]`，且不得写页内 `animations`）。SVG 的 `viewBox` 应与 `deck.size` 保持同比例（如 `0 0 960 540`），内文所用字体需与工程声明及 `assets/fonts/` 或系统已装字体保持一致，避免编译与嵌字时出现字形回落或比例留边。
2. 调用 `ppt_svg`（`action: "put"`，传当前 `baseRevision`、`name`、`svg` 完整源码及可选 `page` 路径）写入并挂载，获取新 `revision`；后续直接局部修改 SVG 源码也可调用 `ppt_edit` 的 `update_svg_source` op。
3. 调用 `ppt_svg`（`action: "compile"`，传 `ref`）立即执行编译早检；导出时整页会编译为原生 DrawingML 形状组（不支持逐元素回导成 PPTD 编辑项，修改须改 SVG 源码后重编）。

> **提示**：首次使用 SVG 页面若报错 `SvgCompilerMissing`，按错误提示在插件包根目录运行 `node <插件包根目录>/scripts/prepare-vendor-env.mjs` 初始化 Python 转换环境（需 Python 3.10+；默认使用清华镜像源，Windows PowerShell 可用 `$env:PIP_INDEX="..."`、macOS/Linux 可用 `PIP_INDEX="..."` 覆盖源地址，可用 `PYTHON` 指定解释器）。

### 2. 既有 `.pptx` 改造（轻改 vs 逆向重排）

- **局部轻改（`ppt_patch`）**：仅需改文字（`set_text`）、替换图片（`replace_image`）或调整页序（`move_page`，`toIndex` 从 `0` 起算）时使用。工具以原文件为底稿另存为 `<源名>-patched.pptx`（绝不原地覆盖源文件），SmartArt、嵌入工作簿等未建模部件原样保留；检查返回的 `lostParts` 数组，非空（`lostParts.length > 0`）时须向用户说明。
- **全量逆向重排（`ppt_import`）**：需要大改版式、更换视觉风格或重绘图表时使用。导入后第一时间读取工程根目录生成的 `import.report.yml`：
  - `dropped`：未建模而整件丢弃的源部件（如无绘图缓存的 SmartArt、OLE 对象、音视频、三维图形与三维/曲面图表），原位已插入 `placeholder` 占位元素；
  - `degraded`：元素已保留但部分特性降级的项目（如带绘图缓存的 SmartArt 展开为普通形状组合后失去自动重排能力、文字自动缩放转为字面量等）。
  - 务必向用户如实交代 `dropped` 与 `degraded` 范围。导出时未修改的页面会直接沿用源存档（`source/original.pptx`）保持原样，修改过的页面按 PPTD 重建并把 `placeholder` 对应的原件从源存档拷回；若需替换占位内容，直接删除该 `placeholder` 并绘制新元素，不要编辑占位框本身。

### 3. 字体嵌入、动画与备注

- **字体解析与嵌入**：引擎按 `工程 assets/fonts/ → 操作系统已装字体索引` 两步解析。导出时 `deck.pptd` 的 `export.fontEmbed` 支持三档：`subset`（默认，仅嵌入实际用到字符的子集，体积小）、`full`（嵌入完整字体文件，便于接收方增删文字，体积较大）、`off`（不嵌入）。字体须为允许嵌入的 `fsType` 许可，自定义字体推荐放入工程 `assets/fonts/`；跨平台字体配对与实装名映射见 `reference/fonts.md` 与 `reference/local-fonts.md`。
- **动画与转场**：默认不添加动画，仅在用户要求或现场演示需要分步揭示时添加。页面转场由 `export.transition` 控制（默认 `morph` 平滑 2000ms，相邻两页保留相同 `elementId` 的元素会自动产生位移缩放过渡；另可选 `fade`、`auto`、`none`），时长通过 `export.transitionMs` 调整。完整动画与转场词表见 `reference/animation-tokens.md`；演讲备注写在各页 `notes` 字段。

## 七、附录：离线排障脚本

技能目录 `scripts/` 下随包附带三份离线诊断工具（Windows 使用 `python`，macOS 与 Linux 使用 `python3`）：`check_fonts.py` 用于离线核对工程所用字体与本机实装映射；`pptd_to_pptx.py` 与 `pptd_to_png.py` 仅在无插件宿主环境下用于基础元素预览（依赖 `PyYAML`、`Pillow`、`python-pptx`），**不渲染原生图表也不执行字体嵌入**，常规交付与导出必须始终通过 `ppt_render` 与 `ppt_export` 完成。
