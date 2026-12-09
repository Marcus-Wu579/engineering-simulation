@echo off
setlocal
"D:\conda-envs\engineering-simulation\python.exe" -X utf8 -B -u "%~dp0warehouse\server.py" --port 0 --open
if errorlevel 1 pause
