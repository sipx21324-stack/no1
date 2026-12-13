param(
  [string]$Target = "C:\NO1",
  [string]$Server = "http://10.10.10.5:8080"
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
New-Item -ItemType Directory -Force -Path $Target | Out-Null
$files = @(
  @{ Name = "No1Launcher.exe"; Min = 20000 },
  @{ Name = "No1Launcher.dll"; Min = 20000 },
  @{ Name = "No1Launcher.deps.json"; Min = 50 },
  @{ Name = "No1Launcher.runtimeconfig.json"; Min = 50 }
)
foreach ($f in $files) {
  $out = Join-Path $Target $f.Name
  $tmp = "$out.new"
  $url = "$Server/$($f.Name)?t=$([DateTime]::UtcNow.Ticks)"
  Write-Host "GET $url"
  Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing
  $len = (Get-Item $tmp).Length
  if ($len -lt $f.Min) { throw "bad download $($f.Name) size=$len" }
  Move-Item $tmp $out -Force
  Write-Host "OK $($f.Name) $len"
}
