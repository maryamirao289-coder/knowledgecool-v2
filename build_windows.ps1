$ErrorActionPreference = "Stop"
Push-Location $PSScriptRoot
try {
    $python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
    if (-not (Test-Path -LiteralPath $python)) { throw "Create .venv and install requirements.txt first" }
    & $python -X utf8 .\tools\version_info.py
    if ($LASTEXITCODE -ne 0) { throw "Could not generate Windows metadata" }
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw "UI build failed" }
    $sampleList = & $python -c "from core.examples import NOTES, FOLDER; import json; print(json.dumps(['examples/'+FOLDER+'/'+name for name in NOTES]))"
    if ($LASTEXITCODE -ne 0) { throw "Could not list the sample files" }
    $sampleArgs = @()
    foreach ($note in ($sampleList | ConvertFrom-Json)) {
        $sampleArgs += @("--add-data", ($note + ";" + (Split-Path -Path $note -Parent)))
    }
    & $python -m PyInstaller --noconfirm --onefile --windowed --version-file build\version.txt --icon assets\knowledge_base.ico --add-data "assets\knowledge_base.ico;assets" --add-data "ui-dist;ui-dist" @sampleArgs --name knowledge_base knowledge_base.py
    if ($LASTEXITCODE -ne 0) { throw "Packaging failed" }
    $version = (Get-Content -Raw -LiteralPath ".\package.json" | ConvertFrom-Json).version
    $binary = Get-Item -LiteralPath ".\dist\knowledge_base.exe"
    if ($binary.VersionInfo.ProductVersion -ne $version) { throw "Unexpected EXE version" }
    $test = Start-Process -FilePath ".\dist\knowledge_base.exe" -ArgumentList '--ui-self-test' -PassThru -WindowStyle Hidden
    # WebView2 subprocesses can retain file handles after closing the UI.
    if (-not $test.WaitForExit(180000) -or $test.ExitCode -ne 0) { throw "EXE self-test failed" }
    $appExeName = -join [char[]](0x77e5,0x8bc6,0x5e93,0x2e,0x65,0x78,0x65)
    $destination = Join-Path $PSScriptRoot $appExeName
    $stage = Join-Path $PSScriptRoot ("candidate-" + [guid]::NewGuid().ToString("N") + ".tmp")
    try {
        [IO.File]::Copy($binary.FullName, $stage)
        if ((Get-FileHash -LiteralPath $stage).Hash -ne (Get-FileHash -LiteralPath $binary.FullName).Hash) { throw "Staging failed" }
        if (Test-Path -LiteralPath $destination) {
            $previous = (Get-FileHash -LiteralPath $destination).Hash.Substring(0,12)
            $backup = Join-Path $PSScriptRoot ("build\previous-" + $previous + ".exe")
            [IO.File]::Replace($stage, $destination, $backup)
        } else {
            [IO.File]::Move($stage, $destination)
        }
    } finally {
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Force }
    }
    Write-Output "Built $appExeName v$version"
} finally { Pop-Location }
