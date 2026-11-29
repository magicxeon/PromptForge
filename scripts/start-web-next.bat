@echo off
setlocal
cd /d "%~dp0.."
if not "%~2"=="" goto :usage
if not "%~1"=="" if /i not "%~1"=="--home" if /i not "%~1"=="--stop" if /i not "%~1"=="--restart-api" goto :usage
node scripts\start-web-next.mjs %1
if errorlevel 1 (
  echo.
  echo Frontend could not start. Review the message above.
  pause
  exit /b 1
)
exit /b 0

:usage
echo Usage: scripts\start-web-next.bat [--home ^| --stop ^| --restart-api]
exit /b 1
