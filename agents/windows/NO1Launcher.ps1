# NO1 station launcher for Windows. Uses the PowerShell and WinForms that
# Windows already has. No Flutter and no Python install.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigPath = Join-Path $Root "station.json"
$CacheDir = Join-Path $Root "cache"
$CachePath = Join-Path $CacheDir "catalog.json"
$Version = "1"

if (-not (Test-Path $ConfigPath)) {
  [System.Windows.Forms.MessageBox]::Show("station.json next to the launcher was not found.", "NO1")
  exit 1
}
$Config = Get-Content -Raw -Encoding UTF8 $ConfigPath | ConvertFrom-Json
$script:allowClose = $false
$script:locked = $true
$script:activeServer = [string]$Config.server
$script:linkMode = "offline"

function Get-LocalIPv4 {
  $ips = @()
  try {
    $ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
      Select-Object -ExpandProperty IPAddress)
  } catch {
    $ips = @()
  }
  return @($ips | Select-Object -Unique)
}

function Test-No1Server([string]$url) {
  if (-not $url) { return $false }
  try {
    $res = Invoke-WebRequest -Uri ($url.TrimEnd("/") + "/api/health") -UseBasicParsing -TimeoutSec 2
    return [int]$res.StatusCode -eq 200
  } catch {
    return $false
  }
}

function Select-No1Server {
  if (Test-No1Server ([string]$Config.lanServer)) {
    $script:activeServer = [string]$Config.lanServer
    $script:linkMode = "lan"
    return
  }
  if (Test-No1Server ([string]$Config.server)) {
    $script:activeServer = [string]$Config.server
    $script:linkMode = "wan"
    return
  }
  $script:linkMode = "offline"
}

function Convert-CatalogText($catalog) {
  if (-not $catalog) { return "Game list has not arrived from ERP." }
  $lines = @("Station type: $($catalog.stationType)")
  $categories = @($catalog.categories)
  if ($categories.Count -eq 0) { $lines += "No games for this station yet." }
  foreach ($category in $categories) {
    $names = @($category.games | ForEach-Object { $_.name }) -join ", "
    if (-not $names) { $names = "-" }
    $lines += "$($category.nameFa): $names"
  }
  return ($lines -join "`r`n")
}

function Save-CatalogCache($catalog) {
  if (-not $catalog) { return }
  New-Item -ItemType Directory -Force -Path $CacheDir | Out-Null
  ($catalog | ConvertTo-Json -Depth 8) | Set-Content -Encoding UTF8 $CachePath
}

function Read-CatalogCache {
  if (-not (Test-Path $CachePath)) { return $null }
  try { return (Get-Content -Raw -Encoding UTF8 $CachePath | ConvertFrom-Json) } catch { return $null }
}

function Invoke-No1([hashtable]$payload) {
  $payload.hostname = $env:COMPUTERNAME
  $payload.os = "windows"
  $payload.localIps = @(Get-LocalIPv4)
  $payload.linkMode = $script:linkMode
  $payload.launcherVersion = $Version
  $json = $payload | ConvertTo-Json -Compress -Depth 6
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  try {
    $res = Invoke-WebRequest -Uri ($script:activeServer.TrimEnd("/") + "/api/gamenet/agent") -Method POST -Body $bytes -ContentType "application/json; charset=utf-8" -UseBasicParsing -TimeoutSec 8
    return @{ status = [int]$res.StatusCode; body = ($res.Content | ConvertFrom-Json) }
  } catch {
    $response = $_.Exception.Response
    if ($response) {
      $reader = New-Object System.IO.StreamReader($response.GetResponseStream())
      $text = $reader.ReadToEnd()
      $status = 0
      try { $status = [int]$response.StatusCode } catch { $status = 0 }
      try { $body = $text | ConvertFrom-Json } catch { $body = @{ error = $text } }
      return @{ status = $status; body = $body }
    }
    return @{ status = 0; body = @{ error = "server unreachable" } }
  }
}

