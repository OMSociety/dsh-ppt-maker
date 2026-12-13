# AGENTS.md — dsh-ppt-maker Agent 宪法

适用范围：本仓库全部目录。这是接手开发的第一入口；对外说明见 [README.md](README.md)。
最后更新：2026-12-13

## 项目概览

DSH（DeepSeek Harness）插件 + 随包技能，做 PPT 的生成、编辑、逆向与本地导出。
宿主半侧注册 12 个 `ppt_*` 工具与 webServer 路由；浏览器半侧是右侧栏「PPT 工作台」标签页；`skills/ppt-maker/` 是技能本体。

| 项 | 事实 |
|---|---|
| 语言 / 运行时 | TypeScript、ESM；Node 版本按 [package.json](package.json) 的 `engines.node` 选择 |
| 构建 | 宿主半侧 tsup：`src/` → `lib/index.js`；客户端半侧 esbuild：`client/` → `lib/client.js` |
| 测试 | Vitest，`tests/**/*.test.ts`，全局超时 20s（[vitest.config.ts](vitest.config.ts)） |
| 包管理 | npm，锁文件 `package-lock.json`；根目录的 `pnpm-lock.yaml` / `pnpm-workspace.yaml` 未入库，勿提交 |
| 引擎 | `@office-kit/pptx`、`@deepseek-ai/libreoffice-kit` 的固定版本以 [package.json](package.json) 的 `dependencies` 为准 |
| 宿主契约 | 实现和测试以 DSH `0.3.0-rc.1` 为准。`engines.dsh` 保持 `"*"`，不设安装版本闸，不代表兼容任意宿主。`@deepseek-ai/dsh-tools` 为必需 peer，`@deepseek-ai/dsh-native-command` 为可选 peer，区间均为 `*`；React 和 React DOM 仅作开发依赖，由宿主提供客户端运行时 |

文档索引（按读序）：

- [docs/pptd-spec.md](docs/pptd-spec.md) — PPTD 格式契约（改格式前必读）
- [skills/ppt-maker/SKILL.md](skills/ppt-maker/SKILL.md) — 技能正文，模型侧用法

## 常用命令

| 目的 | 命令 |
|---|---|
| 安装依赖 | `npm install` |
| 构建两类产物 | `npm run build` |
| 生成 README 工作台预览 | `npm run build:preview`（正式 client 组件 + `docs/preview/fixture.json`；改 client 后需同步重出预览图） |
| TypeScript 全部测试 | `npx vitest run`（先设 12GB 堆并串行跑，见下） |
| Python 技能脚本测试 | `python -m unittest discover -s skills/ppt-maker/tests -v`（依赖准备见「验收标准」） |
| 单文件测试 | `npx vitest run tests/host.test.ts` |
| 类型检查（两个 tsconfig） | `npm run typecheck` |
| 挂载面静态核对 | `npm run check:mounts` |
| 构建产物漂移核对 | `npm run check:build`（须在 build 之后） |
| 发布物清单与许可核对 | `npm run check:pack`（内联依赖版本、许可／源码哈希及 npm 包成员） |

测试要大堆并串行跑：堆不足时会在跑到一半报 `FATAL ERROR: invalid table size`；并行跑则可能用例全过后仍以 exit 1 收尾，报 `[vitest-worker]: Timeout calling "onTaskUpdate"`。旗标要直接交给 vitest——`npm test -- <旗标>` 会被 npm 12 当成自己的配置，报 `Unknown cli flag: --file-parallelism`：

```bash
NODE_OPTIONS=--max-old-space-size=12288 npx vitest run --no-file-parallelism
npx vitest run tests/host.test.ts
```

Windows PowerShell 里先设环境变量，再跑第二句：`$env:NODE_OPTIONS='--max-old-space-size=12288'`。

`tests/corpus/*.pptx` 随仓库分发（`.gitignore` 的 `*.pptx` 为它开了 `!tests/corpus/*.pptx` 例外），干净克隆即可跑全量。`tests/corpus/sensitive-words.txt` 含来源专名，仍只在本机存在；缺它时红线用例标为 skipped。

