---
name: 仓储转运 · 闯关与开放叠放
description: 真实仓储场景上的圆润磨砂玻璃操作面板；记录当前实现。
colors:
  ink: '#23303a'
  muted: '#4b5a65'
  accent: '#efbe4a'
  line: rgba(63,78,85,.16)
  green: '#176342'
  red: '#a62d2d'
  glass: rgba(252,253,253,.91)
  white: '#fff'
  button-surface: rgba(255,255,255,.65)
  accent-hover: '#ffd66d'
  cargo-selected: '#fff2d0'
  cargo-selected-border: '#d7a936'
  nav-current: '#273943'
  focus: '#af6d05'
  page-bg: '#cdd3d5'
  scene-fog: '#cbd3d7'
  preview-valid: '#45966c'
  preview-valid-edge: '#1c7c4e'
  preview-invalid: '#bf5252'
  preview-invalid-edge: '#b72d2d'
typography:
  body:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 14px
  brand:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 18px
    fontWeight: 700
  title:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 17px
    fontWeight: 700
    lineHeight: 1.5
  section:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 15px
    fontWeight: 700
  score:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 46px
    fontWeight: 650
    lineHeight: 1
    letterSpacing: -.03em
  cargo-title:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 12px
    fontWeight: 650
  secondary:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 12px
  label:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 11px
  primary-control:
    fontFamily: -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif
    fontSize: 14px
    fontWeight: 650
rounded:
  none: 0px
  coordinate: 7px
  field: 8px
  cargo-selected: 9px
  control: 10px
  toast: 12px
  compact-topbar: 13px
  panel: 16px
spacing:
  px-5: 5px
  px-7: 7px
  px-8: 8px
  px-10: 10px
  px-12: 12px
  px-14: 14px
  px-16: 16px
  px-18: 18px
  px-20: 20px
  px-22: 22px
components:
  button-secondary:
    backgroundColor: '{colors.button-surface}'
    textColor: '{colors.ink}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    padding: 9px 12px
  button-secondary-hover:
    backgroundColor: '{colors.white}'
  button-primary:
    backgroundColor: '{colors.accent}'
    textColor: '{colors.ink}'
    typography: '{typography.primary-control}'
    rounded: '{rounded.control}'
    padding: 9px 12px
  button-primary-hover:
    backgroundColor: '{colors.accent-hover}'
  coordinate-input:
    backgroundColor: '{colors.white}'
    textColor: '{colors.ink}'
    typography: '{typography.label}'
    rounded: '{rounded.coordinate}'
    padding: 7px
  settings-input:
    backgroundColor: '{colors.white}'
    textColor: '{colors.ink}'
    typography: '{typography.label}'
    rounded: '{rounded.field}'
    padding: 9px
  nav-current:
    backgroundColor: '{colors.nav-current}'
    textColor: '{colors.white}'
    typography: '{typography.body}'
    rounded: '{rounded.control}'
    padding: 9px 15px
  cargo-selected:
    backgroundColor: '{colors.cargo-selected}'
    textColor: '{colors.ink}'
    rounded: '{rounded.cargo-selected}'
    padding: 13px 7px
  glass-panel:
    backgroundColor: '{colors.glass}'
    textColor: '{colors.ink}'
    rounded: '{rounded.panel}'
---

# Design System: 仓储转运 · 开放叠放

## Overview

**Creative North Star: "真实专业仓储 · 圆润磨砂玻璃悬浮面板"**

真实专业仓储 · 圆润磨砂玻璃悬浮面板。沿用老师游戏的黄色叉车、纸箱与木箱、混凝土地面、建筑构件和作业标线，三维内容承担主要视觉信息。

浅色半透明面板、墨色文字与暖黄色主操作保持清楚的操作层级；绿色和红色分别提示有效与无效落点，并始终给出文字原因。此记录合并保留原 DESIGN.md 的方向，仅描述开放叠放页当前实现，不约束尚未实现的其他页面。

**Key Characteristics:**

- 老师游戏模型和贴图构成仓储场景。
- 圆润磨砂面板悬浮于全屏三维画面。
- 中文系统字体；数值使用等宽数字。
- 桌面面板分布于边缘，窄屏压缩信息并保留工况导出入口。

