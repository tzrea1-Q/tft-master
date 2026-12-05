<#
  tft-probe.ps1 - SUPERSEDED by tft-validate.ps1. Read-only probe for local data written by the TFT client during a match.

  What it does (read-only):
    - Watches files under %LOCALAPPDATA%\TFT* (plus any -ExtraDirs) and records every change.
    - Copies each changed .json/.txt/.ini file into a snapshots folder (so per-round rewrites are preserved).
    - Every 30s queries https://127.0.0.1:2999/liveclientdata/allgamedata (official local API) to see if it exists.
  What it does NOT do:
    - It never opens, reads, or interacts with the game process. No injection, no memory access, no input.

  Usage (Windows PowerShell, before queueing for a match):
    powershell -ExecutionPolicy Bypass -File .\tft-probe.ps1
  Optional:
    powershell -ExecutionPolicy Bypass -File .\tft-probe.ps1 -ExtraDirs "D:\WeGameApps\..."
  Stop with Ctrl+C about 30 seconds after the match has fully ended.
  Output: a folder and a .zip on your Desktop named tft-probe-<timestamp>.
#>
param(
  [string]$OutDir = (Join-Path ([Environment]::GetFolderPath('Desktop')) ("tft-probe-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))),
  [string[]]$ExtraDirs = @(),
  [int]$IntervalSec = 2,
  [int]$PortProbeSec = 30,
  [int]$MaxCopyMB = 20
)

$ErrorActionPreference = 'SilentlyContinue'
$snapDir = Join-Path $OutDir 'snapshots'
New-Item -ItemType Directory -Force -Path $snapDir | Out-Null
$eventsCsv = Join-Path $OutDir 'events.csv'
'time,action,size,file' | Out-File $eventsCsv -Encoding utf8
$copyExt = @('.json', '.txt', '.ini')

function Log-Event($action, $size, $file) {
  $t = Get-Date -Format 'HH:mm:ss'
  "$t,$action,$size,`"$file`"" | Out-File $eventsCsv -Append -Encoding utf8
  Write-Host ("[{0}] {1,-14} {2,10}  {3}" -f $t, $action, $size, $file)
}

# ---- locate candidate directories ----
$roots = @()
$roots += Get-ChildItem $env:LOCALAPPDATA -Directory | Where-Object { $_.Name -match 'TFT' } | ForEach-Object { $_.FullName }
foreach ($d in $ExtraDirs) { if (Test-Path $d) { $roots += (Resolve-Path $d).Path } }
$roots = $roots | Select-Object -Unique

"OutDir: $OutDir" | Tee-Object -FilePath (Join-Path $OutDir 'info.txt')
"Windows: $([Environment]::OSVersion.VersionString)" | Out-File (Join-Path $OutDir 'info.txt') -Append
if (-not $roots) {
  Write-Host "WARNING: no directory matching 'TFT' found under $env:LOCALAPPDATA." -ForegroundColor Yellow
  Write-Host "The script will still probe port 2999. Re-run with -ExtraDirs <path> if you know where the client writes logs." -ForegroundColor Yellow
} else {
  "Watching:" | Out-File (Join-Path $OutDir 'info.txt') -Append
  $roots | ForEach-Object { "  $_" } | Tee-Object -FilePath (Join-Path $OutDir 'info.txt') -Append
}

function Get-WatchedFiles { foreach ($r in $roots) { Get-ChildItem $r -Recurse -File } }

# ---- baseline inventory ----
$seen = @{}
$inv = Get-WatchedFiles
$inv | Select-Object FullName, Length, LastWriteTime | Export-Csv (Join-Path $OutDir 'inventory-before.csv') -NoTypeInformation -Encoding utf8
foreach ($f in $inv) { $seen[$f.FullName] = $f.LastWriteTimeUtc.Ticks }
$changed = @{}

$hasCurl = [bool](Get-Command curl.exe)
$nextProbe = Get-Date
$portHits = 0

Write-Host ""
Write-Host "Probe running. Play a full match, then press Ctrl+C ~30s after it ends." -ForegroundColor Green
Write-Host ""

try {
  while ($true) {
    foreach ($f in Get-WatchedFiles) {
      $key = $f.FullName
      $ticks = $f.LastWriteTimeUtc.Ticks
      $action = $null
      if (-not $seen.ContainsKey($key)) { $action = 'created' }
      elseif ($seen[$key] -ne $ticks) { $action = 'modified' }
      if ($action) {
        $seen[$key] = $ticks
        $changed[$key] = $true
        Log-Event $action $f.Length $key
        if ($copyExt -contains $f.Extension.ToLower() -and $f.Length -le ($MaxCopyMB * 1MB)) {
          $dest = Join-Path $snapDir ((Get-Date -Format 'HHmmss') + '_' + $f.Name)
          Copy-Item -LiteralPath $key -Destination $dest
        }
      }
    }

    if ((Get-Date) -ge $nextProbe) {
      $nextProbe = (Get-Date).AddSeconds($PortProbeSec)
      if ($hasCurl) {
        $resp = & curl.exe -k -s -m 2 'https://127.0.0.1:2999/liveclientdata/allgamedata'
        if ($LASTEXITCODE -eq 0 -and $resp) {
          $portHits++
          $p = Join-Path $OutDir ('port2999_' + (Get-Date -Format 'HHmmss') + '.json')
          $resp | Out-File $p -Encoding utf8
          Log-Event 'port2999-ok' ($resp.Length) $p
        } else {
          Log-Event 'port2999-none' 0 '127.0.0.1:2999'
        }
      }
    }

    Start-Sleep -Seconds $IntervalSec
  }
}
finally {
  Write-Host ""
  Write-Host "Stopping... collecting final copies." -ForegroundColor Green
  $finalDir = Join-Path $OutDir 'final'
  New-Item -ItemType Directory -Force -Path $finalDir | Out-Null
  foreach ($k in $changed.Keys) {
    # only game logs and stats; never the embedded browser profile (cookies, login data) under the same folder
    if ((Split-Path $k -Leaf) -notmatch '^(TFT.*\.log|TFTEoGStats\.json)$') { continue }
    $fi = Get-Item -LiteralPath $k
    if ($fi -and $fi.Length -le ($MaxCopyMB * 1MB)) { Copy-Item -LiteralPath $k -Destination (Join-Path $finalDir $fi.Name) -Force }
  }
  Get-WatchedFiles | Select-Object FullName, Length, LastWriteTime | Export-Csv (Join-Path $OutDir 'inventory-after.csv') -NoTypeInformation -Encoding utf8
  "Changed files: $($changed.Count); port 2999 hits: $portHits" | Tee-Object -FilePath (Join-Path $OutDir 'info.txt') -Append
  $zip = "$OutDir.zip"
  Compress-Archive -Path (Join-Path $OutDir '*') -DestinationPath $zip -Force
  Write-Host "Done. Result: $zip" -ForegroundColor Green
}