字体用例取系统已装中文字体（微软雅黑/等线/黑体/楷体），候选不在位时 skip+原因；PPT_TEST_FONT 仅 embed/e2e 生效。

## 架构边界

三个面各有独立产物与加载方式，不要互相 import：

```text
宿主半侧    src/**            → lib/index.js    （tsup 单文件 ESM，随包提交）
客户端半侧  client/**         → lib/client.js   （esbuild，__ModuleLoader__ 形态，随包提交）
宿主路由    plugin/host/*.mjs （纯 JS，被 src/index.ts 动态 import；不 import lib/）
```

- `src/index.ts` 的 `apply()` 做三件事：注册技能、挂载按 Agent 控制可见性的 12 个工具、起 webServer 前缀路由。
- 工具链：`src/tools/*.ts`（raw JSON-Schema 注册）→ `src/core/project/store.ts`（PPTD 工程读写）→ `src/core/engine/officekit.ts`（引擎实现）→ 产物。
- 宿主注入 `tools`、`agents`、`sessions`、`skills`、`webServer`。`ctx.tools.include()` 挂载 `AgentToolRegistry`；只对成功调用技能的 `exec.agent`（`tools/result` 的 `isError === false`）或收到正式 `skill-invocation` 消息的会话所属 Agent 展开。启动及 `agent/created` 时以该 Agent 的 `session.requestHeader()?.tools` 为准；只有 `run_code` 的 PTC 会话需重新加载技能。测试可见性要传 Agent 对象，无参 `getAll()` 仅用于查看完整注册目录。
- 工作台链：客户端注入 `slots`，通过 `ctx.inject` 等待 `sidebarRightTabs` 与 `sidebarRight`。面板绑定槽位的 `sessionId`；每 3s 按 `sidebarRight.mounted.getSnapshot()` 轮询前台会话，无挂载时暂停，切换后丢弃先前请求的响应。`/ppt-maker/api/*` → `plugin/host/routes.mjs` → 经 `deps.core` 注入的 `src/core` 函数（路由侧不 import `lib/`）。
- 引擎接口：`src/core/engine/types.ts` 声明 `DeckEngine`；`officekit.ts` 负责构建与保存调度，`officekit/` 内按 style、text、elements、table、chart、slide 分工。内部模块不得反向导入入口；新增引擎能力先扩接口，再实现适配。
- 自动成品预览：工作台保存后防抖 600ms，经 `POST /render` 请求当前页；`src/core/auto-preview.ts` 复用裸 PPTX → PDF → PNG 管线。`preview-queue.ts` 随路由生命周期串行调度，同工程只保留最新待办；发布前核对 revision 与内容指纹，取消请求不得发布成品图。客户端请求代数用于拦截同修订内修改及切页产生的迟到响应。
- 客户端 bundle 只允许 require 平台种子表里的 9 个模块（react 系 + cordis + dsh-client-*），种子表逐字写在 [tests/client-bundle.guard.test.ts](tests/client-bundle.guard.test.ts)。

### 设计取舍（改动前先看它们在守什么）

- **`store.ts` 是工程的唯一写者**：页面、deck、plan、brief、manifest 的变更都经它；`baseRevision` 乐观锁挡并发覆盖，合并窗口内的连续保存合成一个历史版本；所有写入集中在 store，快照与 manifest 因此保持一致。
- **撤销/重做是游标模型**：`history/` 只追加快照，manifest 存当前游标；撤销只移游标，新编辑截断被放弃的分支，`r0000` 是永久锚点。
- **服务端持有权威状态**：工作台画面来自服务端快照；轮询失败时保留最后一次有效画面并提示。
- **主线全 TypeScript，SVG 页轨例外**：SVG 页由 vendored 的 ppt-master Python 转换器经子进程编译，产物仍进同一套 PPTX 工程与发布管线。
- **质检两层**：规则层（溢出/出界/重叠/对比度/结构/字体）阻断导出；AI 视觉层按需只给建议。对比度按每个 run 实测。
- **字体嵌入是 OOXML 后处理**：fsType 许可、子集化、EOT 封装、关系与 content type 都在导出后段完成；预览与质检渲染未嵌字体的裸字节。
- **导出只有一条发布管线**：`ppt_export` 与面板导出共用它，QA 指纹不一致返回 409 `StaleQaReport`，覆盖不全返回 `QaCoverageIncomplete`。
- **预览图来自正式组件**：`npm run build:preview` 把真实 client 组件与 CSS 连同真实工程 fixture 打成自包含页面，只把网络传输换成本地数据，README 的工作台图由它截取。

