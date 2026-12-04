# Engineering Simulation 项目指令

## Python 环境

- 本项目使用独立 Conda 环境 `D:\conda-envs\engineering-simulation`，Python 版本为 3.11.16。
- 所有 Python 计算、代码运行、算法测试和依赖安装均使用 `D:\conda-envs\engineering-simulation\python.exe`。执行 Pytest 和 pip 时，通过该解释器调用 `-m pytest` 和 `-m pip`。
- 如需由 Conda 提供环境激活上下文，使用 `conda run --prefix "D:\conda-envs\engineering-simulation"`，并在其后指定相应的 Python 命令。
- 不得修改其他 Conda 环境、重复安装 Python 或擅自修改全局环境变量。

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
