# What somebody does with the installer, from the first time to the last: installs it, opens it, puts
# a newer one over it, and takes it away keeping what it knows, and then for good.
#
#   powershell -File tools/install.ps1 dist\Shelfworn-Setup.exe
#
# It is for a Windows where Shelfworn never was, like the one GitHub lends: it says no to any other.
param([Parameter(Mandatory)] [string] $Installer)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:LOCALAPPDATA 'Shelfworn'
$shortcuts = @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'Shelfworn.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'Shelfworn.lnk'))
function Get-Entry { Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Shelfworn*' } }
function Assert-That($good, $what) { if (-not $good) { throw $what }; Write-Output "ok  $what" }
# The uninstaller goes on by itself. Of a file that Windows is deleting, Test-Path throws 'Access is denied': it is not gone yet.
function Test-There($path) { try { Test-Path $path } catch [System.UnauthorizedAccessException] { $true } }
if ((Test-Path $data) -or (Get-Entry) -or ($shortcuts | Where-Object { Test-Path $_ })) { throw 'Shelfworn is or was on this PC: this is for a clean one' }

function Install-It {
  $began = Get-Date
  $process = Start-Process $Installer '/S' -PassThru -Wait
  Assert-That ($process.ExitCode -eq 0) ('it installs by itself, in {0:n0} s' -f ((Get-Date) - $began).TotalSeconds)
  $script:entry = Get-Entry
  $script:folder = Split-Path ($entry.UninstallString -replace '^"([^"]+)".*$', '$1')
  $script:program = Join-Path $folder 'Shelfworn.exe'
}
Install-It
Assert-That ($folder.StartsWith($env:LOCALAPPDATA)) 'it goes to the person''s own folder: no administrator is asked for'
Assert-That (Test-Path $program) 'the program is there'
$shell = New-Object -ComObject WScript.Shell
foreach ($link in $shortcuts) { Assert-That ((Test-Path $link) -and ($shell.CreateShortcut($link).TargetPath -eq $program)) "its icon opens it: $(Split-Path (Split-Path $link) -Leaf)" }
$signature = (Get-AuthenticodeSignature $Installer).Status
Write-Output "    its signature: $signature; $('{0:n0}' -f ((Get-Item $Installer).Length / 1MB)) MB, $('{0:n0}' -f ((Get-ChildItem $folder -Recurse | Measure-Object Length -Sum).Sum / 1MB)) MB installed"

node tools/program.mjs $program --here
Assert-That ($LASTEXITCODE -eq 0) 'installed, it does all it has to'
$kept = (Get-FileHash (Join-Path $data 'settings.json')).Hash
Install-It
Assert-That ((Get-FileHash (Join-Path $data 'settings.json')).Hash -eq $kept) 'a newer one over it keeps the folders chosen'

Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Boxes {
  delegate bool Each(IntPtr window, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr p);
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr window, int id);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int most);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int most);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint what, IntPtr w, IntPtr l);
  // Presses a button (1 is OK, 6 is Yes) in the question that has it, and gives what was asked.
  public static string Press(int button, string about) {
    string asked = null;
    EnumWindows((window, p) => {
      var name = new StringBuilder(64); GetClassName(window, name, 64);
      var text = new StringBuilder(2000); GetWindowText(GetDlgItem(window, 0xFFFF), text, 2000);
      if (name.ToString() != "#32770" || GetDlgItem(window, button) == IntPtr.Zero || !text.ToString().Contains(about)) return true;
      asked = text.ToString();
      PostMessage(window, 0x0111, (IntPtr)button, GetDlgItem(window, button));
      return false;
    }, IntPtr.Zero);
    return asked;
  }
}
'@
function Remove-It([switch] $Forever) {
  $uninstaller = $entry.UninstallString -replace '^"([^"]+)".*$', '$1'
  if ($Forever) { Start-Process $uninstaller } else { Start-Process $uninstaller '/S' }
  $sure = $asked = $null
  # It goes on from a copy of itself: what tells it is over is that nothing is left.
  for ($i = 0; $i -lt 240 -and ((Test-There $program) -or (Get-Entry)); $i++) {
    if ($Forever -and -not $sure) { $sure = [Boxes]::Press(1, 'Shelfworn') }
    elseif ($Forever -and -not $asked) { $asked = [Boxes]::Press(6, 'Shelfworn') }
    Start-Sleep -Milliseconds 250
  }
  if ($Forever) { Assert-That $sure 'it asks whether it is to go'; Assert-That $asked "it asks whether to forget the discs too: $($asked -replace '\s+', ' ')" }
  Assert-That (-not (Test-There $program) -and -not (Get-Entry) -and -not ($shortcuts | Where-Object { Test-There $_ })) 'it goes, with its icons and its place in Windows'' list'
}
Remove-It
Assert-That ((Get-FileHash (Join-Path $data 'settings.json')).Hash -eq $kept) 'without anybody to answer, what it knew stays'
Install-It
$mine = Join-Path $data 'mine.txt'
Set-Content $mine 'a file that Shelfworn did not make'
Remove-It -Forever
Start-Sleep 2
$left = @(Get-ChildItem $data -Recurse -Force | ForEach-Object { $_.FullName })
Assert-That ($left.Count -eq 1 -and $left[0] -eq $mine) "with a yes, nothing of it is left, and a person's own file is: $left"
