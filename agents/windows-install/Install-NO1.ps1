# NO1 Launcher easy install (runs elevated)
$ErrorActionPreference = "Stop"
$Server = "http://10.10.10.5:8080"
$Target = "C:\NO1"
$ZipUrl = "$Server/NO1-Setup.zip"
$ZipPath = Join-Path $env:TEMP "NO1-Setup.zip"

function Assert-Admin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Requesting Administrator..."
    Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -Wait | Out-Null
    exit 0
  }
}

try {
  Assert-Admin
  Write-Host ""
  Write-Host "=== NO1 Install ===" -ForegroundColor Red
  Write-Host "Server: $Server"
  Write-Host "Target: $Target"
  Write-Host ""

  New-Item -ItemType Directory -Force -Path $Target | Out-Null

  try {
    Add-MpPreference -ExclusionPath $Target -ErrorAction Stop
    Write-Host "[OK] Defender exclusion: $Target"
  } catch {
    Write-Host "[!] Defender exclusion skipped: $($_.Exception.Message)"
  }
  try { Add-MpPreference -ExclusionProcess "No1Launcher.exe" -ErrorAction SilentlyContinue } catch {}

  try {
    New-NetFirewallRule -DisplayName "NO1 Launcher Discovery" -Direction Inbound -Protocol TCP -LocalPort 17891 -Action Allow -Profile Any -ErrorAction SilentlyContinue | Out-Null
  } catch {}
  try { netsh http add urlacl url=http://+:17891/ user=Everyone | Out-Null } catch {}

  Write-Host "[..] Downloading ZIP..."
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $ZipUrl -OutFile $ZipPath -UseBasicParsing
  if (-not (Test-Path $ZipPath) -or (Get-Item $ZipPath).Length -lt 1000) {
    throw "ZIP download failed or too small: $ZipUrl"
  }
  Write-Host "[OK] ZIP $((Get-Item $ZipPath).Length) bytes"

  Write-Host "[..] Extracting..."
  Expand-Archive -Path $ZipPath -DestinationPath $Target -Force

  $exe = Join-Path $Target "No1Launcher.exe"
  if (-not (Test-Path $exe)) { throw "No1Launcher.exe missing after extract" }

  $station = Join-Path $Target "station.json"
  if (-not (Test-Path $station)) {
    $raw = ($env:COMPUTERNAME.ToLower() -replace '[^a-z0-9]', '')
    $code = "pc-$raw"
    if ($code.Length > 32) { $code = $code.Substring(0, 32) }
    @"
{
  "server": "http://45.146.241.163:3000",
  "lanServer": "",
  "stationCode": "$code",
  "token": "PENDING",
  "staffPin": "919763"
}
"@ | Set-Content -Path $station -Encoding UTF8
  }

  $bat = Join-Path $Target "start-launcher.bat"
  if (-not (Test-Path $bat)) {
    Set-Content -Path $bat -Value "@echo off`r`ncd /d `"%~dp0`"`r`nstart `"`" `"%~dp0No1Launcher.exe`"`r`n" -Encoding ASCII
  }

  try {
    $desk = [Environment]::GetFolderPath("Desktop")
    $w = New-Object -ComObject WScript.Shell
    $l = $w.CreateShortcut((Join-Path $desk "NO1 Launcher.lnk"))
    $l.TargetPath = $bat
    $l.WorkingDirectory = $Target
    $l.Save()
  } catch {}

  Write-Host "[..] Starting launcher..."
  Start-Process -FilePath $bat -WorkingDirectory $Target
  Write-Host ""
  Write-Host "[OK] Installed. In NO1 Admin -> Scan you should see this PC." -ForegroundColor Green
  Write-Host "Then Login ERP and click Register."
  Write-Host ""
  Read-Host "Press Enter to close"
  exit 0
}
catch {
  Write-Host ""
  Write-Host "INSTALL FAILED:" -ForegroundColor Yellow
  Write-Host $_.Exception.Message -ForegroundColor Yellow
  Write-Host ""
  Read-Host "Press Enter to close"
  exit 1
}
