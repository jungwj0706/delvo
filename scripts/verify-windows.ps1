$ErrorActionPreference = 'Stop'

if ($env:OS -ne 'Windows_NT') {
    throw 'Run this script on Windows with Node.js, Rust, C++ Build Tools, and WebView2.'
}

Push-Location (Join-Path $PSScriptRoot '..')
try {
    $metadata = cargo metadata --manifest-path src-tauri/Cargo.toml --no-deps --locked --format-version 1
    if ($LASTEXITCODE -ne 0) { throw 'Could not find the DELVO build directory.' }
    $targetDirectory = ($metadata | ConvertFrom-Json).target_directory

    npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the frontend dependencies.' }

    npm.cmd run tauri build -- --bundles nsis -- --locked
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the DELVO installer.' }

    cargo test --locked --manifest-path src-tauri/Cargo.toml
    if ($LASTEXITCODE -ne 0) { throw 'The Rust tests failed.' }

    $releaseDirectory = Join-Path $targetDirectory 'release'
    $installerDirectory = Join-Path $releaseDirectory 'bundle/nsis'
    $installers = @(Get-ChildItem -LiteralPath $installerDirectory -Filter '*-setup.exe' -File)
    if ($installers.Count -eq 0) { throw 'The Windows installer was not generated.' }

    $executable = Join-Path $releaseDirectory 'delvo.exe'
    $app = Start-Process -FilePath $executable -PassThru
    try {
        $timer = [System.Diagnostics.Stopwatch]::StartNew()
        do {
            Start-Sleep -Milliseconds 250
            $app.Refresh()
            if ($app.HasExited) { throw "DELVO closed during startup. Exit code $($app.ExitCode)." }
            $windowReady = $app.MainWindowHandle -ne [IntPtr]::Zero -and $app.MainWindowTitle -eq 'DELVO' -and $app.Responding
        } until ($windowReady -or $timer.Elapsed.TotalSeconds -ge 30)
        if (-not $windowReady) { throw 'The DELVO window did not become ready within 30 seconds.' }
    } finally {
        if (-not $app.HasExited) {
            if (-not $app.CloseMainWindow() -or -not $app.WaitForExit(5000)) {
                $app.Kill()
            }
        }
        $app.Dispose()
    }

    Write-Output 'DELVO startup check passed. Windows installer:'
    $installers.FullName
} finally {
    Pop-Location
}