来源：`PRODUCT.md`、原 `DESIGN.md`、`game/stacking.html`、`game/stacking.css`、`game/stacking.mjs`；视觉对照为 `../work/stacking-qa/01-开放叠放.png`（1440 × 1000）与 `05-窄屏.png`（390 × 844）。精确值以当前代码为准，来源定位与文件摘要见 sidecar。

## Colors

### Primary

暖黄色 `accent` 用于确认放置、新建货单等主操作；悬停使用 `accent-hover`。货单选中使用更浅的 `cargo-selected` 与金色描边，不把整块面板染成强调色。

### Secondary

`green` / `red` 用于有效落点与错误原因文字；三维预览分别使用 `preview-valid` / `preview-invalid` 和对应边线。预览材质透明度（0.42），边线不受深度测试遮挡。

### Neutral

`ink` 承担标题、数值与操作文字；`muted` 承担尺寸、说明与辅助标签；`line` 分隔清单与指标。`glass` 是主要面板底色，普通按钮使用 `button-surface`，输入框与按钮悬停使用 `white`。当前导航用 `nav-current` 深底白字。`page-bg` 是页面底色，`scene-fog` 是三维背景与雾色，两者不是同一值。

**The 文字与颜色并列 Rule.** 有效落点给出支撑比例，无效落点给出调整原因；不只依赖绿／红区别。

## Typography

系统中文无衬线字体栈见 frontmatter；没有网络字体。正文基准（14px），品牌（18px / 700），主标题（17px / 700 / 1.5），分区标题（15px / 700）；当前箱件标题（14px），货单名称（12px / 650），帮助列表与提示（13px），尺寸、状态、规则等辅助文字（11px）。上述字体是实际层级，不构造额外字号比例。

评分数字（46px / 650 / 行高 1 / 字距 -.03em）是面板的视觉锚点；窄屏减至（30px）。数量、坐标、尺寸、评分及指标使用 `tabular-nums`。导入 JSON 使用 `ui-monospace, monospace`（11px / 行高 1.5）。加载标题（24px）。CSS 界面文字的当前最小字号是（11px）。

## Layout

- 全屏三维画布固定铺满视口，页面本身不滚动；货单、评分与浮层各自滚动。顶部栏距上（18px）、左右（22px），高（62px）；内部间距（30px）。
- 桌面：货单位于左上（top 98px / left 22px / width 272px），内边距（20px 18px 0）；落点面板左下（left/bottom 22px / width 272px / padding 18px）；评分位于右上（top 98px / right 22px / width 264px / padding 20px）。货单最大高度为 `calc(100vh - 365px)`，评分为 `calc(100vh - 125px)`。
- 视角切换居中，距底（25px）；场景说明居中，距底（88px）。设置／帮助浮层宽（390px），导入浮层宽（440px），距顶（96px），内边距（22px），最大高度 `calc(100vh - 120px)`。设置字段两列，间距（14px）。
- 宽度 ≤（1000px）：左侧面板宽（242px），评分宽（235px），顶部间距（16px），品牌字（16px）。
- 宽度 ≤（760px）：顶部距边（10px）、高（54px），品牌仅留图标；货单与评分自（75px）开始，宽分别（181px / 153px），最大高度均为 `calc(45vh - 75px)`。隐藏介绍与清单表头、第四项起的指标、评分规则与保存说明；货单底部仍显示“导出工况”，仅隐藏工况名称。
- 窄屏落点面板横跨底部（左右 10px / bottom 12px / padding 13px 15px）；箱件区占（52%），坐标区从（56%）开始，隐藏落点高度列。视角工具与说明分别距底（187px / 230px）。浮层宽 `calc(100vw - 24px)`、距顶（76px）、最大高度 `calc(100vh - 100px)`。窄屏主标题与评分标题（12px），其余紧凑标签不小于（11px）。
- 高度 ≤（730px）且宽度 ≥（901px）：货单最大高度改为 `calc(100vh - 340px)`；落点面板距底与内边距均（14px），评分内边距（16px），指标上下间距（7px）。此条件和宽度断点可叠加。

间距参数是当前使用值的摘录，不宣称所有布局遵守单一等差网格。

