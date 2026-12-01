@echo off
rem Starts DocXtractor Lab and opens it in the default browser.
rem Downloads a portable Node.js into .tools if the system has none that is recent enough.
setlocal
cd /d "%~dp0"
set "NODE_VERSION=24.12.0"
set "CHECK=const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)"
set "NODE=.tools\node\node.exe"

rem A broken or foreign portable copy is replaced.
if not exist "%NODE%" goto system
"%NODE%" -e "%CHECK%" >nul 2>&1
if not errorlevel 1 goto run

:system
if defined LAB_FORCE_PORTABLE goto download
node -e "%CHECK%" >nul 2>&1
if errorlevel 1 goto download
set "NODE=node"
goto run

:download
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "scripts\get-node.ps1" -Version %NODE_VERSION%
if errorlevel 1 goto failed

:run
"%NODE%" scripts\launch.mjs
if errorlevel 1 goto failed
exit /b 0

:failed
echo.
echo DocXtractor Lab could not start. Read the messages above.
if not defined LAB_NO_PAUSE pause
exit /b 1
