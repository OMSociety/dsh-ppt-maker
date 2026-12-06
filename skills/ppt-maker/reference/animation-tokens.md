# 动画与转场词表速查

本文件列出 PPTD 支持的全部 95 个动画 preset 与 42 + 12 个页面转场 token。字段语义、选项适用矩阵与完整校验规则见插件包根目录的 `docs/pptd-spec.md`（相对本技能目录为 `../../docs/pptd-spec.md`）§7、§8 及附录 A/B。

## 一、元素动画 preset（95 个）

动画分为入场（35 个）、强调（24 个）与退出（36 个）三类。入场动画使元素进入画面（除 `appear` 外均以 `In` 结尾），退出动画使元素移出画面（除 `disappear` 外均以 `Out` 结尾），强调动画仅作用于已在画面上的元素、不改变显隐状态。

### 1. 入场动画（35 个）

| 序号 | token | 序号 | token | 序号 | token |
|---|---|---|---|---|---|
| 1 | `appear` | 13 | `wipeIn` | 25 | `boomerangIn` |
| 2 | `blindsIn` | 14 | `expandIn` | 26 | `bounceIn` |
| 3 | `checkerboardIn` | 15 | `fadeIn` | 27 | `creditsIn` |
| 4 | `dissolveIn` | 16 | `swivelIn` | 28 | `curveUpIn` |
| 5 | `flyIn` | 17 | `zoomIn` | 29 | `dropIn` |
| 6 | `peekIn` | 18 | `centerRevolveIn` | 30 | `flipIn` |
| 7 | `randomBarsIn` | 19 | `floatIn` | 31 | `floatingIn` |
| 8 | `shapeIn` | 20 | `growTurnIn` | 32 | `pinwheelIn` |
| 9 | `splitIn` | 21 | `riseUpIn` | 33 | `spiralIn` |
| 10 | `stripsIn` | 22 | `spinnerIn` | 34 | `basicSwivelIn` |
| 11 | `wedgeIn` | 23 | `basicZoomIn` | 35 | `whipIn` |
| 12 | `wheelIn` | 24 | `stretchIn` | | |

### 2. 强调动画（24 个）

| 序号 | token | 序号 | token | 序号 | token |
|---|---|---|---|---|---|
| 1 | `fillColor` | 9 | `complementaryColor2` | 17 | `colorPulse` |
| 2 | `fontColor` | 10 | `contrastingColor` | 18 | `growWithColor` |
| 3 | `growShrink` | 11 | `darken` | 19 | `shimmer` |
| 4 | `lineColor` | 12 | `desaturate` | 20 | `teeter` |
| 5 | `spin` | 13 | `lighten` | 21 | `blink` |
| 6 | `transparency` | 14 | `objectColor` | 22 | `boldReveal` |
| 7 | `boldFlash` | 15 | `pulse` | 23 | `wave` |
| 8 | `brushColor` | 16 | `underline` | 24 | `complementaryColor` |

### 3. 退出动画（36 个）

| 序号 | token | 序号 | token | 序号 | token |
|---|---|---|---|---|---|
| 1 | `blindsOut` | 13 | `wipeOut` | 25 | `boomerangOut` |
| 2 | `checkerboardOut` | 14 | `contractOut` | 26 | `bounceOut` |
| 3 | `disappear` | 15 | `fadeOut` | 27 | `creditsOut` |
| 4 | `dissolveOut` | 16 | `swivelOut` | 28 | `curveDownOut` |
| 5 | `flyOut` | 17 | `zoomOut` | 29 | `dropOut` |
| 6 | `peekOut` | 18 | `centerRevolveOut` | 30 | `flipOut` |
| 7 | `randomBarsOut` | 19 | `collapseOut` | 31 | `floatingOut` |
| 8 | `shapeOut` | 20 | `floatOut` | 32 | `pinwheelOut` |
| 9 | `splitOut` | 21 | `shrinkTurnOut` | 33 | `spiralOut` |
| 10 | `stripsOut` | 22 | `sinkDownOut` | 34 | `basicSwivelOut` |
| 11 | `wedgeOut` | 23 | `spinnerOut` | 35 | `whipOut` |
| 12 | `wheelOut` | 24 | `basicZoomOut` | 36 | `stretchyOut` |

