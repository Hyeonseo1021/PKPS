# PKPS launcher: databases -> backend deps & tests -> frontend checks -> backend + Electron.
# -Quick skips installs, tests and the build (run-app.bat) for everyday use.
# Logs go to .\logs so each step can be checked afterwards.
param([switch]$Quick)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$logs = Join-Path $root 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null
Start-Transcript -Path (Join-Path $logs 'start-dev.log') -Force | Out-Null

Write-Host '== 1/5 Docker (Neo4j)'
$dockerReady = $false
# Start Docker Desktop if it is installed but not running, so one double-click is enough.
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    $dockerApp = Join-Path $Env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
    if (Test-Path $dockerApp) {
        Write-Host 'Starting Docker Desktop...'
        Start-Process $dockerApp
    }
}
for ($i = 0; $i -lt 60; $i++) {
    docker info *> $null
    if ($LASTEXITCODE -eq 0) { $dockerReady = $true; break }
    Start-Sleep -Seconds 3
}
if (-not $dockerReady) { Write-Host 'Docker Desktop is not running. Start it and run this again.' }
Set-Location $root
docker compose up -d --remove-orphans 2>&1 | Out-String | Write-Host

# Pin the Neo4j image to the version that already holds the data, once. Without a pin,
# "latest" could jump to a new major version that cannot open the existing database.
$envFile = Join-Path $root '.env'
if ($dockerReady -and -not (Select-String -Path $envFile -Pattern '^NEO4J_VERSION=' -Quiet)) {
    $version = (docker exec cosmos_neo4j neo4j --version 2>$null | Select-Object -Last 1)
    if ($version) { $version = ($version -replace '^neo4j\s+', '').Trim() }
    if ($version -match '^\d+\.\d+(\.\d+)?$') {
        $raw = Get-Content -Path $envFile -Raw
        $lead = if ($raw -and -not $raw.EndsWith("`n")) { "`r`n" } else { '' }
        Add-Content -Path $envFile -Value "${lead}NEO4J_VERSION=$version"
        Write-Host "Pinned Neo4j to $version in .env"
    } else {
        Write-Host 'Could not read the Neo4j version; still using neo4j:latest.'
    }
}