## Elevation & Depth

三维场景承担真实材质、日照和投影；界面用半透明底色、模糊及柔和阴影形成操作层。磨砂处理为 `blur(22px) saturate(1.25)`；不添加当前代码没有的色调渐变。

- 面板投影：`0 12px 34px rgba(23,35,41,.14)`。
- 货单选中内描边：`inset 0 0 0 1px #d7a936`。
- 临时提示投影：`0 8px 30px #0002`；提示深底（`#263b47`）白字。

设置／帮助／导入浮层层级（5），临时提示（10），加载遮罩（20）。三维渲染使用软阴影、ACES 色调映射、曝光（1.15），冷暖补光；这些是当前游戏画面的设定，不是现实照度参数。

## Shapes

面板圆角（16px），窄屏顶部栏（13px）；按钮与导航（10px），货单选中（9px），普通设置输入（8px），坐标输入（7px），临时提示（12px）。非选中货单是平直分隔行（0px），状态点为直径（7px）的圆。箱件图标使用线描与纸箱棕色，桌面（26px），窄屏（19px）；品牌线描图标桌面（28px），窄屏（24px）。

## Components

### Buttons

普通按钮为浅色半透明底、（1px）分隔色边框、内边距（9px 12px）；悬停变白，按下向下移动（1px）。主按钮为暖黄色、透明边框、字重（650），悬停改用 `accent-hover`；禁用时整体透明度（0.45），指针为不可用。窄屏与辅助按钮使用源码中的紧凑内边距，不能据此缩小辅助文字到 11px 以下。

按钮的背景与位移过渡均为（.16s）；`prefers-reduced-motion: reduce` 时关闭按钮过渡。代码仍保留视角的阻尼与平滑跟随，不宣称已关闭所有动画。

### Inputs / Fields

坐标框白底、分隔色描边、圆角（7px）、内边距（7px），标签（11px）；设置输入与下拉框圆角（8px）、内边距（9px）。JSON 文本框为白色半透明底（`rgba(255,255,255,.8)`）、圆角（10px）、内边距（12px），允许垂直调整高度。没有自定义输入禁用色或输入错误边框；错误通过红色状态文字反馈。

按钮、链接、输入、文本框、下拉框、折叠摘要的键盘焦点使用（3px）焦点色轮廓，外偏移（3px）；画布焦点轮廓内偏移（-3px）。

### Navigation

顶部以链接切换“闯关驾驶”与“开放叠放”；当前项深底白字，由 `aria-current` 表达。桌面内边距（9px 15px）；窄屏（8px 9px / 12px 字号）。无另行定义的导航悬停配色。

### Cargo List / View Switcher

货单行包括箱件图标、编号、尺寸与状态点。当前箱件由 `aria-pressed=true`、浅金底与内描边共同标识；余货列表独立滚动。视角切换共用磨砂容器，按钮透明底，当前项白底，并同步 `aria-pressed`。窄屏保留全景、看货垛、俯视三项。

### Feedback / Floating Panels

放置状态文字（11px / 行高 1.65）配合三维预览，非法落点会禁用确认按钮。跨工况重建先清除旧预览与引用，再按当前箱件生成。完成清单显示完成文字；临时提示（13px，窄屏 11px）约显示（4000ms）。设置、帮助与导入浮层互斥显示，可用关闭按钮或 Escape 收起；这里只记录已有行为，不宣称存在焦点锁定或完整模态对话框。

## Do's and Don'ts

### Do:

- Do 沿用老师游戏的叉车、货物与仓储材质，保留可看清货叉和箱体的作业区。
- Do 同时用文字与颜色提示落点结果，并保持键盘焦点可见。
- Do 保持当前 CSS 界面文字最小字号 11px；窄屏仍显示“导出工况”。
- Do 将游戏评分和几何支撑说明保留为暂定游戏规则，不暗示真实安全认证。

### Don't:

- Don't 在主仓储场景添加树木或无关景观。
- Don't 用颜色独自表示可放或不可放，也不要把暂定游戏参数写成企业实测。
- Don't 将旧工况的预览箱带到新工况；工况重建时清除预览，再按当前箱件生成。
