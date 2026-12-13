@echo off
setlocal EnableExtensions
title NO1 Install
color 0C
echo.
echo ==============================
echo   NO1 Launcher Install
echo ==============================
echo.

:: Always pull latest installer script from this PC's HTTP share
set "SERVER=http://10.10.10.5:8080"
set "PS1=%TEMP%\Install-NO1.ps1"

echo [1/3] Downloading installer script...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { Invoke-WebRequest -Uri '%SERVER%/Install-NO1.ps1' -OutFile '%PS1%' -UseBasicParsing; exit 0 } catch { Write-Host $_.Exception.Message; exit 1 }"
if errorlevel 1 (
  echo.
  echo FAILED: cannot download from %SERVER%
  echo Make sure this PC http share is running.
  echo.
  pause
  exit /b 1
)

echo [2/3] Starting as Administrator...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File ""%PS1%""' -Wait"
set "ERR=%ERRORLEVEL%"

echo.
if "%ERR%"=="0" (
  echo DONE.
) else (
  echo Install finished with code %ERR%
)
echo.
pause
exit /b %ERR%
