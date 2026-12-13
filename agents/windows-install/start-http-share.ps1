$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8080
$prefix = "http://+:$port/"

try { netsh http add urlacl url=$prefix user=Everyone > $null 2>&1 } catch {}
try {
  if (-not (Get-NetFirewallRule -DisplayName "NO1 Install HTTP" -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName "NO1 Install HTTP" -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow | Out-Null
  }
} catch {}

# Stop previous listener on same prefix if any leftover process
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
  Where-Object { $_.CommandLine -match 'start-http-share' -and $_.ProcessId -ne $PID } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
try {
  $listener.Start()
} catch {
  Write-Host "Bind failed: $($_.Exception.Message)"
  Write-Host "Trying http://127.0.0.1:$port/ ..."
  $listener = New-Object System.Net.HttpListener
  $listener.Prefixes.Add("http://127.0.0.1:$port/")
  $listener.Start()
}

Write-Host "NO1 HTTP share: http://10.10.10.5:$port/"
Write-Host "Serving: $root"

function Get-ContentType([string]$path) {
  switch -Regex ([IO.Path]::GetExtension($path).ToLowerInvariant()) {
    '\.exe' { "application/octet-stream"; break }
    '\.dll' { "application/octet-stream"; break }
    '\.zip' { "application/zip"; break }
    '\.json' { "application/json"; break }
    '\.bat' { "application/octet-stream"; break }
    '\.ps1' { "text/plain; charset=utf-8"; break }
    '\.htm|\.html' { "text/html; charset=utf-8"; break }
    default { "application/octet-stream" }
  }
}

while ($listener.IsListening) {
  $ctx = $null
  try { $ctx = $listener.GetContext() } catch { break }
  $req = $ctx.Request
  $res = $ctx.Response
  try {
    $rel = [Uri]::UnescapeDataString(($req.Url.AbsolutePath).TrimStart('/'))
    if ($rel.Contains('?')) { $rel = $rel.Split('?')[0] }
    if ($rel.Contains('..')) { throw "bad path" }

    if ([string]::IsNullOrWhiteSpace($rel) -or $rel -eq "/") {
      $index = Join-Path $root "index.html"
      $bytes = [IO.File]::ReadAllBytes($index)
      $res.ContentType = "text/html; charset=utf-8"
      $res.Headers.Add("Cache-Control", "no-store")
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
      $fullRoot = [IO.Path]::GetFullPath($root).TrimEnd('\') + '\'
      $fullPath = [IO.Path]::GetFullPath((Join-Path $root $rel))
      if (-not $fullPath.StartsWith($fullRoot, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $fullPath -PathType Leaf)) {
        $res.StatusCode = 404
        $msg = [Text.Encoding]::UTF8.GetBytes("not found: $rel")
        $res.OutputStream.Write($msg, 0, $msg.Length)
      } else {
        $bytes = [IO.File]::ReadAllBytes($fullPath)
        $res.StatusCode = 200
        $res.ContentType = Get-ContentType $fullPath
        $res.ContentLength64 = $bytes.LongLength
        $res.Headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
        $name = [IO.Path]::GetFileName($fullPath)
        $res.Headers["Content-Disposition"] = "attachment; filename=`"$name`""
        if ($req.HttpMethod -ne "HEAD") {
          $res.OutputStream.Write($bytes, 0, $bytes.Length)
        }
      }
    }
  } catch {
    try {
      $res.StatusCode = 500
      $msg = [Text.Encoding]::UTF8.GetBytes("error: $($_.Exception.Message)")
      $res.OutputStream.Write($msg, 0, $msg.Length)
    } catch {}
  } finally {
    try { $res.OutputStream.Close() } catch {}
  }
}
