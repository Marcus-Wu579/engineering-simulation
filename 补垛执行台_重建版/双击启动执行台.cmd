@echo off
setlocal
cd /d "%~dp0"
set "EXECUTION_PY=D:\conda-envs\engineering-simulation\python.exe"
if not exist "%EXECUTION_PY%" (
    echo Missing project Python environment:
    echo "%EXECUTION_PY%"
    pause
    exit /b 1
)
"%EXECUTION_PY%" -X utf8 -B "%~dp0serve_execution.py" %*
set "EXECUTION_EXIT=%ERRORLEVEL%"
if not "%EXECUTION_EXIT%"=="0" pause
exit /b %EXECUTION_EXIT%