function Show-StaffExit {
  $pin = [Microsoft.VisualBasic.Interaction]::InputBox("Staff exit password", "NO1", "")
  if ($pin -eq [string]$Config.staffPin -and $pin) {
    $script:allowClose = $true
    $form.Close()
  } elseif ($pin) {
    $status.Text = "Wrong staff password. This PC stays locked."
  }
}

Select-No1Server
[void][System.Reflection.Assembly]::LoadWithPartialName("Microsoft.VisualBasic")

$form = New-Object System.Windows.Forms.Form
$form.Text = "NO1 TECH CLUB"
$form.FormBorderStyle = "None"
$form.WindowState = "Maximized"
$form.TopMost = $true
$form.BackColor = [System.Drawing.Color]::FromArgb(20, 8, 12)
$form.KeyPreview = $true
$form.StartPosition = "CenterScreen"
$form.Add_FormClosing({ if (-not $script:allowClose) { $_.Cancel = $true } })
$form.Add_KeyDown({
  if ($_.KeyCode -eq [System.Windows.Forms.Keys]::F12 -or ($_.Control -and $_.Shift -and $_.KeyCode -eq [System.Windows.Forms.Keys]::Q)) {
    $_.SuppressKeyPress = $true
    Show-StaffExit
  }
  if ($_.Alt -and $_.KeyCode -eq [System.Windows.Forms.Keys]::F4) { $_.SuppressKeyPress = $true }
})

$wrap = New-Object System.Windows.Forms.Panel
$wrap.Size = New-Object System.Drawing.Size(520, 460)
$wrap.BackColor = $form.BackColor
$form.Controls.Add($wrap)
$form.Add_Resize({
  $wrap.Left = [Math]::Max(0, ($form.ClientSize.Width - $wrap.Width) / 2)
  $wrap.Top = [Math]::Max(0, ($form.ClientSize.Height - $wrap.Height) / 2)
})

function New-Label([string]$text, [int]$size, [int]$top, [int]$height) {
  $label = New-Object System.Windows.Forms.Label
  $label.Text = $text
  $label.ForeColor = [System.Drawing.Color]::White
  $label.BackColor = $form.BackColor
  $label.Font = New-Object System.Drawing.Font("Tahoma", $size)
  $label.TextAlign = "MiddleCenter"
  $label.AutoSize = $false
  $label.Width = 520
  $label.Height = $height
  $label.Top = $top
  $label.Left = 0
  return $label
}

$title = New-Label "NO1 TECH CLUB" 22 0 48
$title.ForeColor = [System.Drawing.Color]::FromArgb(255, 42, 42)
$title.Font = New-Object System.Drawing.Font("Tahoma", 22, [System.Drawing.FontStyle]::Bold)
$wrap.Controls.Add($title)

$status = New-Label "This PC is locked. Sign in to play." 11 56 48
$network = New-Label "Network: checking..." 9 108 56
$network.ForeColor = [System.Drawing.Color]::FromArgb(212, 212, 216)
$games = New-Label "Games: waiting for ERP." 10 168 72
$wrap.Controls.Add($status)
$wrap.Controls.Add($network)
$wrap.Controls.Add($games)

$userBox = New-Object System.Windows.Forms.TextBox
$userBox.Width = 280
$userBox.Top = 250
$userBox.Left = 120
$userBox.Font = New-Object System.Drawing.Font("Tahoma", 12)
$passBox = New-Object System.Windows.Forms.TextBox
$passBox.Width = 280
$passBox.Top = 286
$passBox.Left = 120
$passBox.UseSystemPasswordChar = $true
$passBox.Font = $userBox.Font
$wrap.Controls.Add($userBox)
$wrap.Controls.Add($passBox)

