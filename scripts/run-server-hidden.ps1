$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $repoRoot

if (-not (Test-Path "logs")) {
    New-Item -ItemType Directory -Path "logs" | Out-Null
}

# Use node from PATH or NODE_EXE if provided
if ($env:NODE_EXE) {
    $nodeExe = $env:NODE_EXE
} else {
    $nodeExe = (Get-Command node -ErrorAction Stop).Source
}
& $nodeExe server.js *>> "logs\server.log"
