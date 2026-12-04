# 仓储转运游戏
<!-- impeccable:product-schema 1 -->
## Platform
web
## Stack
Three.js，本地静态页面与 Python 启动器；Blender 仅作辅助。当前驾驶与叠放均使用本地0.187.0模块；闯关用Rapier0.21.0适配物理。旧r128驾驶底座留在legacy.html。
## Users
参赛团队、试用玩家与评委，在电脑上体验工程作业并比较码放方案。
## Product Purpose
闯关驾驶与开放叠放共享工程主题；开放模式允许玩家摆放并评分，后续测试算法脚本。
## Capabilities and Constraints
老师的模型、贴图、场景和音效可复用；主引擎仍为 Three.js。交接包 v1.11 提供流程和接口参考，不继承它的固定三列布局。不得把游戏参数当企业实测。
## Brand Commitments
中文界面、专业仓储环境、圆润的磨砂玻璃悬浮面板；三维内容让位于可看清货叉与箱体的操作需求。
## Evidence on Hand
原始老师游戏已静态解析，三地图、四车、15款载货托盘、8音效及90关布置已恢复；源数据配对已核对。原始 Unity 源工程尚未取得。现有驾驶底座位于 game/index.html；第二项任务压缩包中的 packing-case/1、packing-plan/1 为接口参考。
## Open Decisions
闯关为实际驾驶取放与源任务奖励，开放叠放为点击/坐标摆放与暂定评分；两模式存档和操作分开。尚未确定真实物理稳定性、正式比赛评分权重与最终算法接入。原90关未全部实机通关。