$loginButton = New-Object System.Windows.Forms.Button
$loginButton.Text = "Sign in and play"
$loginButton.Width = 180
$loginButton.Height = 36
$loginButton.Top = 328
$loginButton.Left = 170
$loginButton.BackColor = [System.Drawing.Color]::FromArgb(185, 28, 28)
$loginButton.ForeColor = [System.Drawing.Color]::White
$wrap.Controls.Add($loginButton)

$logoutButton = New-Object System.Windows.Forms.Button
$logoutButton.Text = "End session and lock"
$logoutButton.Width = 180
$logoutButton.Height = 32
$logoutButton.Top = 372
$logoutButton.Left = 170
$wrap.Controls.Add($logoutButton)

function Update-NetworkLabel {
  $ips = @(Get-LocalIPv4) -join ", "
  if (-not $ips) { $ips = "-" }
  $modeText = switch ($script:linkMode) {
    "lan" { "intranet" }
    "wan" { "internet" }
    default { "offline" }
  }
  $network.Text = "PC: $env:COMPUTERNAME`r`nIPs: $ips`r`nLink: $modeText  Server: $($script:activeServer)"
}

function Show-Lock([string]$message) {
  $script:locked = $true
  $status.Text = $message
  $form.Show()
  $form.WindowState = "Maximized"
  $form.Activate()
}

function Hide-ForPlay([string]$message) {
  $script:locked = $false
  $status.Text = $message
  $form.Hide()
}

function Apply-Catalog($catalog) {
  if ($catalog) {
    Save-CatalogCache $catalog
    $games.Text = Convert-CatalogText $catalog
  } else {
    $cached = Read-CatalogCache
    if ($cached) { $games.Text = (Convert-CatalogText $cached) + "`r`n(last sync, offline)" }
  }
}

function Send-Heartbeat {
  Select-No1Server
  Update-NetworkLabel
  if ($script:linkMode -eq "offline") {
    Apply-Catalog $null
    if (-not $script:locked) { Show-Lock "Server is offline. This PC is locked." }
    return
  }
  $result = Invoke-No1 @{ action = "heartbeat"; stationCode = [string]$Config.stationCode; token = [string]$Config.token }
  if ($result.status -ne 200) { return }
  Apply-Catalog $result.body.catalog
  # Match Android TV: staff open/close from ERP is applied on heartbeat.
  if ($result.body.lock -eq $false) {
    if ($script:locked) {
      Hide-ForPlay "Playing. Balance: $($result.body.balance)"
    } else {
      $status.Text = "Playing. Balance: $($result.body.balance)"
    }
  } elseif (-not $script:locked) {
    Show-Lock "Session ended. This PC is locked."
  }
}

$loginButton.Add_Click({
  Select-No1Server
  Update-NetworkLabel
  if ($script:linkMode -eq "offline") {
    $status.Text = "No route to the ERP server. Stay locked."
    return
  }
  $result = Invoke-No1 @{
    action = "login"
    stationCode = [string]$Config.stationCode
    token = [string]$Config.token
    username = $userBox.Text.Trim()
    password = $passBox.Text
  }
  $passBox.Text = ""
  if ($result.status -eq 200 -and $result.body.lock -eq $false) {
    Apply-Catalog $result.body.catalog
    Hide-ForPlay "Playing. Balance: $($result.body.balance)"
    return
  }
  $errorText = $result.body.error
  if (-not $errorText) { $errorText = "Sign-in failed." }
  $status.Text = [string]$errorText
})

$logoutButton.Add_Click({
  if ($script:linkMode -ne "offline") {
    [void](Invoke-No1 @{ action = "logout"; stationCode = [string]$Config.stationCode; token = [string]$Config.token })
  }
  Show-Lock "This PC is locked."
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 15000
$timer.Add_Tick({ Send-Heartbeat })
$timer.Start()
Update-NetworkLabel
Apply-Catalog (Read-CatalogCache)
Send-Heartbeat
[void]$form.ShowDialog()
$timer.Stop()
