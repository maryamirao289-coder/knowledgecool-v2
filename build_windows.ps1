$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    $python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
    if (-not (Test-Path -LiteralPath $python)) { throw "Create .venv and install requirements.txt first" }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "UI build failed" }
    & $python -m PyInstaller --noconfirm --onefile --windowed --icon assets\knowledge_base.ico --add-data "assets\knowledge_base.ico;assets" --add-data "ui-dist;ui-dist" --name knowledge_base knowledge_base.py
    if ($LASTEXITCODE -ne 0) { throw "Packaging failed" }
    $test = Start-Process -FilePath ".\dist\knowledge_base.exe" -ArgumentList '--ui-self-test' -PassThru -WindowStyle Hidden
    if (-not $test.WaitForExit(45000) -or $test.ExitCode -ne 0) { throw "EXE self-test failed" }
    $appExeName = -join [char[]](0x77e5,0x8bc6,0x5e93,0x2e,0x65,0x78,0x65)
    Copy-Item -LiteralPath ".\dist\knowledge_base.exe" -Destination $appExeName -Force
    Write-Output "Built $appExeName"
} finally { Pop-Location }
