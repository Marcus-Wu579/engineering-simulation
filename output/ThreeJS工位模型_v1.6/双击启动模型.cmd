@echo off
setlocal
cd /d "%~dp0run"
set "WORKCELL_PY=D:\conda-envs\engineering-simulation\python.exe"
if not exist "%WORKCELL_PY%" (
  echo Project Python is missing: "%WORKCELL_PY%"
  pause
  exit /b 1
)
"%WORKCELL_PY%" -X utf8 -B "%~dp0run\serve_execution.py" %*
set "WORKCELL_EXIT=%ERRORLEVEL%"
if not "%WORKCELL_EXIT%"=="0" pause
exit /b %WORKCELL_EXIT%