## 关键目录

| 我要… | 改这里 |
|---|---|
| 加 / 改一个 ppt_* 工具 | 新建 `src/tools/<名字>.ts`，并加进 `src/index.ts` 的 `registerToolSuite()` 列表——两处都改，漏一处工具不出现；整组经一个回调注册，`src/lazy-tools.ts` 不用动 |
| 改 PPTD → pptx 写出 | `src/core/engine/officekit.ts`（接口在 `src/core/engine/types.ts`） |
| 改 pptx → PPTD 逆向 | `src/core/reverse/`：`read.ts` 读、`map.ts` 映射、`writeProject.ts` 落盘、`apply.ts` 占位回插 |
| 改工程读写 / 快照 / 乐观锁 | `src/core/project/store.ts`（唯一写者）、`src/core/project/history.ts`（append-only 快照 + 游标） |
| 改工作台界面 | `client/`：状态在 `client/store.ts`，组件在 `client/components/`，渲染在 `client/render/` |
| 改宿主 HTTP 路由 | `plugin/host/routes.mjs`；它要的 core 函数在 `src/index.ts` 的 `core: {...}` 里加 |
| 改质检 | 规则层 `src/core/review/index.ts`，AI 层 `src/core/review/ai.ts`，字体许可 `src/core/review/fontLicense.ts` |
| 改字体嵌入 | `src/core/fonts/`（eot / fsType / resolver / subset / usage / embed / selfcheck）+ `embed-pipeline.ts` |
| 改 PPTD 格式 | 先改 `docs/pptd-spec.md`，再改 `src/core/pptd/schema.ts`、`parse.ts` 与两侧映射 |
| 加测试 | `tests/<主题>.test.ts`；真实 pptx 语料放 `tests/corpus/`，文件名一律中性（`real-*` / `tpl-*`），不得带来源机构、会议或主题专名 |

## 修改契约

- 改 `src/` 或 `client/` 任何源码：必须 `npm run build`，并把 `lib/index.js`、`lib/client.js` 一起提交。原因：`dsh plugin add` 只安装不构建，产物不跟上用户就拿到旧代码。
- 改工具的参数或返回：必须给 `output` 补 raw JSON-Schema，且 schema 只能是对象根、`required` 含 `ok`、关键词落在宿主支持的子集内。注册表在整组挂载前校验每个 `output.schema`，任一工具校验失败则整组拒绝挂载。判据在 [tests/host-contract.test.ts](tests/host-contract.test.ts)。
- RC.1 把工具正常返回视为成功，`output` 只描述 `ok: true` 的结果。执行失败用 `throw toolError(err)`；宿主不渲染失败结果，错误消息必须包含错误码、可用的状态码和诊断。`ppt_check` 完成但发现阻断项仍成功返回 `pass: false`；`ppt_export` 被阻断则抛错。用 [冲突回归](tests/tools-e2e.test.ts) 和 [质检回归](tests/qa-ledger.test.ts) 验证。
- 加 / 删工具：工具名集合与注册数被 [tests/tools-e2e.test.ts](tests/tools-e2e.test.ts) 和 [tests/host-contract.test.ts](tests/host-contract.test.ts) 硬断言，两处一起改。
- 改 PPTD 字段或方言：先改 `docs/pptd-spec.md`（契约文档），再改实现；改完跑 `npx vitest run tests/corpus-roundtrip.test.ts tests/reverse-import.test.ts`。
- 升引擎或 libreoffice-kit 版本：先跑 `npx vitest run tests/corpus-roundtrip.test.ts` 与 `npx vitest run tests/fonts-e2e.test.ts`。`@office-kit/pptx` 是 0.x 单维护者，破坏性变更只由语料对拍兜住。
- 改挂载声明：`cordis.patch.yml` 里的 name 必须等于 `package.json` 的 name，`dsh` 段要同时有 `bundle.patch` 与 `client.platform`；改完跑 `npm run check:mounts`。
- 改依赖：用 npm 装，锁文件 `package-lock.json` 随改动一起提交；不要引入 `pnpm-lock.yaml`。

