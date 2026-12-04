Unity 官方仓库模型 基础导入包

内容
1. Warehouse.fbx：仓库主体原始模型。
2. ShelvingRackA.fbx：货架原始模型。
3. Apache-2.0 原始许可证、来源版本和校验值。

使用
Unity：打开项目，选择 Assets > Import Package > Custom Package，选中 .unitypackage 后点击 Import。
导入后，在 Assets/UnityRoboticsWarehouseModels/Models 中找到模型，拖到场景中。
Blender：解压配套 FBX 压缩包，在 Blender 中选择 文件 > 导入 > FBX，选择 Models 中的文件。

说明
本包由助手根据 Unity-Technologies/Robotics-Warehouse 官方仓库的原始 FBX 整理，并非 Unity 官方单独发布的安装程序。
原始 FBX 未修改；导入包的目录与导入元数据由助手生成。
这是一份基础几何模型包，不含原工程的完整贴图、材质、示例场景、仓库生成脚本及机器人控制系统。
首次打开可能显示默认材质；不会自动替换为本团队的30×20×8米仓库尺寸。
已检查压缩包结构、导入路径和原始模型校验值；未在 Unity 编辑器内实测导入。

官方项目：https://github.com/Unity-Technologies/Robotics-Warehouse
来源提交：4a2a506dd48c62bbd1ee5de4eb15ddd679a38e6f
官方完整工程与安装说明：https://github.com/Unity-Technologies/Robotics-Warehouse/blob/main/Documentation/Usage.md
Unity 导入说明：https://docs.unity3d.com/cn/current/Manual/AssetPackagesImport.html
