$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$port = 6001

# Avoid duplicate launches if already running.
$listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
if ($listener) {
    exit 0
}

# Use node from PATH or NODE_EXE if provided
if ($env:NODE_EXE) {
    $nodeExe = $env:NODE_EXE
} else {
    $nodeExe = (Get-Command node -ErrorAction Stop).Source
}

$childScript = @"
Set-Location -LiteralPath '$repoRoot'
if (-not (Test-Path 'logs')) { New-Item -ItemType Directory -Path 'logs' | Out-Null }
& '$nodeExe' server.js *>> 'logs\\server.log'
"@

$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($childScript))
Start-Process -FilePath "powershell.exe" -WindowStyle Hidden -ArgumentList "-NoProfile -ExecutionPolicy Bypass -EncodedCommand $encoded" | Out-Null
