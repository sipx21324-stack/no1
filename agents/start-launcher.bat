@echo off
cd /d "%~dp0"
where py >nul 2>&1
if %errorlevel%==0 (
  py -3 gamenet_launcher.py
) else (
  python gamenet_launcher.py
)
if errorlevel 1 pause
