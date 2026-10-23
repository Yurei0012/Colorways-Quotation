param(
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$backend = Join-Path $projectRoot 'Colorways\backend'
$venv = Join-Path $backend '.venv'
$python = Join-Path $venv 'Scripts\python.exe'
$requirements = Join-Path $backend 'requirements.txt'
$envFile = Join-Path $backend '.env'
$appUrl = 'http://127.0.0.1:5000/'
$healthUrl = 'http://127.0.0.1:5000/index.html'

function Test-ColorwaysReady {
    try {
        $response = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop
        return $response.StatusCode -eq 200
    } catch {
        return $false
    }
}

if ($CheckOnly) {
    if (Test-ColorwaysReady) {
        Write-Output "Colorways is responding at $appUrl"
        exit 0
    }
    Write-Error "Colorways is not responding at $healthUrl"
    exit 1
}

if (-not (Test-Path -LiteralPath $backend)) {
    Write-Error "Backend folder not found beside this launcher: $backend"
    exit 1
}
if (-not (Test-Path -LiteralPath $envFile)) {
    Write-Error "Create $envFile with this computer's MySQL settings before launching. Do not share another computer's .env file."
    exit 1
}
if (-not (Test-Path -LiteralPath $python)) {
    $pythonLauncher = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($pythonLauncher) {
        & $pythonLauncher.Source -3 -m venv $venv
    } else {
        $pythonCommand = Get-Command python.exe -ErrorAction SilentlyContinue
        if (-not $pythonCommand) {
            Write-Error 'Python 3 is required. Install Python 3, then run this launcher again.'
            exit 1
        }
        & $pythonCommand.Source -m venv $venv
    }
    if ($LASTEXITCODE -ne 0) {
        Write-Error 'Could not create the backend virtual environment.'
        exit 1
    }
}

& $python -c 'import flask, pymysql, dotenv' 2>$null
if ($LASTEXITCODE -ne 0) {
    & $python -m pip install -r $requirements
    if ($LASTEXITCODE -ne 0) {
        Write-Error 'Could not install backend requirements from requirements.txt.'
        exit 1
    }
}

if (-not (Test-ColorwaysReady)) {
    Start-Process -FilePath $python -ArgumentList 'app.py' -WorkingDirectory $backend -WindowStyle Minimized

    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        Start-Sleep -Seconds 1
        if (Test-ColorwaysReady) {
            $ready = $true
            break
        }
    }

    if (-not $ready) {
        Write-Error "Colorways did not become ready. Check the minimized backend window and MySQL settings."
        exit 1
    }
}

Start-Process $appUrl
