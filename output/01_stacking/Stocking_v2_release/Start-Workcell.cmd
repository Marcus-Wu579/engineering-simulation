@echo off
setlocal
"D:\conda-envs\engineering-simulation\python.exe" -X utf8 -B -u "%~dp0workcell\serve_execution.py"
if errorlevel 1 pause
