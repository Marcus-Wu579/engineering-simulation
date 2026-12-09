# 开放式转运堆垛场景工作目录

这是封景皓负责的场景与交互草图。主引擎是Three.js，Blender辅助模型整理；原有Stocking工程未被修改。

## 打开

本机双击“打开工作区.command”进入VS Code；双击“启动场景.command”打开浏览器。也可以在VS Code终端运行：

```sh
npm ci
npm run dev
```

然后访问 http://127.0.0.1:5173 。如果已运行则直接使用现有页面。停止服务按终端Ctrl+C。

VS Code菜单“终端→运行任务”提供“启动仓库场景”“检查数据与导出格式”“构建可交付版本”。F5使用Chrome调试。

## 当前可以做

- 显示开放仓库、卸货点、缓存区、开放堆垛区域、小车和简化机械臂。
- 生成1–30件不同尺寸的演示箱子，固定种子可复现。
- 切换空区域或少量存量货、全景／工位／俯视、点击箱子查尺寸。
- 导出包含数据来源和坐标约定的JSON。

当前没有接入摆放算法、稳定性判定和完整搬运动画；模型是示意资产，不是设备CAD或安全验证。

## 接手顺序

1. 阅读docs/启动计划与知识地图.md和docs/尺寸与来源.md。
2. 查看src/config.js的场地与设备参数。
3. src/cargo.js维护来料与导出格式；src/scene.js维护模型、相机与选择；src/main.js连接操作界面。
4. public/assets/models下整理基础GLB。源模型由scene.js的buildAssets参数化生成，Blender可辅助打开GLB检查与细化。
5. 前端B接动画和规划结果时，继续区分“来料清单”和“放置方案”，避免把缓存位置当算法结果。

## 坐标

长度米、重量千克、Y向上；length=X，width=Z，height=Y。已有货物position为堆垛区域局部底面中心；来料没有目标位置。scene.stackArea.x/z是该区域在仓库中的中心。

旧Stocking以毫米、Z向上存储，不能直接把坐标抄入本目录。需由算法组与前端B明确转换和尺寸对应。

## 核验

```sh
npm test
npm run build
```

浏览器实测记录与软件安装状态见docs/环境与验收记录.md。项目软件版本固定在package-lock.json。