## 禁止操作

- 禁止把 `llm` / `attachments` 加进 `src/index.ts` 的 `inject`。原因：Cordis 对「声明注入但服务缺席」会让 `apply()` 无限期挂起且全程静默，实测症状是技能在目录里看得见、12 个工具与 webServer 路由全部消失。二者只能经 `ctx.get()` 调用时懒取，缺席时由 `src/core/review/ai.ts` 自行降级。
- `/ppt-maker/api/*` 注册时必须声明 `auth: 'required'`。宿主认证后，handler 第三参 Peer 的 `principal.kind` 必须是 `owner`，否则返回 403，不得解析会话、读取请求体或进入业务读写；通过后仍须执行 `sameOrigin` 校验。
- 禁止在 `src/` 里回落 `process.cwd()`。原因：会话 cwd 只能取 `exec.agent.session.id` → `ctx.sessions.get(id).header.cwd`，回落会把工程写进宿主进程目录；取不到就报错。
- 禁止手改 `lib/index.js`、`lib/client.js`。原因：二者是 tsup / esbuild 产物，且 EOL 由 `.gitattributes` 钉死为 `lf`，重新落盘别转成 CRLF；要改先改 `src/` 或 `client/` 再 `npm run build`。
- 禁止在 `client/` 里 import `@deepseek-ai/*` 宿主包。原因：浏览器模块表只有 9 项平台种子，多一个依赖整块面板不加载（守卫测试会红）。
- 禁止把未脱敏的原始语料提交进仓库（含真实人名、机构、校徽）；原始素材留在仓库之外。`tests/corpus/` 只收脱敏变体，改写与复查用 `scripts/desensitize-corpus.mjs`，红线抽查在 `tests/corpus-roundtrip.test.ts`。
- 禁止未获用户确认就 push 远端。原因：推送时机由用户定（多 PR 一起推），本地提交不受限。

## 验收标准

`.github/workflows/ci.yml` 在 windows-latest 与 ubuntu-latest 上跑下面六步，并在 ubuntu-latest 上跑 Python 技能脚本测试；本地验收须通过六步主链路与下述 Python 测试：

```bash
npm run typecheck
npm run build
npm run check:mounts
npm run check:build
npm run check:pack
NODE_OPTIONS=--max-old-space-size=12288 npx vitest run --no-file-parallelism
```

全量测试约 2 分钟。CI 在 windows-latest 与 ubuntu-latest 上跑全量：ubuntu 使用 runner 自带的 DejaVu TTF 验证字体嵌入；系统中文族名及 TTC 真件由具备候选字体的 Windows／本机环境验证，两端都先执行 `node scripts/prepare-vendor-env.mjs` 备好 SVG 转换器环境；依赖真实字体或 Python 环境的用例在缺件时按 `tests/__fixtures__/venv.ts` 与字体候选表跳过并打印缺项。`npm run check:build` 按内容比对 `lib/index.js`、`lib/client.js` 与 HEAD 的哈希（构建是确定性的）。`npm ci` 要能用默认配置直接跑通——锁文件里出现非 `registry.npmjs.org` 的解析地址时，安装会失败。

Python 技能脚本测试使用运行测试的同一解释器安装依赖：PyYAML 读取 PPTD，Pillow 验证图片，python-pptx 与 lxml 写出和检查 PPTX，CairoSVG 渲染自定义裁切遮罩。CI 使用 Python 3.12，ubuntu 使用 runner 自带的 Cairo 原生运行库，并通过 `import cairosvg` 核验；本地也须保证 CairoSVG 可导入。验收时执行：

```bash
python -m pip install -i https://pypi.tuna.tsinghua.edu.cn/simple PyYAML Pillow python-pptx lxml CairoSVG
python -c "import cairosvg"
python -m unittest discover -s skills/ppt-maker/tests -v
```

