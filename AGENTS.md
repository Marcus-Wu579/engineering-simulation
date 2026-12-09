# Engineering Simulation 项目指令

## 1. Python 环境

- 本项目使用独立 Conda 环境 `D:\conda-envs\engineering-simulation`，Python 版本为 3.11.16。
- 所有 Python 计算、代码运行、算法测试和依赖安装均使用 `D:\conda-envs\engineering-simulation\python.exe`。执行 Pytest 和 pip 时，通过该解释器调用 `-m pytest` 和 `-m pip`。
- 如需由 Conda 提供环境激活上下文，使用 `conda run --prefix "D:\conda-envs\engineering-simulation"`，并在其后指定相应的 Python 命令。
- 不得修改其他 Conda 环境、重复安装 Python 或擅自修改全局环境变量。
- 如果当前电脑不存在上述 Python 环境，应向用户报告，不得擅自安装或切换环境。

### PowerShell

```powershell
& 'D:\conda-envs\engineering-simulation\python.exe' --version
& 'D:\conda-envs\engineering-simulation\python.exe' -m pytest
& 'D:\conda-envs\engineering-simulation\python.exe' -m pip check
conda run --prefix 'D:\conda-envs\engineering-simulation' python --version
```

### CMD

```bat
"D:\conda-envs\engineering-simulation\python.exe" --version
"D:\conda-envs\engineering-simulation\python.exe" -m pytest
"D:\conda-envs\engineering-simulation\python.exe" -m pip check
conda run --prefix "D:\conda-envs\engineering-simulation" python --version
```

## 2. 文件安全规则

- 严格遵守用户设置的全局文件安全规则。
- 所有已有源码、文档、原始数据、模型、配置文件及实验结果默认视为只读。
- 未经用户明确授权，禁止删除、覆盖、移动、重命名或修改任何已有文件及文件夹。
- 如需迭代已有工程，应先创建独立工作副本，再对副本开展开发和测试。
- 创建工作副本后，允许在本次任务授权范围内编辑该副本，不得影响原始工程。
- 禁止擅自整理、合并或清理历史文件。
- 禁止未经授权执行 Git commit、push、reset、clean 等改变仓库或工作区状态的操作。
- 不得因为操作方便而绕过沙箱权限或审批机制。

## 3. 项目根目录结构

本项目采用以下目录分类：

- `project/`：官方竞赛资料、项目规划、团队协作及会议资料。
- `resources/`：外部原始参考资料、设备参数及第三方模型。
- `90_archive/`：非 AI 生成的历史归档资料。
- `output/`：所有 AI 新生成的任务文件及工程成果。
- `.vscode/`：VS Code 项目配置。

所有项目路径均相对于当前项目根目录解析，不得假定项目一定存放在某个固定磁盘或绝对路径。

除非用户明确授权，不得修改项目根目录下的 AGENTS.md、.gitignore、.vscode 等配置文件。

## 4. AI 输出分类规则

所有 AI 新生成的项目文件必须存放在 `output/` 下的适当分类目录中。

禁止直接在 `output/` 根目录创建独立任务文件或工程文件夹。

### 4.1 output/01_stacking/

用于：

- 整仓三维堆垛算法。
- 增量补垛算法。
- 堆垛稳定性、承压及支撑计算。
- 整仓堆垛性能优化。
- 堆垛场景中的 AGV 和机械臂协同。
- 堆垛算法运行结果及实验验证。

现有 Stocking、Stocking_v2、Stocking_v2_release 等工程作为已有版本管理，不得未经授权覆盖。

### 4.2 output/01_stacking/threejs_workcell/

用于：

- Three.js 补垛工位建模。
- 输送带、AGV、机械臂和托盘模型。
- 工位场景动画。
- 工位前后端接口联调。
- 工位三维模型导出。
- 独立的 Three.js 工位版本交付。

正式模型、开发版本与 QA 工作目录必须明确区分。

`threejs_workcell/qa/` 用于保存工位模型相关验证脚本、版本对照、构建记录及必要的测试证据。

### 4.3 output/02_truck_loading/

用于：

- 场外机器人自动装车。
- 三维装箱及装载规划。
- 全局规划与动态重规划。
- 装车稳定性分析。
- 机器人装载顺序及调度。
- 装车算法性能优化、并行计算及实验验证。

### 4.4 output/03_simulation_game/

用于：

- 仓储转运仿真游戏。
- Three.js 游戏及物理仿真。
- 叉车驾驶。
- 玩家交互。
- 人机实时对照。
- 人工介入机制。
- 异常工况及应急场景模拟。
- 游戏评分、关卡及界面设计。

### 4.5 output/04_research/

用于：

- 文献检索与论文精读。
- 学术调研。
- 算法原理分析。
- 工程问题研究。
- 技术路线比较。
- 候选算法评估。

按照研究主题进一步分类，例如：

- `truck_loading/`
- `stacking/`
- `agv/`
- `reinforcement_learning/`
- `parallel_computing/`

仅在实际任务需要时创建相应子目录。

