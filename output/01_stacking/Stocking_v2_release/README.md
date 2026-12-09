# 开放式堆垛算法发布版

Windows 上双击 [Start-Warehouse.cmd](Start-Warehouse.cmd) 启动整仓网页，或双击 [Start-Workcell.cmd](Start-Workcell.cmd) 启动三线补垛执行台。两个入口都使用项目指定的 Python 3.11 环境、回环地址和独立端口。关闭对应终端即可结束服务。工位网页已随包构建。

## 两种作业方式

- **整仓**的发布入口在 [warehouse](warehouse)。网页可生成货单、提交异步任务、查看实际放置数及未放原因。命令行示例见下方。从允许自由换序、旋转的货单生成布局，输出以毫米、Z 向上表示。同一次运行会生成 CSV、JSON 和 SVG。即使指定的输出目录已有结果，导出也会选择全新的路径。
- **工位**的发布入口在 [workcell](workcell)。已有垛保持固定；各支线按来料顺序执行，落位受单托盘范围、限高、允许朝向和示意机械臂动作约束。界面显示估重件数和缺承压数据的件数。可直接导入 [联调样例](workcell/02_接口与联调样例)。程序接受 `POST /api/solve`、`packing-case/1`，返回 `packing-plan/1`。工位使用米、Y 向上、箱底中心坐标。按其 `stateVersion` 接收结果，确认落位后将该箱并入旧垛，再提交剩余货单。

在发布目录运行整仓命令行：

```powershell
& 'D:\conda-envs\engineering-simulation\python.exe' -X utf8 -B '.\warehouse\warehouse_packing.py' --count 1000 --seed 42 --iterations 6
```

默认整仓策略为 `complete`，默认工位策略为 `full`。整仓的 `--mode fast-only` 和工位请求的 `solverMode: "fast-only"` 可用于几何对照；两者均可用 `stable` 单独评估增加静力规则的效果。整仓的 `parity` 运行原候选策略，便于逐箱对照。中断时的开发副本和既有基准均保留，日常运行请用上述两个启动入口。

## 四项改动

| 问题 | 发布版行为 |
|---|---|
| 重复空间查询及运动检查 | 整仓按整齐网格批量筛选候选，使用矩形范围和支撑条件复核，不能精确映射到网格的输入走精确矩形查询。工位先按几何分数排序，再对候选做可达性及整段碰撞检查。 |
| 错层与超载 | 试放时沿接触图计算竖直力和水平两轴的力矩平衡；需要时以非负接触反力线性规划验证。输入提供箱重和顶部承载上限时按箱核验。缺重以 160 kg/m³ 估算；缺承压值的箱单独计数。模型适用于刚体、重力静载。动态冲击、纸箱变形和真实夹具载荷需另行验证。 |
| 贪心漏解 | 先运行快速贪心；遇到后续箱受阻时回到近期落位，有限试算替代位置和朝向。整仓在普通轮次均失败且候选曾被裁剪时，会追加一次区域候选恢复。仍未全放时，完整模式保留通过校验的部分方案及每个未放箱的原因。 |
| 整仓与增量补垛 | 两个入口共用 [静力校验](stability.py)。工位额外检查旧垛、支线顺序、水平朝向、托盘接缝及示意动作。旧垛输入不合法返回 HTTP 422；部分可放返回 HTTP 200 和逐箱原因。 |

## 性能与验收证据

下表使用中断前完成的 18 次命令行实测。每个种子、每个版本各三次，表内为端到端耗时中位数，包含输出写盘。三个种子由三个独立工作进程并行运行，各种子内部串行。最终发布副本增加了失败恢复和部分方案导出；这些历史计时对应当时的整仓实现。此次恢复沿用原始记录，并补测独立新货单。[原版 9 次](../Stocking_v2/measurements/baseline-01d628f778/results.json) · [优化版 9 次](../Stocking_v2/measurements/v2-94e7ecd099/results.json)

| 种子 | 原版 | 优化版 | 加速比 | 两版放置数 | 两版外接体积 |
|---|---:|---:|---:|---:|---:|
| 42 | 323.30 s | 12.60 s | 25.7× | 1000/1000 | 3680.775 m³ |
| 7 | 387.19 s | 16.38 s | 23.6× | 1000/1000 | 3296.700 m³ |
| 2024 | 179.15 s | 12.03 s | 14.9× | 1000/1000 | 3492.450 m³ |

- **工位 P95**。30 次后端调用中，10/10 全放样例从 1084.648 ms 降至 336.614 ms，限高样例保持 6/10，从 70.110 ms 降至 22.925 ms。两个有效样例均达到 500 ms 门槛。旧垛重叠样例拒绝并指出 EX-002。[逐次计时](../Stocking_v2/measurements/workcell-2e4ef9cb3c/solver_timings.json)
- **发布版联调**。新种子 19 的千箱货单从网页接口预览、提交、轮询到读回为 9.25 s，六轮放满 1000 箱。零放置工况逐箱返回超尺寸原因。工位两个有效样例从本机发出 HTTP 请求到读完 JSON 分别为 207.89 ms、16.98 ms，返回方案在前端回放逻辑中分别确认落位 10、6 箱。真实浏览器点击全放样例，界面显示 10 件可放、0 件未放，求解器报告 289.04 ms。单次联调耗时与上面的 P95 使用不同口径。[联调原始数据](qa/http-04803081-11aa-4bfd-b8f6-ea276516c378.json)
- **分项实验**。独立种子 37、128 箱、单轮的各策略给出了完全相同的逐箱位置和 242.979 m³ 外接体积。原策略 1.367 s，等价加速版 0.057 s，加入静稳后 0.066 s，完整模式 0.067 s。[分项数据](qa/ablation-f314c7eb30d347439085245327dfd497.json)
- **新增能力**。两只相同箱可换向铺满；七箱逐层错位触发静稳拒绝；候选上限 500 时可铺满 600 只半米立方箱。工位五箱样例在相同来料顺序下由 4 件提升至 5 件；区域候选压力例从 29 件提升至 30 件。[整仓回归](warehouse/test_offline_v2.py) · [区域恢复](warehouse/test_regional_recovery.py) · [工位回归](workcell/test_workcell.py) · [独立几何与 CSV 复核](test_release_geometry.py)

## 方法来源

高度图和虚拟试放参考 PCT；有限分支搜索参考 PackingSolver 和 TreeSearchSolver；接触反力校验参考 PackingSolver 的三维静稳实现。项目使用自己的坐标、支撑和机械臂约束，无需下载权重或训练模型。[PCT 高度图](https://github.com/alexfrom0815/Online-3D-BPP-PCT/blob/5e7b4238b18310af4529e0f85157d17de605850c/pct_envs/PctDiscrete0/space.py#L317-L431) · [限宽搜索](https://github.com/fontanf/treesearchsolver/blob/main/include/treesearchsolver/iterative_beam_search.hpp) · [四角接触反力](https://github.com/fontanf/packingsolver/blob/e92f2ce4c0ac1483bdc42f2f6d0e212f3e52b5db/src/box/static_stability.cpp#L124-L210) · [在线货单与评价环境](https://github.com/floriankagerer/bed-bpp-env)