Python 测试须全部通过且无跳过；缺少 SVG→PNG 渲染器会使自定义裁切像素用例跳过，因此先检查 CairoSVG 导入。修改 `skills/ppt-maker/scripts/` 或 `skills/ppt-maker/tests/` 后必须运行上述测试。

视觉改动要两条渲染链分别看：工作台 DOM 显示，与导出的 PPTX → PDF → PDFium 渲染图；两者一致才算通过。

面板与工作台的改动另有一步机器测不了的验收：在宿主里跑一遍——侧栏出现「PPT 工作台」页签、新会话 invoke `ppt-maker` 技能后 12 个工具进场、`ppt_import` 导入一份 `tests/corpus/` 的 pptx 后可翻页/点选/改字、导出的产物能在 PowerPoint 打开。

## 提交与协作

- 分支：`main` 是发布线，工作分支用 `feat/<主题>` 或 `fix/<主题>`（近例：`feat/history-qa-transitions`、`fix/right-rail-collapse-invisible`）。
- Commit：Conventional Commits + 中文描述，scope 用改动所在的面：`engine` / `tools` / `host` / `workbench` / `fonts` / `reverse` / `docs` / `chore`，如 `feat(engine): …`、`fix(workbench): …`、`docs(readme): …`。
- PR：以 `.github/workflows/ci.yml` 的结果为准，合并前本地再跑一遍「验收标准」的主链路与 Python 技能脚本测试。

## 已知风险区

| 路径 | 风险 | 改动前后置动作 |
|---|---|---|
| `tests/corpus/*.pptx` | 20 份语料随仓库分发，文件名与用例名一律中性；能倒推到具体会议的字面量（地点、日期、届次）均使用占位 | 新增或替换语料：先补 `scripts/desensitize-corpus.mjs` 的 `RULES` 再跑，跑完用 `--check` 复查为 0 命中，最后跑 `npx vitest run tests/corpus-roundtrip.test.ts` |
| `tests/host-contract.test.ts` | 硬断言工具名集合、注册数与 `output.schema` 的关键词子集 | 加删工具或改 schema 后必跑 |
| `src/index.ts` | `core: {...}` 接线漏传函数 → 运行时 `is not a function` | 改后 `npm run build`；`tests/host-bundle.test.ts` 是哨兵 |
| `src/tools/*.ts` | 缺 `output` schema → 宿主拒绝注册工具组 | 每个工具都要 output schema；跑 `tests/tools-e2e.test.ts` |
| `src/lazy-tools.ts` | 工具懒展开只在技能被成功 invoke 后发生，改触发条件会让工具静默不出场 | 跑 `tests/lazy-tools.test.ts`，并在新会话里验证「invoke 技能后工具进场」 |
| `src/core/fonts/` | TTC 表目录 offset 是文件绝对偏移（勿加 faceOffset）；fontkit 的 fsType 是位域对象（勿 `Number()` 直接比） | 跑 `tests/fonts-embed.test.ts` 与 `tests/fonts-e2e.test.ts` |
| `src/core/reverse/map.ts` | 逆向保真覆盖富文本、graphicFrame 分类与背景继承，自动化只有合成 fixture | 跑 `tests/reverse-import.test.ts`；真实语料没有逆向回归落点，改动后人工 `ppt_import` 一份 `tests/corpus/` 文件复核 |
| `src/core/fonts/embed.ts` | 重打包字节的确定性靠固定 ZIP 条目时间戳（`ZIP_EPOCH`）；已嵌槽位跳过保证幂等 | 改重打包或嵌入登记逻辑后跑 `tests/fonts-embed.test.ts`（含「同输入字节确定」「已嵌产物原样返回」两条断言） |
| `src/core/export-pipeline.ts` | 预览/质检必须渲染**未嵌字体**的裸字节：LibreOffice 会误用嵌入的子集 EOT，出现字形张冠李戴（「0」渲染成「A」） | 别把渲染源换成嵌字体后的字节；字体嵌入的真实效果只能靠 PowerPoint/WPS 人工核对 |
| `src/core/export-pipeline.ts` 的 `renderPptxImages` | libreoffice-kit 直接光栅化 Office 文件受 Windows 125% 缩放影响，成图被放大 1.25 倍而右/下裁切 | 渲染固定走 PPTX → PDF → PDFium PNG |
| `src/core/svg/compiler.ts` 的 `SVG_COMPILER_VERSION` | 编译缓存键与 QA 指纹都含它；`skills/ppt-maker/vendor/ppt-master/` 变更而版本号不变时，缓存与 QA 结论仍沿用旧值 | 改转换器代码必须同时升这个版本号 |
| `src/core/engine/officekit.ts` 的 SVG 页导入 | SVG 编译产物用 CSS px（9525 EMU），主 deck 用 pt（12700 EMU），未适配的 SVG 页只占画布 75% | 导入前先 `setSlideSize(..., { content: 'fit' })` 适配主画布；4:3 与 16:9 都有 `tests/svg-page.test.ts` 守着 |
| `src/core/engine/chart-patch.ts` | 引擎库不支持图案填充与逐点标签框的 XML 字段，靠保存后的 zip 内 chart XML 后处理补上；`c15:layout` 的扩展 URI 与 `c:extLst` 包裹写错时，渲染无任何变化也不报错（LibreOffice 实测） | 改后跑 `tests/chart-pattern-labels.test.ts`，并渲染含图案/环形图的语料页人工比对 |

