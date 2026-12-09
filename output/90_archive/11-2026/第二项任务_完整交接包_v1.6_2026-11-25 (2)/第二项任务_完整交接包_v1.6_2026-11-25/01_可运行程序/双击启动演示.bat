@echo off
setlocal
cd /d "%~dp0"
py -3 -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>nul
if not errorlevel 1 goto launch_py
python.exe -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>nul
if not errorlevel 1 goto launch_python
set "LOCAL_PY=%LOCALAPPDATA%\hermes\hermes-agent\venv\Scripts\python.exe"
if not exist "%LOCAL_PY%" goto missing
"%LOCAL_PY%" -c "import sys; sys.exit(sys.version_info < (3, 9))" >nul 2>nul
if errorlevel 1 goto missing
"%LOCAL_PY%" -B serve_execution.py %*
goto finish
:launch_py
py -3 -B serve_execution.py %*
goto finish
:launch_python
python.exe -B serve_execution.py %*
goto finish
:missing
echo Python 3.9 or newer is required.
echo Install Python 3 and enable the Add Python to PATH option.
pause
exit /b 1
:finish
if not errorlevel 1 exit /b 0
echo Unable to start. Check the message above.
pause
exit /b 1
