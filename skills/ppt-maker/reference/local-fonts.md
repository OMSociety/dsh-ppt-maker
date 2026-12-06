# 运行时实装字体映射与本机检测

设计选型与跨平台回落策略见 `reference/fonts.md`；本文件记录设计规范名到常见运行时实际安装名的映射关系，以及本机缺失字体的离线检测方法。

> **提示**：当某款字体未随工程放入 `assets/fonts/` 且规范名与操作系统注册的家族名不一致时，可参照下表替换为实际安装名，或运行 `scripts/check_fonts.py` 核对本机实际已装字体。

## 一、规范名与实际安装名映射

以下映射与 `scripts/check_fonts.py` 内置映射表保持一致：

### 1. 中文字体

| 规范名（设计用） | 常见实际安装名 | 备注 |
|---|---|---|
| `MiSans` | `MiSans` | 默认中文首选，建议安装完整多字重包 |
| `Noto Sans SC` | `Noto Sans SC` | 同源别名：`思源黑体 CN` |
| `Source Han Serif` / `思源宋体` | `思源宋体 CN` | 同源别名：`Noto Serif SC` |
| `阿里妈妈刀隶体` | `阿里妈妈刀隶体` | 免费商用 |
| `阿里妈妈东方大楷` | `阿里妈妈东方大楷` | 免费商用 |
| `阿里妈妈数黑体` | `阿里妈妈数黑体` | 常见为 Bold 字重 |
| `站酷文艺体` | `站酷文艺体` | 同类备选：`站酷高端黑`、`站酷快乐体2016修订版` |
| `得意黑` / `Smiley Sans` | `得意黑 斜体` | 仅含斜体字形，不支持正体 |
| `飞波正点体` | `飞波正点体` | 免费商用 |
| `霞鹜新致宋` | `霞鹜新致宋＋` | 注意家族名末尾带全角「＋」 |

### 2. 中英混排字体

| 规范名（设计用） | 常见实际安装名 | 备注 |
|---|---|---|
| `精品点阵体` | `精品点阵体9×9 1.93 R` | 亦常见 `1.93 B` 及方格、光晕等变体 |
| `LXGW Bright` | `霞鹜文楷` | 霞鹜文楷家族 |
| `ZCOOL KuaiLe` | `ZCOOL KuaiLe` | 免费商用 |

### 3. 西文字体

| 规范名（设计用） | 常见实际安装名 | 备注 |
|---|---|---|
| `Liter` | `Liter` | 屏幕无衬线首选 |
| `HedvigLettersSans` | `Hedvig Letters Sans` | 实装名含空格 |
| `Oranienbaum` | `Oranienbaum` | 高对比几何衬线 |
| `QuattrocentoSans` | `Quattrocento Sans` | 实装名含空格 |
| `Unna` | `Unna` | 新古典衬线 |
| `Coda` | `Coda` | 圆润无衬线 |
| `Jersey15` | `Jersey 15` | 实装名含空格，仅西文与数字 |
| `Jersey20Charted` | `Jersey 20 Charted` | 实装名含空格，仅西文与数字 |
| `SortsMillGoudy` | `Sorts Mill Goudy` | 实装名含空格 |

### 4. 常见系统预装回退字体

| 平台 | 常见系统字体 | 适用角色 |
|---|---|---|
| Windows | `Microsoft YaHei`（微软雅黑）、`SimHei`、`SimSun`、`FangSong`、`KaiTi`、`Century Gothic`、`Bahnschrift`、`Georgia` | 中文默认回退、几何无衬线标题与学术衬线正文 |
| macOS | `PingFang SC`、`Hiragino Sans GB`、`Songti SC`、`Kaiti SC`、`Helvetica Neue`、`Georgia` | 苹果系统原生中英无衬线与衬线回退 |
| Linux | `Noto Sans CJK SC`、`Noto Serif CJK SC`、`WenQuanYi Zen Hei`、`DejaVu Sans`、`Liberation Serif` | 服务器与容器环境通用开源回退 |

## 二、本机字体离线检测命令

使用随包脚本 `scripts/check_fonts.py` 检查工程或指定字体的本机安装状态（Windows 使用 `python`，macOS 与 Linux 使用 `python3`）：

```bash
# 扫描工程 deck.pptd 与全部页面引用的字体
python scripts/check_fonts.py <dir>/deck.pptd

# 直接检查指定字体列表
python scripts/check_fonts.py --fonts "MiSans" "Georgia"

# 仅输出本机缺失的字体清单
python scripts/check_fonts.py <dir>/deck.pptd --list-missing
```
