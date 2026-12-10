# Installs the NSIS installer from release/ silently and launches the installed
# app with --smoke-test: it must open a window, render the UI and read the screen
# once. Used by CI and by the release workflow.
$ErrorActionPreference = 'Stop'
$installer = Get-ChildItem "$PSScriptRoot/../release" -Filter 'TFT-Master-Setup-*.exe' | Select-Object -First 1
if (-not $installer) { throw 'installer not found' }
Write-Host "Installing $($installer.FullName)"
$setup = Start-Process -FilePath $installer.FullName -ArgumentList '/S' -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "installer exited with $($setup.ExitCode)" }
$exe = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter 'TFT Master.exe' | Select-Object -First 1
if (-not $exe) { throw 'installed app not found' }
Write-Host "Launching $($exe.FullName) --smoke-test"
$app = Start-Process -FilePath $exe.FullName -ArgumentList '--smoke-test' -Wait -PassThru -RedirectStandardOutput smoke.log -RedirectStandardError smoke.err
Get-Content smoke.log, smoke.err -Encoding utf8
if ($app.ExitCode -ne 0) { throw "smoke test failed with exit code $($app.ExitCode)" }
Write-Host 'Installed app opened a window, rendered the UI and can read the screen'
