# Never run this against a person's installation: it removes the installed program afterwards.
param([Parameter(Mandatory)] [string] $Installer, [Parameter(Mandatory)] [string] $Published, [ValidateSet('0.1.0', '0.2.0', '0.3.0', '0.3.2', '0.5.0', '0.5.1', '0.5.2')] [string] $From = '0.1.0')
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or -not $env:RUNNER_TEMP) { throw 'Only for a disposable GitHub Actions runner' }
$data = Join-Path $env:LOCALAPPDATA 'Shelfworn'
function Entries { @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Shelfworn*' }) }
function Assert-That($condition, $message) { if (-not $condition) { throw $message }; Write-Host "ok $message" }
# The uninstaller goes on by itself. Of a file that Windows is deleting, Test-Path throws 'Access is denied': it is not gone yet.
function Test-There($path) { try { Test-Path $path } catch [System.UnauthorizedAccessException] { $true } }
Assert-That (-not (Test-Path $data) -and @(Entries).Count -eq 0) 'the runner starts without Shelfworn or its data'
$old = Join-Path $env:RUNNER_TEMP "Shelfworn-$From-Setup.exe"
Copy-Item $Published $old
$expected = (Get-Content (Join-Path $PSScriptRoot 'published.json') -Raw | ConvertFrom-Json)."v$From".sha256
if ($From -eq '0.1.0') {
  $check = 'tools/upgrade-check.mjs'
  $phases = @('after', 'yes', 'mouse', 'offline', 'missing')
  $song = 'Album\track.flac'
} else {
  $check = 'tools/upgrade-scratch.mjs'
  $phases = @('after')
  $song = 'Album\01 First.wav'
}
Assert-That ((Get-FileHash $old -Algorithm SHA256).Hash -eq $expected) "the published $From installer has the pinned SHA-256"
function Install($path) {
  $p = Start-Process $path '/S' -Wait -PassThru
  Assert-That ($p.ExitCode -eq 0) "installer succeeded: $path"
  $entries = @(Entries)
  Assert-That ($entries.Count -eq 1) 'exactly one uninstall entry exists'
  return $entries[0]
}
$entry = Install $old
$uninstaller = $entry.UninstallString -replace '^"([^"]+)".*$', '$1'
$folder = Split-Path $uninstaller
$program = Join-Path $folder 'Shelfworn.exe'
Assert-That (Test-Path $program) "$From program exists"
node $check $program before $From
if ($LASTEXITCODE -ne 0) { throw "Could not prepare the library in $From" }
$settingsHash = (Get-FileHash (Join-Path $data 'settings.json')).Hash
$libraryHash = (Get-FileHash (Join-Path $data 'library.json')).Hash
$entry = Install $Installer
$newUninstaller = $entry.UninstallString -replace '^"([^"]+)".*$', '$1'
Assert-That ($newUninstaller -eq $uninstaller) 'the upgrade uses the same installation'
Assert-That ((Get-FileHash (Join-Path $data 'settings.json')).Hash -eq $settingsHash) 'settings survive installation unchanged'
Assert-That ((Get-FileHash (Join-Path $data 'library.json')).Hash -eq $libraryHash) 'library survives installation unchanged'
foreach ($phase in $phases) {
  node $check $program $phase
  if ($LASTEXITCODE -ne 0) { throw "Upgrade from $From failed during $phase verification" }
}
$p = Start-Process $newUninstaller '/S' -PassThru -Wait
Assert-That ($p.ExitCode -eq 0) 'silent uninstall succeeds'
for ($i = 0; $i -lt 120 -and ((Test-There $program) -or @(Entries).Count); $i++) { Start-Sleep -Milliseconds 500 }
Assert-That (-not (Test-There $program) -and @(Entries).Count -eq 0) 'the installation and uninstall entry are gone'
Assert-That (Test-Path (Join-Path $data 'settings.json')) 'silent uninstall retains user settings'
Assert-That (Test-Path (Join-Path $data 'library.json')) 'silent uninstall retains the library'
Assert-That (Test-Path (Join-Path $env:RUNNER_TEMP "shelfworn-upgrade-music\$song")) 'music is untouched'
