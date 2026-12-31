// tools/install.ps1 and tools/upgrade.ps1 wait for an uninstaller that goes on by itself, and look for files while Windows
// is deleting them. Neither script runs here, nor is anything installed: only its wait, and what it then asserts, are taken
// out of it and asked about a made-up file in that state.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ASK = String.raw`
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$ast = [Management.Automation.Language.Parser]::ParseFile($env:SCRIPT, [ref] $null, [ref] $null)
function Find-All($is) { @($ast.FindAll($is, $true)) }
# What the script defines, and nothing that it does.
foreach ($one in Find-All { param($n) $n -is [Management.Automation.Language.FunctionDefinitionAst] }) { Invoke-Expression $one.Extent.Text }
function Get-Entry {}
function Entries {}
$waits = Find-All { param($n) $n -is [Management.Automation.Language.ForStatementAst] -and $n.Body.Extent.Text -match 'Start-Sleep' }
$gone = Find-All { param($n) $n -is [Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Assert-That' -and $n.Extent.Text -match '-not.*\$program' }
function Ask-It($code) { try { "$(Invoke-Expression $code)" } catch { "$($_.Exception.Message)" } }
function Ask-All { @{ waits = @($waits | ForEach-Object { Ask-It $_.Condition.Extent.Text }); gone = @($gone | ForEach-Object { Ask-It $_.Extent.Text }) } }

# Deleted, and held open: the name stays, and whoever asks about it is refused.
Add-Type -Namespace Test -Name Disk -MemberDefinition '[DllImport("kernel32.dll")] public static extern bool SetFileInformationByHandle(Microsoft.Win32.SafeHandles.SafeFileHandle file, int kind, ref byte delete, int size);'
$held = New-Object IO.FileStream($env:PENDING, [IO.FileMode]::Open, [Security.AccessControl.FileSystemRights] 'Read, Delete', [IO.FileShare] 'ReadWrite, Delete', 4096, [IO.FileOptions]::None)
$yes = [byte] 1
if (-not [Test.Disk]::SetFileInformationByHandle($held.SafeFileHandle, 4, [ref] $yes, 1)) { throw 'the file cannot be left half deleted' }
$i = 0
$program = $env:PENDING; $shortcuts = @()
$asProgram = Ask-All
$program = $env:NOWHERE; $shortcuts = @($env:PENDING)
$asIcon = Ask-All
$held.Close()
$program = $env:PENDING; $shortcuts = @($env:PENDING)
$after = Ask-All
ConvertTo-Json -Compress -Depth 3 @{ asProgram = $asProgram; asIcon = $asIcon; after = $after }
`

/** @param {string} script */
function ask(script) {
  const dir = mkdtempSync(join(tmpdir(), 'shelfworn-wait-'))
  try {
    const pending = join(dir, 'Shelfworn.exe')
    writeFileSync(pending, 'made up')
    const said = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ASK, 'utf16le').toString('base64')], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, SCRIPT: fileURLToPath(new URL(`../tools/${script}`, import.meta.url)), PENDING: pending, NOWHERE: join(dir, 'nowhere.exe') }
    })
    return JSON.parse(said.trim().split(/\r?\n/).at(-1) ?? '')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const skip = process.platform !== 'win32' && 'the installer is for Windows'

for (const [script, not] of /** @type {const} */ ([['install.ps1', /^it goes, with its icons/], ['upgrade.ps1', /^the installation and uninstall entry are gone$/]])) {
  test(`${script} waits on for a file that Windows is deleting, and is not stopped by it`, { skip }, () => {
    const said = ask(script)
    assert.deepEqual(said.asProgram.waits, ['True'], 'it is still there')
    assert.equal(said.asProgram.gone.length, 1)
    assert.match(said.asProgram.gone[0], not, 'if the wait ends so, it says that it did not go')
    // Only install.ps1 looks at the icons as it takes the program away.
    if (script === 'install.ps1') assert.match(said.asIcon.gone[0], not, 'an icon on its way out is there too')
    assert.deepEqual(said.after.waits, ['False'], 'once deleted, the wait is over')
    assert.match(said.after.gone[0], /^(ok .*)?$/, 'and it is gone') // upgrade.ps1 writes its `ok` past what is read here
  })
}
