# 场景准备与开发环境 Implementation Plan

> **For agentic workers:** Use executing-plans to implement this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** 完成封景皓当前任务的场景、资料、模型、交互草图与开发环境准备。

**Architecture:** 在独立的 warehouse-scene 目录创建原生 JavaScript、Three.js 和 Vite 工作目录。场景尺寸由配置文件控制，模型为参数化几何体，交互草图能生成来料并导出可复现案例。现有 Stocking 程序只作为资料，不迁移算法或改写旧项目。

**Tech Stack:** Three.js 0.187.0、Vite 8.3.8、Node 24.15.0、VS Code、现有 Blender 5.2.4 LTS。

**Spec:** ../PRODUCT.md

## Global Constraints

- 主引擎为 Three.js，Blender 辅助资产工作；不安装 Unity、Linux 或强化学习环境。
- 长度统一为米，Y 轴向上；所有演示参数注明假设或来源。
- 核心为开放式三维堆垛，不增加货架网格和 AGV 调度。
- 本轮仅完成场景和操作草图，未接入功能不伪装成可用算法。
- 正式仓库与算法区域边界由队长确认；当前参数为可修改草案。

## Review Focus

- 相同种子、数量与档位能得到同一批货。
- 非法数量、空种子或无效档位应提示错误，不丢掉当前有效场景。
- 已有货与待放货分开保存；缓存展示位置不冒充算法放置结果。
- 模型与区域不混用毫米、米或竖直轴。
- 项目独立，可由前端B接手，不破坏旧 Stocking 工作包。

## Task 1 工具与资料

- [x] 安装并验证官方 Apple 芯片版 VS Code，核对下载 SHA256 与签名。
- [x] 固定项目依赖和锁文件，加入 VS Code 启动、构建、检查任务。
- [x] 写入尺寸参数和有来源的尺寸表，保留原有模型的来源与限制。
- [x] 形成学习资源与现有技能选择说明；只做项目相关知识卡片，不做整本书蒸馏。

## Task 2 场景与数据

Files: src/config.js、src/cargo.js、tests/cargo.test.js、src/scene.js。

Interfaces: generateCargo({count, seed, profile}) 返回不含目标位置的来料清单；makeCase({count, seed, profile, existing}) 返回米制 Y-up 数据。场景读取配置和货物清单生成仓库、分区、箱子、小车、简化机械臂。

- [x] 先写可复现、输入边界、尺寸范围与导出语义的失败测试。
- [x] 实现最小数据生成与案例结构，通过 node --test。
- [x] 生成场景与可复用模型组，保留模型导出入口用于整理 GLB。

## Task 3 操作草图与验收

Files: index.html、src/main.js、src/style.css、.vscode/、README.md。

- [x] 实现生成来料、场景切换、三种视角、点击检查和案例导出。
- [x] 写出评委六步操作及移交前端B的模块说明。
- [x] 构建并在浏览器实测数据生成、视角、尺寸读取和错误状态；检查桌面和窄屏。
- [x] 导出并核对基础 GLB，整理尺寸表、布局图与截图。
- [x] 记录软件版本、验证结果与当前功能限制，生成中文启动说明。