第三方原始资料与 AI 生成的研究成果应明确区分。

### 4.6 output/05_document/

用于 AI 生成的项目管理及汇报文档。

- `planning/`：任务规划与开发计划。
- `reports/`：项目报告、阶段总结与汇报材料。
- `meetings/`：会议记录、讨论整理及交流问题清单。

与具体工程紧密关联的 README、接口文档及运行说明，应优先保留在对应工程内部。

### 4.7 output/90_archive/

用于 AI 生成的历史版本及已完成的交接成果。

推荐按 `YYYY-MM` 分类。

未经用户明确授权，不得主动将已有工程移动到归档目录。

### 4.8 output/99_temporary/

用于：

- 临时测试工作区。
- 临时验证脚本。
- 浏览器自动化测试用户目录。
- 浏览器缓存。
- 临时构建副本。
- 其他可重新生成的中间产物。

不得将重要源码、唯一实验结果或正式交付成果仅保存在此目录中。

未经授权，不得自动删除临时目录中的已有文件。

## 5. 新任务目录规范

执行新任务前，应先检查现有目录结构，并确定：

1. 任务所属工程模块。
2. 本次任务使用的原始版本。
3. 本次任务的目标输出目录。
4. 是否需要创建独立工作副本。
5. 是否存在修改已有文件的风险。

新建独立开发或研究任务时，推荐采用：

`output/所属模块/YYYY-MM-DD_任务名称/`

如果已有明确的研究主题或工程子模块，应继续使用相应子目录。

例如：

- `output/01_stacking/2026-12-09_stability_optimization/`
- `output/01_stacking/threejs_workcell/2026-12-09_workcell_model/`
- `output/02_truck_loading/2026-12-09_dynamic_replanning/`
- `output/04_research/truck_loading/2026-12-09_literature_review/`

同一任务的相关文件应尽量集中在同一个任务目录中。

优先复用已有分类结构，不得重复建立含义相同但命名不同的分类目录。

## 6. 版本管理与工程完整性

- 使用明确的版本号、任务名称或日期区分开发版本。
- 禁止使用“最终版”“最新版”“最终版2”等含义不明确的名称。
- 不得未经验证将实验版本标记为正式发布版本。
- 不得仅根据修改时间判断哪个版本是当前正式版本。
- 不得擅自合并不同开发路线。
- 完整的可运行工程应保持其内部目录结构、相对路径、依赖关系和资源引用。
- 不得为了文件分类而强行拆分源码、测试、配置、模型或运行入口。
- 运行已有工程时，应确保输出路径不会覆盖历史实验结果。
- 如果文件或目录发生名称冲突，应使用独立的新版本名称，不得覆盖。

## 7. 实验与 QA 管理

- 实验结果应记录所使用的算法版本、参数、随机种子、运行环境及评价指标。
- 性能对比实验应明确基准版本与优化版本，保留必要的原始结果。
- QA 验证脚本、测试结果、必要截图及实验报告应保存到所属工程或专门的 QA 目录。
- 浏览器用户目录、浏览器缓存及其他可重新生成的临时测试环境，应优先放在 `output/99_temporary/`。
- 如需将 QA 证据用于正式报告，应保留必要的测试脚本、指标、截图及运行说明。
- 不得将测试尚未通过的工程描述为已完成验证。
- 不得未经授权上传浏览器用户目录、Cookie、会话数据、密钥或其他敏感信息。
- 任务结束后，应正常关闭本次任务启动的后台服务器、Node.js 进程及浏览器自动化进程，避免文件夹被占用。
- 不得关闭用户其他任务正在使用的进程。

## 8. GitHub 与跨设备协作

- 项目目录规则必须兼容台式机和笔记本电脑。
- 除已经明确指定的本地 Python 环境外，应优先使用相对于项目根目录的路径。
- 不得将某台电脑的项目绝对路径硬编码到通用工程源码中。
- node_modules、Python 缓存、浏览器缓存及其他可重新生成的依赖不应作为正式成果提交。
- 应保留依赖清单、锁定文件、安装说明及必要的第三方许可证。
- 不得未经授权修改 .gitignore。
- 不得未经授权将生成文件提交或推送至 GitHub。

## 9. 任务完成报告

每次完成文件生成、代码开发或算法研究任务后，应报告：

1. 本次任务的目标及所属模块。
2. 使用的原始工程及版本。
3. 实际输出目录。
4. 新建和修改的文件清单。
5. 主要文件的用途。
6. 算法、功能或工程改进内容。
7. 测试与验证结果。
8. 未解决的问题和已知限制。
9. 已有文件是否受到影响。
10. 是否存在需要人工确认的版本、重复文件或临时目录。

应明确区分已验证事实、推测和待验证内容。

对于较复杂的独立任务，应在对应任务目录内创建 README.md，记录任务目标、来源、运行方式、验证状态及后续注意事项。

如无法确定输出位置、基准版本或授权范围，应先询问用户，不得自行作出可能影响已有工程的决定。