# -Root: what Shelfworn knows. -Pages: the pages it unpacked for a while, which are only its own.
param([string] $Root, [string] $Pages)

# Only ordinary directories can be traversed. In particular, do not enumerate a junction.
function Is-OrdinaryDirectory([string] $Path) {
    try {
        $attributes = [IO.File]::GetAttributes($Path)
        return (($attributes -band [IO.FileAttributes]::Directory) -ne 0) -and
               (($attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0)
    } catch { return $false }
}

$suffix = '(?:\.(?:[0-9a-f]{12}\.new|[12]\.backup|\d+\.[0-9a-f]{8}\.backup))?'
function Remove-OwnedFiles([string] $Path, [string] $Pattern) {
    if (-not (Is-OrdinaryDirectory $Path)) { return }
    try {
        foreach ($entry in [IO.Directory]::EnumerateFileSystemEntries($Path)) {
            $name = [IO.Path]::GetFileName($entry)
            if ($name -cnotmatch $Pattern) { continue }
            $attributes = [IO.File]::GetAttributes($entry)
            if (($attributes -band ([IO.FileAttributes]::Directory -bor [IO.FileAttributes]::ReparsePoint)) -ne 0) { continue }
            Remove-Item -LiteralPath $entry -Force -ErrorAction Stop
        }
    } catch { return }
}

function Remove-ProfileDirectory([string] $Path) {
    if (-not (Is-OrdinaryDirectory $Path)) { return }
    try {
        foreach ($entry in [IO.Directory]::EnumerateFileSystemEntries($Path)) {
            try {
                $attributes = [IO.File]::GetAttributes($entry)
                if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { continue }
                if (($attributes -band [IO.FileAttributes]::Directory) -ne 0) {
                    Remove-ProfileDirectory $entry
                } else {
                    Remove-Item -LiteralPath $entry -Force -ErrorAction Stop
                }
            } catch { continue }
        }
        [IO.Directory]::Delete($Path, $false)
    } catch { }
}

if ($Pages) {
    Remove-ProfileDirectory ([IO.Path]::GetFullPath($Pages))
    exit 0
}
$rootPath = [IO.Path]::GetFullPath($Root)
if (-not (Is-OrdinaryDirectory $rootPath)) { exit 0 }
Remove-OwnedFiles $rootPath ("^(?:settings|library|found|comics|comics-index|comics-only)\.json${suffix}$")
foreach ($folder in @('covers', 'media', 'lyrics')) {
    $path = [IO.Path]::Combine($rootPath, $folder)
    if (-not (Is-OrdinaryDirectory $path)) { continue }
    $pattern = if ($folder -eq 'lyrics') { "^[0-9a-f]{40}\.json${suffix}$" } else { "^l[A-Za-z0-9_-]{12}(?:\.2)?${suffix}$" }
    Remove-OwnedFiles $path $pattern
    try { [IO.Directory]::Delete($path, $false) } catch { }
}
Remove-ProfileDirectory ([IO.Path]::Combine($rootPath, 'window'))
try { [IO.Directory]::Delete($rootPath, $false) } catch { }
