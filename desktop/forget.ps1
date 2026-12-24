param([Parameter(Mandatory = $true)][string] $Root)

# Only ordinary directories can be traversed. In particular, do not enumerate a junction.
function Is-OrdinaryDirectory([string] $Path) {
    try {
        $attributes = [IO.File]::GetAttributes($Path)
        return (($attributes -band [IO.FileAttributes]::Directory) -ne 0) -and
               (($attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0)
    } catch { return $false }
}

$rootPath = [IO.Path]::GetFullPath($Root)
$parentPath = $rootPath
while ($parentPath) {
    if (-not (Is-OrdinaryDirectory $parentPath)) { exit 0 }
    $nextPath = [IO.Path]::GetDirectoryName($parentPath)
    if ($nextPath -eq $parentPath) { break }
    $parentPath = $nextPath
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

Remove-OwnedFiles $rootPath ("^(?:settings|library|found)\.json${suffix}$")
foreach ($folder in @('covers', 'media', 'lyrics')) {
    $path = [IO.Path]::Combine($rootPath, $folder)
    if (-not (Is-OrdinaryDirectory $path)) { continue }
    $pattern = if ($folder -eq 'lyrics') { "^[0-9a-f]{40}\.json${suffix}$" } else { "^l[A-Za-z0-9_-]{12}(?:\.2)?${suffix}$" }
    Remove-OwnedFiles $path $pattern
    try { [IO.Directory]::Delete($path, $false) } catch { }
}
try { [IO.Directory]::Delete($rootPath, $false) } catch { }
