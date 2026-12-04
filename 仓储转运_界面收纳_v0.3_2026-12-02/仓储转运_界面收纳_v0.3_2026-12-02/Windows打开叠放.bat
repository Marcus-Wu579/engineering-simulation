@echo off
chcp 65001 >nul
cd /d "%~dp0"
python 启动游戏.py --mode stacking
pause
