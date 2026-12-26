$root = $PSScriptRoot
$backendDir = Join-Path $root "backend"
$frontendDir = Join-Path $root "frontend"

Start-Process powershell.exe -WorkingDirectory $backendDir -ArgumentList @(
    "-NoExit",
    "-Command",
    "`$Host.UI.RawUI.WindowTitle = 'SylloKite Backend (8000)'; & '.\.venv\Scripts\python.exe' -m uvicorn app.main:app --reload --host localhost --port 8000 --no-access-log"
)

Start-Process powershell.exe -WorkingDirectory $frontendDir -ArgumentList @(
    "-NoExit",
    "-Command",
    "`$Host.UI.RawUI.WindowTitle = 'SylloKite Frontend (3000)'; npm.cmd run dev -- --hostname localhost --port 3000"
)

Write-Host "Da khoi dong Backend (8000) va Frontend (3000)!" -ForegroundColor Green
