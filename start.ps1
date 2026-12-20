param(
    [int]$Port = 8050,
    [switch]$SkipSetup,
    [switch]$SetupOnly
)

$ErrorActionPreference = 'Stop'
$backend = Join-Path $PSScriptRoot 'backend'
$frontend = Join-Path $PSScriptRoot 'frontend'
$python = Join-Path $backend '.venv\Scripts\python.exe'

if (-not $SkipSetup) {
    Push-Location $backend
    try {
        if (-not (Test-Path -LiteralPath $python)) {
            python -m venv .venv
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }
        Write-Host 'Checking Python dependencies...'
        & $python -m pip install --quiet --disable-pip-version-check -r requirements.txt
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        Write-Host 'Checking FinanceBench samples and tokenizers...'
        & $python -X utf8 -m app.library
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally { Pop-Location }

    Push-Location $frontend
    try {
        $modules = Join-Path $frontend 'node_modules\.package-lock.json'
        if (-not (Test-Path -LiteralPath $modules) -or
            (Get-Item -LiteralPath 'package-lock.json').LastWriteTimeUtc -gt (Get-Item -LiteralPath $modules).LastWriteTimeUtc) {
            npm ci --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally { Pop-Location }
}

if (-not $SetupOnly) {
    Push-Location $backend
    try {
        Write-Host "Open RAG Benchmark Lab at http://127.0.0.1:$Port"
        & $python -X utf8 -m uvicorn app.main:app --host 127.0.0.1 --port $Port --no-access-log
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    } finally { Pop-Location }
}