# Start the LM Studio server too when its command-line tool is installed (LM Studio 0.3+ ships "lms").
try { Invoke-RestMethod http://127.0.0.1:1234/v1/models -TimeoutSec 2 | Out-Null; $lmReady = $true } catch { $lmReady = $false }
if (-not $lmReady) {
    $lms = Join-Path $Env:USERPROFILE '.lmstudio\bin\lms.exe'
    if (Test-Path $lms) {
        Write-Host 'Starting the LM Studio server...'
        & $lms server start 2>&1 | Out-String | Write-Host
    } else {
        Write-Host 'LM Studio server is not running. Open LM Studio and start the server for AI features.'
    }
}

# PKPS's own copy of the model, when backend/.env asks for it (LM_MODEL_NAME=pkps), so other programs
# using the same model can't fill its context. On the CPU, because they usually fill the GPU memory.
$lms = Join-Path $Env:USERPROFILE '.lmstudio\bin\lms.exe'
if ((Test-Path $lms) -and (Select-String -Path (Join-Path $root 'backend\.env') -Pattern '^LM_MODEL_NAME=["'']?pkps["'']?\s*(#.*)?$' -Quiet)) {
    $loaded = $false
    try { $loaded = @((& $lms ps --json 2>$null | Out-String | ConvertFrom-Json) | ForEach-Object { $_.identifier }) -contains 'pkps' } catch { }
    if ($loaded) {
        Write-Host 'PKPS_MODEL=already loaded'
    } else {
        Write-Host 'Loading the PKPS model...'
        $loadOutput = & $lms load google/gemma-4-e2b --identifier pkps --context-length 8192 --parallel 1 --gpu off -y 2>&1 | Out-String
        Write-Host "PKPS_MODEL_EXIT=$LASTEXITCODE"
        if ($LASTEXITCODE -ne 0) {
            # Keep the last lines (the progress bar comes first), so the log says why.
            Write-Host (($loadOutput -split "`n" | Where-Object { $_.Trim() } | Select-Object -Last 3) -join "`n")
            Write-Host 'The PKPS model did not load, so AI features will fail. Check that google/gemma-4-e2b is downloaded in LM Studio.'
        }
    }
}

# Everyday start while PKPS is already open (a second double-click, or a click on the review
# reminder): leave the running app and anything being written in it alone.
if ($Quick) {
    $appOpen = @(Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root\frontend\*" }).Count -gt 0
    $backendUp = $false
    try { Invoke-RestMethod http://127.0.0.1:8001/health -TimeoutSec 2 | Out-Null; $backendUp = $true } catch { }
    if ($appOpen -and $backendUp) {
        Write-Host 'PKPS is already running. To restart it with new code, use start-dev.bat.'
        Write-Host 'DONE'
        Stop-Transcript | Out-Null
        exit 0
    }
}

# Packages added by an update (git pull): installed when the package lists are newer than the last install.
$requirements = Join-Path $root 'backend\requirements.txt'
$pipStamp = Join-Path $root 'backend\.venv\.pkps-requirements'
$lock = Join-Path $root 'frontend\package-lock.json'
$npmStamp = Join-Path $root 'frontend\node_modules\.package-lock.json'
$pipStale = -not (Test-Path $pipStamp) -or (Get-Item $requirements).LastWriteTime -gt (Get-Item $pipStamp).LastWriteTime
$npmStale = -not (Test-Path $npmStamp) -or (Get-Item $lock).LastWriteTime -gt (Get-Item $npmStamp).LastWriteTime

if ($Quick -and -not (Test-Path $pipStamp)) {
    # First run with this check: what is installed counts as current.
    Set-Content -Path $pipStamp -Value (Get-Date -Format o)
} elseif ($Quick -and $pipStale) {
    Write-Host 'Backend packages changed: installing...'
    Set-Location (Join-Path $root 'backend')
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt 2>&1 | Out-String | Write-Host
    if ($LASTEXITCODE -eq 0) { Set-Content -Path $pipStamp -Value (Get-Date -Format o) }
}
if ($Quick -and $npmStale) {
    Write-Host 'Frontend packages changed: installing...'
    Set-Location (Join-Path $root 'frontend')
    npm install 2>&1 | Out-String | Write-Host
}

if (-not $Quick) {
    Write-Host '== 2/5 Backend packages'
    Set-Location (Join-Path $root 'backend')
    .\.venv\Scripts\python.exe -m pip install -r requirements.txt 2>&1 | Out-String | Write-Host
    if ($LASTEXITCODE -eq 0) { Set-Content -Path $pipStamp -Value (Get-Date -Format o) }

    Write-Host '== 3/5 Backend tests'
    $env:PYTHONIOENCODING = 'utf-8'
    .\.venv\Scripts\python.exe -m unittest discover -s tests -p 'test_*.py' 2>&1 | Out-String | Write-Host
    Write-Host "BACKEND_TESTS_EXIT=$LASTEXITCODE"

    Write-Host '== 4/5 Frontend tests and build'
    Set-Location (Join-Path $root 'frontend')
    if ($npmStale) { npm install 2>&1 | Out-String | Write-Host }
    node --test tests/*.test.mjs 2>&1 | Out-String | Write-Host
    Write-Host "FRONTEND_TESTS_EXIT=$LASTEXITCODE"
    npm run build 2>&1 | Out-String | Write-Host
    Write-Host "FRONTEND_BUILD_EXIT=$LASTEXITCODE"
    npm run lint 2>&1 | Out-String | Write-Host
    Write-Host "FRONTEND_LINT_EXIT=$LASTEXITCODE"
}

Write-Host '== 5/5 Starting backend and app'
# Stop an older PKPS backend / Vite server / app window still running, so the new code is what runs.
foreach ($port in 8001, 5173) {
    Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
        $proc = Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue
        if ($proc -and $proc.ProcessName -in 'python', 'node') {
            Write-Host "Stopping old $($proc.ProcessName) (PID $($proc.Id)) on port $port"
            Stop-Process -Id $proc.Id -Force
        }
    }
}
Get-Process electron -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$root\frontend\*" } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2
$backendCmd = "Set-Location '$root\backend'; `$env:PYTHONIOENCODING='utf-8'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001 *>&1 | Tee-Object -FilePath '$logs\backend.log'"
Start-Process powershell -ArgumentList '-NoExit', '-NoProfile', '-Command', $backendCmd
$healthy = $false
for ($i = 0; $i -lt 30; $i++) {
    try { Invoke-RestMethod http://127.0.0.1:8001/health -TimeoutSec 2 | Out-Null; $healthy = $true; break } catch { Start-Sleep -Seconds 2 }
}
if ($healthy) { Write-Host 'BACKEND_HEALTH=ok' } else { Write-Host 'BACKEND_HEALTH=failed (see the backend window or logs\backend.log; port 8001 may be in use by another program)' }
$frontendCmd = "Set-Location '$root\frontend'; npm run dev -- --host 127.0.0.1 *>&1 | Tee-Object -FilePath '$logs\frontend.log'"
Start-Process powershell -ArgumentList '-NoExit', '-NoProfile', '-Command', $frontendCmd

Write-Host 'DONE'
Stop-Transcript | Out-Null
