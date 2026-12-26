# SPDX-License-Identifier: GPL-3.0-or-later
# Stages a self-contained Windows x64 Shelfworn for Orca plugin directory
# directly from the repository root (zero copied upstream sources).
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$OutputRoot,
    [string]$DotNetExe = 'dotnet',
    [string]$NuGetCache = (Join-Path $HOME '.nuget/packages'),
    [string]$PackageSource = 'https://api.nuget.org/v3/index.json',
    [switch]$SkipSampleFixture
)
$ErrorActionPreference = 'Stop'
$orcaDir = $PSScriptRoot
$repoRoot = Split-Path -Parent $orcaDir

$output = [IO.Path]::GetFullPath($OutputRoot)
$repoPrefix = [IO.Path]::GetFullPath($repoRoot).TrimEnd('\', '/') + [IO.Path]::DirectorySeparatorChar
if ($output -eq $repoRoot -or $output.StartsWith($repoPrefix, [StringComparison]::OrdinalIgnoreCase) -or
    (Test-Path -LiteralPath $output)) {
    throw 'OutputRoot must be fresh and outside the repository directory.'
}

$sdkCmd = Get-Command $DotNetExe -ErrorAction Stop
$sdk = $sdkCmd.Source
$cache = [IO.Path]::GetFullPath($NuGetCache)
$feed = if ($PackageSource -match '^https?://') { $PackageSource } else { (Resolve-Path -LiteralPath $PackageSource).Path }

function Assert-RegularFile([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Expected a regular file: $Path"
    }
}

$plugin = Join-Path $output 'plugin'
$runtime = Join-Path $plugin 'bin/win-x64'
$panelOut = Join-Path $plugin 'panel'
$workerOut = Join-Path $plugin 'worker'
$noticesOut = Join-Path $plugin 'notices'
New-Item -ItemType Directory -Path $runtime, $workerOut, $panelOut, $noticesOut | Out-Null

# 1. Build all 4 panel bundles, stage models/fonts, and bundle worker/main.mjs directly from src/ and server/library/.
& node "$orcaDir/build.mjs" --worker-out "$workerOut/main.mjs"
if ($LASTEXITCODE) { throw "orca/build.mjs failed with exit code $LASTEXITCODE." }

# 2. Copy panel runtime files and staged assets into plugin/panel/.
$panelRoot = Join-Path $orcaDir 'panel'
$panelFiles = @(
    'now-playing.html', 'now-playing.css', 'panel.js',
    'local.html', 'local.css', 'local.js',
    'feeder-worker.js', 'reel-worklet.js', 'LICENSES.md',
    'assets/case.glb', 'assets/double.glb'
)
foreach ($font in Get-ChildItem -LiteralPath "$panelRoot/assets/font" -File -Force) {
    if ($font.Name -cmatch '\.(?:woff2|txt)$') {
        $panelFiles += "assets/font/$($font.Name)"
    }
}
foreach ($rel in $panelFiles) {
    $from = Join-Path $panelRoot $rel
    Assert-RegularFile $from
    $to = Join-Path $panelOut $rel
    New-Item -ItemType Directory -Path (Split-Path -Parent $to) -Force | Out-Null
    Copy-Item -LiteralPath $from -Destination $to
}

# 3. Generate deterministic synthetic sample album for first-run experience (not tracked in git).
if (-not $SkipSampleFixture) {
    & node "$orcaDir/tools/make-fixture.mjs" "$plugin/fixtures/synthetic-album" --sample | Out-Null
    if ($LASTEXITCODE) { throw "Sample fixture generation failed with exit code $LASTEXITCODE." }
}

# 4. Publish Windows x64 WinRT SMTC helper and stage notices.
$published = Join-Path $output 'build/published'
& $sdk publish "$orcaDir/native/Shelfworn.Media.csproj" --configuration Release --artifacts-path "$output/build" `
    --output $published --packages $cache --source $feed --disable-build-servers -p:NuGetAudit=false
if ($LASTEXITCODE) { throw "Native publish failed with exit code $LASTEXITCODE." }
foreach ($item in Get-ChildItem -LiteralPath $published -Force) {
    Assert-RegularFile $item.FullName
    if ($item.Name -eq 'createdump.exe') { continue }
    if ($item.Name -eq 'Shelfworn.Media.exe' -or $item.Name -cmatch '\.(?:dll|deps\.json|runtimeconfig\.json)$') {
        Copy-Item -LiteralPath $item.FullName -Destination $runtime
    } else {
        throw "Unexpected publish output $($item.Name)."
    }
}

Copy-Item -LiteralPath "$orcaDir/orca-plugin.json", "$orcaDir/NOTICE.md" -Destination $plugin
Copy-Item -LiteralPath "$repoRoot/LICENSE" -Destination "$plugin/LICENSE"
Copy-Item -LiteralPath "$repoRoot/licenses/fsr1.txt" -Destination "$noticesOut/fsr1-LICENSE.txt"
Copy-Item -LiteralPath "$repoRoot/licenses/alac.txt" -Destination "$noticesOut/alac-LICENSE.txt"

$assetsFile = Get-ChildItem -LiteralPath "$output/build/obj/Shelfworn.Media" -Filter 'project.assets.json' -Recurse -File |
    Select-Object -First 1
$assets = Get-Content -LiteralPath $assetsFile.FullName -Raw | ConvertFrom-Json
$downloads = $assets.project.frameworks.PSObject.Properties.Value.downloadDependencies
$runtimeVersion = ($downloads | Where-Object name -EQ 'Microsoft.NETCore.App.Runtime.win-x64').version.Trim('[', ']').Split(',')[0].Trim()
$sdkVersion = ($downloads | Where-Object name -EQ 'Microsoft.Windows.SDK.NET.Ref').version.Trim('[', ']').Split(',')[0].Trim()
$runtimeNotice = Join-Path $cache "microsoft.netcore.app.runtime.win-x64/$runtimeVersion"
$windowsSdk = Join-Path $cache "microsoft.windows.sdk.net.ref/$sdkVersion/microsoft.windows.sdk.net.ref.nuspec"
Copy-Item -LiteralPath "$runtimeNotice/LICENSE.TXT" -Destination "$noticesOut/dotnet-LICENSE.txt"
Copy-Item -LiteralPath "$runtimeNotice/THIRD-PARTY-NOTICES.TXT" -Destination "$noticesOut/dotnet-THIRD-PARTY-NOTICES.txt"
Copy-Item -LiteralPath $windowsSdk -Destination "$noticesOut/windows-sdk.nuspec"

# 5. Pin SHA-256 build identity for every executable/runtime file in bin/win-x64/.
function Get-Sha256Hex([string]$Path) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $stream = [IO.File]::OpenRead($Path)
        try {
            return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '').ToLowerInvariant()
        } finally {
            $stream.Dispose()
        }
    } finally {
        $sha.Dispose()
    }
}

$identity = [ordered]@{}
foreach ($item in Get-ChildItem -LiteralPath $runtime -Force | Sort-Object Name) {
    Assert-RegularFile $item.FullName
    if ($item.Name -cnotmatch '^[a-zA-Z0-9_.-]+\.(?:exe|dll|deps\.json|runtimeconfig\.json)$') {
        throw "Unexpected publish output $($item.Name)."
    }
    $identity[$item.Name] = Get-Sha256Hex $item.FullName
}
if (-not $identity.Contains('Shelfworn.Media.exe')) { throw 'The fixed helper executable is missing.' }
$json = ConvertTo-Json -InputObject $identity -Depth 3
[IO.File]::WriteAllText("$workerOut/build-identity.mjs", "export default Object.freeze($json)`n")
Get-Item -LiteralPath "$plugin/orca-plugin.json" | Select-Object -ExpandProperty FullName