### 4. 易混淆拼写对照

| token 组 | 说明 |
|---|---|
| `zoomIn` / `zoomOut` | 缩放同时淡入/淡出 |
| `basicZoomIn` / `basicZoomOut` | 纯缩放（不带淡入淡出） |
| `floatIn` / `floatOut` | 浮入 / 浮出 |
| `floatingIn` / `floatingOut` | 漂浮入场 / 漂浮退出 |
| `stretchIn` / `stretchyOut` | 入场与退出的词干拼写不同，须按表原样填写 |
| `swivelIn` / `swivelOut` 与 `basicSwivelIn` / `basicSwivelOut` | 两套独立的旋转入场/退出效果，按表原样填写 |

## 二、页面转场词表（42 + 12 个）

### 1. 转场 `effect` 词表（42 个）

| 序号 | token | 序号 | token | 序号 | token |
|---|---|---|---|---|---|
| 1 | `blinds` | 15 | `randomBar` | 29 | `wheelReverse` |
| 2 | `checker` | 16 | `split` | 30 | `window` |
| 3 | `circle` | 17 | `strips` | 31 | `prstTrans` |
| 4 | `dissolve` | 18 | `wedge` | 32 | `morph` |
| 5 | `comb` | 19 | `wheel` | 33 | `conveyor` |
| 6 | `cover` | 20 | `wipe` | 34 | `doors` |
| 7 | `cut` | 21 | `zoom` | 35 | `ferris` |
| 8 | `diamond` | 22 | `flash` | 36 | `gallery` |
| 9 | `fade` | 23 | `flip` | 37 | `glitter` |
| 10 | `newsflash` | 24 | `flythrough` | 38 | `honeycomb` |
| 11 | `plus` | 25 | `pan` | 39 | `prism` |
| 12 | `pull` | 26 | `reveal` | 40 | `ripple` |
| 13 | `push` | 27 | `shred` | 41 | `vortex` |
| 14 | `random` | 28 | `switch` | 42 | `warp` |

> **提示**：`"none"` 是导出配置的哨兵值，不在转场词表内；全局关闭转场应显式设置 `export.transition: none`（仅省略页面 `transition` 字段时，生成方言仍会按 `export.transition` 默认 `morph` 生效，逆向方言则保持单页无转场）。

### 2. `prstTrans` 专用 `preset` 词表（12 个）

当转场 `effect: "prstTrans"` 时，必须同时指定 `preset`，且取值限定于下表：

| 序号 | token | 序号 | token | 序号 | token |
|---|---|---|---|---|---|
| 1 | `fallOver` | 5 | `prestige` | 9 | `pageCurlDouble` |
| 2 | `drape` | 6 | `fracture` | 10 | `pageCurlSingle` |
| 3 | `curtains` | 7 | `crush` | 11 | `airplane` |
| 4 | `wind` | 8 | `peelOff` | 12 | `origami` |

### 3. 转场速度档位（`speed`）

`fast` = `0.5s`（默认）、`med` = `0.75s`、`slow` = `1.0s`。

## 三、编写要点

- **默认不添加动画**：日常文稿省略 `Page.animations`；仅在用户明确要求或用于现场逐步讲解时配置，每页控制为 1–3 个点击组，优先选用 `fadeIn`、`flyIn`、`zoomIn`、`wipeIn`。
- **触发与时长**：`effect` 为必填项（逆向方言可写 `null` 并配 `originalEffect`）；`trigger` 默认 `onClick`，可选 `withPrevious` 或 `afterPrevious`。`appear`、`disappear`、`transparency` 与 `boldReveal` 四个效果**禁止填写 `durationMs`**（否则触发 `AnimationDurationNotAllowedError`）。
- **选项适用范围**：`direction`、`orientation`、`inOut`、`shape`、`spokes`、`spinDirection`、`spinDegrees`、`scaleDirection`、`scalePercent`、`transparencyPercent`、`color` 等参数仅对特定 preset 生效，误写到不适用效果会阻断校验。
- **克制使用强调**：强调动画仅用于点出关键变化，不对整页元素批量叠加多个强调效果。
