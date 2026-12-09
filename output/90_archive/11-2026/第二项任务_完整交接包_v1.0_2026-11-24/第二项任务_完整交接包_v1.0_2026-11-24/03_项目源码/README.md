# 补垛执行台源码

交接首页在上一级的 `00_从这里开始.html`。直接演示请运行 `01_可运行程序` 里的启动脚本。本目录用于二次开发。

## 怎么运行修改后的代码

在本目录打开 PowerShell 或终端。依赖是 Node.js 22.12 及以上、npm 和 Python 3.9 及以上。

```text
npm ci
npm test
npm run build
python -m unittest discover -s tests -p test_solver.py
python serve_execution.py
```

Windows 可用 `py -3` 代替 `python`。macOS 和 Linux 可用 `python3`。最后一步打开带 API 的完整执行台。只改前端时可用 `npm run dev` 看页面，完整求解应通过 Python 服务验证。

修改完成后，把重建的 `dist` 与更新的 Python 模块、`workcell-motion.json` 一起同步到 `01_可运行程序`。

## 从哪个文件下手

| 要改什么 | 文件 |
| --- | --- |
| 页面、按钮、动画调度、算法结果和当前垛态 | `execution.html`、`src/execution-page.js`、`src/execution.css` |
| 样例箱型、接口字段校验、几何指标 | `src/execution.js` |
| 场景、设备外观、输送和动画 | `src/scene.js`、`src/equipment-models.js`、`src/workcell.js` |
| 简化的机械臂工作空间和共享参数 | `src/arm-workspace.js`、`workcell-motion.json` |
| 正式求解入口 | `solver.py` 的 `solve_case(data)`，局部几何基线在 `stocking_geometry.py` |
| HTTP 接口和网页服务 | `serve_execution.py` 的 `POST /api/solve` |
| 第一位同学的原始场景草稿和工程依据 | `index.html`、`handoff.html`、`PRODUCT.md`、`docs/`，模型来源见 `references/` |

在线和离线用的是同一套 JSON 格式。可直接双击本目录的 `交给算法同学.html` 看坐标、字段与验证命令。演示模型、公开规格来源和团队原始交接材料仍保存在对应目录。

