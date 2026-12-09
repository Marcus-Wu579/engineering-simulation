@echo off
setlocal
cd /d "%~dp0"
set "WORKCELL_PY=D:\conda-envs\engineering-simulation\python.exe"
if not exist "%WORKCELL_PY%" (
  echo Project Python is missing: "%WORKCELL_PY%"
  pause
  exit /b 1
)
set "WORKCELL_SERVER=%~dp0run-final\serve_execution.py"
if not defined WORKCELL_SERVER (
  echo Project server script is missing.
  pause
  exit /b 1
)
"%WORKCELL_PY%" -X utf8 -B "%WORKCELL_SERVER%" %*
set "WORKCELL_EXIT=%ERRORLEVEL%"
if not "%WORKCELL_EXIT%"=="0" pause
exit /b %WORKCELL_EXIT%
