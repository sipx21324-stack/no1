@echo off
setlocal EnableExtensions
cd /d "%~dp0"
set "TARGET=C:\NO1"
set "SERVER=http://10.10.10.5:8080"

echo ========================================
echo   NO1 Launcher FIX / UPDATE  v2.1
echo ========================================
echo.

net session >nul 2>&1
if %errorlevel% NEQ 0 (
  echo Requesting Administrator...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo [1/5] Stop old launcher...
taskkill /IM No1Launcher.exe /F >nul 2>&1
timeout /t 2 /nobreak >nul

echo [2/5] Firewall + URL ACL...
netsh advfirewall firewall delete rule name="NO1 Launcher Discovery" >nul 2>&1
netsh advfirewall firewall add rule name="NO1 Launcher Discovery" dir=in action=allow protocol=TCP localport=17891 >nul 2>&1
netsh http delete urlacl url=http://+:17891/ >nul 2>&1
netsh http add urlacl url=http://+:17891/ user=Everyone >nul 2>&1
powershell -NoProfile -Command "try{Add-MpPreference -ExclusionPath 'C:\NO1';Add-MpPreference -ExclusionProcess 'No1Launcher.exe'}catch{}"

if not exist "%TARGET%" mkdir "%TARGET%"

echo [3/5] Install files...
REM Prefer files next to this BAT (zip / folder). Else download from server.
if exist "%~dp0No1Launcher.exe" (
  echo Using local package files...
  copy /Y "%~dp0No1Launcher.exe" "%TARGET%\" >nul
  copy /Y "%~dp0No1Launcher.dll" "%TARGET%\" >nul
  copy /Y "%~dp0No1Launcher.deps.json" "%TARGET%\" >nul
  copy /Y "%~dp0No1Launcher.runtimeconfig.json" "%TARGET%\" >nul
) else (
  echo Downloading from %SERVER% ...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Update-NO1-Download.ps1" "%TARGET%" "%SERVER%"
  if errorlevel 1 (
    echo.
    echo RED ERROR: download failed.
    echo Open http://10.10.10.5:8080/NO1-Update.zip instead, extract, run Update-NO1.bat from the folder.
    pause
    exit /b 1
  )
)

echo [4/5] Write station.json (LAN)...
(
echo {
echo   "server": "http://10.10.10.5:17892",
echo   "lanServer": "http://10.10.10.5:17892",
echo   "stationCode": "pc-01",
echo   "token": "LAN-LOCAL",
echo   "staffPin": "919763"
echo }
) > "%TARGET%\station.json"

echo [5/5] Start launcher...
cd /d "%TARGET%"
start "" "%TARGET%\No1Launcher.exe"
timeout /t 4 /nobreak >nul

echo.
echo Checking version (must be 2.1)...
powershell -NoProfile -Command "try{$c=(Invoke-WebRequest http://127.0.0.1:17891/discover -UseBasicParsing -TimeoutSec 5).Content; Write-Host $c; if($c -match '2\.\d'){Write-Host SUCCESS}else{Write-Host STILL_OLD}}catch{Write-Host ('FAIL: '+$_.Exception.Message); if(Test-Path $env:LOCALAPPDATA\NO1\launcher.log){Get-Content $env:LOCALAPPDATA\NO1\launcher.log -Tail 20}}"

echo.
echo Then Admin - Scan again. Select 10.10.10.1 - Open/Close LAN.
pause
