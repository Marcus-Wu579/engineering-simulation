# Open stacking Implementation Plan
> 执行方式：当前会话逐项完成，沿用已授权双模式设计，不重复询问；完工后进行一次独立审阅。

**Goal:** 交付带老师模型、手动摆放、统一几何检查、游戏评分和算法方案导入导出的开放叠放页。
**Architecture:** 独立 stacking.html 连接现有驾驶页。纯函数 stacking-core.mjs 负责工况、校验、指标、参考排法；stacking.mjs 负责 Three.js 场景、交互和存档。两种操作者均调用同一核心。
**Tech Stack:** 本地 Three.js 0.187.0、HTML/CSS、Node 测试、Python 启动器。
**Spec:** PRODUCT.md 与本轮用户确认的双模式方向。

## Constraints and decisions
- 原驾驶页与 upstream 保留；只新增模式入口。
- 没有 Git 仓库，本轮在独立新文件中实现；已有离线交付 ZIP 可作驾驶页基线。
- 用 packing-case/1 与 packing-plan/1，米制 Y 向上，位置为箱底中心，允许 0/90 度朝向。
- 开放区域可配置；所有演示货型、数量、质量与场地标明游戏设定。
- 几何有效性检查与游戏分开：边界、重叠、支撑率/中心支撑；未知质量不冒充实测重心。
- 评分初版为完成比例 ×（空间紧凑度 55% + 最低支撑比例 45%）×100；为开发选择，非赛事评分。空场为零分。几何支撑不代表真实物理稳定性。
- 导入需验证标识、版本、尺寸、重复箱号与全部位置；失败不修改当前状态。初始旧垛锁定，不能通过撤销删除。

## Task 1: shared rules (RED → GREEN)
- [x] tests/stacking.test.mjs 测试支撑面积并集、越界、重叠、未知质量、相同货单评分、部分放置完成度、无效导入保持不变、已有垛、朝向与数值校验。
- [x] game/stacking-core.mjs: createCase, validateCase, checkPlacement, dropHeight, evaluate, validatePlan, baselinePlan。
- [x] Node 测试全过。
## Task 2: teacher assets
- [x] 只提取一辆叉车与一套货物/建筑构件所需网格、材质、贴图。记录来源哈希与恢复状态。
- [x] 使用 Three.js 官方导出器生成 GLB，离线加载器随包；保留移动部件名称。
## Task 3: playable page
- [x] game/stacking.html、stacking.css、stacking.mjs：选货、落点、旋转、确认、撤销、重置、工况设置、视角、评分、参考方案对照、JSON 导入导出、自动存档。
- [x] 无效位置和导入展示具体原因，搬运动画不阻塞撤销/导航。
- [x] 驾驶页增加开放叠放入口；保留原启动器。
## Task 4: verify and handoff
- [x] 真实浏览器操作摆放、旋转、撤销、堆叠、越界提示、有效/无效导入、导出、存档恢复、参考排法、双模式导航与离线请求；桌面/窄屏一次截图检查。
- [x] 独立审阅主要逻辑与 UI；修正有证据的问题。
- [x] docs/开放叠放接口.md、examples/solve.mjs、交付 ZIP 和截图；校验文件与压缩包。