## 出错怎么办

| 症状（可检索片段） | 处理 |
|---|---|
| `FATAL ERROR: invalid table size` / `Allocation failed - JavaScript heap out of memory` | 设 12GB 堆再跑：`$env:NODE_OPTIONS='--max-old-space-size=12288'` |
| `[vitest-worker]: Timeout calling "onTaskUpdate"`（用例其实全过，却以 exit 1 收尾） | 高负载下 worker RPC 超时，非用例失败：加 `--no-file-parallelism` 或加大堆重跑 |
| `Test timed out in 20000ms` | 重文件（fonts-embed / tools-e2e / qa-ledger / fonts-resolver）单独跑 `npx vitest run tests/<文件>`；全局超时在 `vitest.config.ts` |
| `[check-build] lib/ 有未提交漂移` | `npm run build`，把两个产物一起提交 |
| `[check-mounts] … 不一致` | 对齐 `cordis.patch.yml` 的 name 与 `package.json` 的 name、`dsh` 段，再 build |
| `listProjectHistory is not a function` | `src/index.ts` 的 core 接线改了没重跑 `npm run build` |
| 面板整块不加载 / `missed the module table` | 客户端 bundle 引了平台种子之外的包；跑 `tests/client-bundle.guard.test.ts` |
| 会话工具表里没有 `ppt_*` | 懒展开未触发，先在对话里 invoke `ppt-maker` 技能 |
| 产物里有「此处原为 SmartArt 图示」一类占位 | 预期行为（dropped + 占位回插），语义见 `docs/pptd-spec.md` |

## 维护

本文件与代码同 PR 更新。改动以下内容时必须同步本文件：`package.json` 的 scripts 与引擎选择、`src/index.ts` 的工具注册表与 inject 列表、`cordis.patch.yml` 的挂载声明、语料与脱敏红线。工具增减还要同步 [README.md](README.md) 与 [skills/ppt-maker/SKILL.md](skills/ppt-maker/SKILL.md) 里的工具清单；工具名录以 `src/index.ts` 的注册表与那两条测试断言为准。PPTD 格式契约全量自包含于 [docs/pptd-spec.md](docs/pptd-spec.md)，本仓格式以它为准。
本文件写的是约定与边界，发现与代码不符时先判断哪边过时：约定过时改本文件，代码违规改代码。

## 待办（有触发条件）

- **字体依赖临时内联**：跟踪 [DSH Discussion #15098](https://github.com/deepseek-ai/deepseek-harness/discussions/15098)。上游发布修复后，在拟支持的宿主版本上验证标准 CLI／市场安装、版本更新、连续重载，以及字体解析、子集化和渲染。全部通过后，移除临时内联与资源定位改写，恢复普通依赖加载，并同步构建规则、测试和第三方声明。仍支持的宿主版本若可复现该故障，则保留此措施。
