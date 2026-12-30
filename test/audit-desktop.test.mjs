import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('desktop guards redirects as well as navigation', async () => {
  const source = await readFile(new URL('../desktop/main.mjs', import.meta.url), 'utf8')
  assert.match(source, /on\('will-redirect'.*sameOrigin/)
})

test('the uninstaller asks with keep as the default and skips silent and update removals', async () => {
  const source = await readFile(new URL('../desktop/installer.nsh', import.meta.url), 'utf8')
  assert.match(source, /MessageBox.*MB_DEFBUTTON2.*forgetAll/)
  assert.match(source, /GetOptions.*"\/S"/)
  assert.match(source, /isUpdated/)
  assert.doesNotMatch(source, /RMDir\s+\/r/i)
})

test('the uninstall hook leaves temporary files and junction targets untouched', { skip: process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true' }, async () => {
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  const { mkdir, writeFile, realpath } = await import('node:fs/promises')
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-uninstall-'))
  try {
    const actual = await realpath(dir)
    const temporary = await realpath(tmpdir())
    assert.ok(actual.toLowerCase().startsWith(temporary.toLowerCase() + '\\'))
    const marker = join(actual, '.shelfworn-test-marker')
    await writeFile(marker, 'made for this test')
    assert.equal(await readFile(marker, 'utf8'), 'made for this test')
    const data = join(actual, 'Shelfworn')
    const linkedData = join(actual, 'Shelfworn-linked')
    const outside = join(dir, 'outside')
    const redirected = join(actual, 'redirected')
    const redirectLink = join(actual, 'appdata-link')
    const redirectedData = join(redirectLink, 'Shelfworn')
    await mkdir(data); await mkdir(linkedData); await mkdir(outside)
    await mkdir(redirected)
    await symlink(redirected, redirectLink, 'junction')
    await mkdir(redirectedData)
    await writeFile(join(redirectedData, 'settings.json'), 'ours')
    for (const name of ['covers', 'media', 'lyrics']) await mkdir(join(data, name))
    await writeFile(join(data, 'personal.txt'), 'keep')
    for (const name of ['settings.json', 'library.json', 'found.json', 'comics.json', 'comics-index.json', 'comics-only.json', 'comics-index.json.0123456789ab.new', 'settings.json.1.backup', 'library.json.0123456789ab.new', 'covers/lABCDEFGHIJKL', 'media/lABCDEFGHIJKL.2', 'lyrics/0123456789abcdef0123456789abcdef01234567.json']) await writeFile(join(data, name), 'ours')
    await writeFile(join(data, 'covers', 'personal.txt'), 'keep')
    await writeFile(join(outside, 'personal.txt'), 'keep too')
    await writeFile(join(outside, 'lABCDEFGHIJKL'), 'keep linked cover')
    await mkdir(join(data, 'window', 'Cache', 'nested'), { recursive: true })
    await writeFile(join(data, 'window', 'Cache', 'nested', 'cache.bin'), 'ours')
    await writeFile(join(data, 'window', 'Preferences'), 'ours')
    await symlink(outside, join(data, 'window', 'keep-link'), 'junction')
    await symlink(outside, join(data, 'covers', 'linked'), 'junction')
    await symlink(outside, join(linkedData, 'covers'), 'junction')
    const hook = new URL('../desktop/installer.nsh', import.meta.url).pathname.slice(1).replaceAll('/', '\\')
    const executable = join(dir, 'test-hook.exe')
    const script = join(dir, 'test-hook.nsi')
    await writeFile(script, `Name "Hook test"\nOutFile "${executable}"\nSilentInstall silent\nRequestExecutionLevel user\n!include "${hook}"\nSection\n!insertmacro forgetShelfData "${data}"\n!insertmacro forgetShelfData "${linkedData}"\n!insertmacro forgetShelfData "${redirectedData}"\nSectionEnd\n`)
    const run = promisify(execFile)
    const { createRequire } = await import('node:module')
    const require = createRequire(import.meta.url)
    const compiler = (await require('app-builder-lib/out/toolsets/windows').getMakeNsisPath()).path
    assert.equal(await readFile(marker, 'utf8'), 'made for this test')
    assert.equal(data, join(actual, 'Shelfworn'))
    await run(compiler, [script], { cwd: dir, windowsHide: true })
    assert.equal(process.env.GITHUB_ACTIONS, 'true')
    assert.equal(await readFile(marker, 'utf8'), 'made for this test')
    assert.equal((await realpath(data)).toLowerCase(), data.toLowerCase())
    assert.equal((await realpath(linkedData)).toLowerCase(), linkedData.toLowerCase())
    assert.equal((await realpath(redirectedData)).toLowerCase(), join(redirected, 'Shelfworn').toLowerCase())
    await run(executable, ['/S'], { cwd: dir, windowsHide: true })
    for (const name of ['settings.json', 'library.json', 'found.json', 'comics.json', 'comics-index.json', 'comics-only.json', 'comics-index.json.0123456789ab.new', 'settings.json.1.backup', 'library.json.0123456789ab.new', 'covers/lABCDEFGHIJKL', 'media/lABCDEFGHIJKL.2', 'lyrics/0123456789abcdef0123456789abcdef01234567.json']) await assert.rejects(readFile(join(data, name)), { code: 'ENOENT' })
    assert.equal(await readFile(join(data, 'personal.txt'), 'utf8'), 'keep')
    assert.equal(await readFile(join(data, 'covers', 'personal.txt'), 'utf8'), 'keep')
    assert.equal(await readFile(join(outside, 'personal.txt'), 'utf8'), 'keep too')
    assert.equal(await readFile(join(outside, 'lABCDEFGHIJKL'), 'utf8'), 'keep linked cover')
    await assert.rejects(readFile(join(data, 'window', 'Preferences')), { code: 'ENOENT' })
    await assert.rejects(readFile(join(data, 'window', 'Cache', 'nested', 'cache.bin')), { code: 'ENOENT' })
    assert.equal(await readFile(join(data, 'window', 'keep-link', 'personal.txt'), 'utf8'), 'keep too')
    await assert.rejects(readFile(join(redirectedData, 'settings.json')), { code: 'ENOENT' })
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('the cleanup processes the profile through ordinary directories', async () => {
  const source = await readFile(new URL('../desktop/forget.ps1', import.meta.url), 'utf8')
  assert.match(source, /function Remove-ProfileDirectory/)
})

test('the cleanup does not reject a redirected parent directory', async () => {
  const source = await readFile(new URL('../desktop/forget.ps1', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /while\s*\(\$parentPath\)/)
})

test('the pages unpacked for a while go with the program, whatever is answered, and no link is followed', { skip: process.platform !== 'win32' }, async () => {
  const hook = await readFile(new URL('../desktop/installer.nsh', import.meta.url), 'utf8')
  const removing = hook.slice(hook.indexOf('!macro customUnInstall'))
  assert.ok(removing.includes('forgetPages') && removing.indexOf('forgetPages') < removing.indexOf('MessageBox'), 'not only when it asks')
  assert.match(hook, /-Pages "\$TEMP\\shelfworn-volume-cache"/)
  const { mkdir, writeFile, readdir } = await import('node:fs/promises')
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-pages-'))
  try {
    const pages = join(dir, 'shelfworn-volume-cache'), outside = join(dir, 'outside')
    await mkdir(join(pages, 'p1234', '0123456789abcdef.tmp'), { recursive: true })
    await mkdir(join(pages, '0123456789abcdef'), { recursive: true }) // as 0.5.1 left them
    for (const file of ['p1234/0123456789abcdef.tmp/p0', '0123456789abcdef/p0', '0123456789abcdef/.ready']) await writeFile(join(pages, file), 'ours')
    await mkdir(outside)
    await writeFile(join(outside, 'personal.txt'), 'keep')
    const clear = () => promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('../desktop/forget.ps1', import.meta.url)), '-Pages', pages])
    await clear()
    assert.deepEqual(await readdir(dir), ['outside'])
    await clear() // nothing there
    await mkdir(pages)
    await symlink(outside, join(pages, 'linked'), 'junction')
    await clear()
    assert.deepEqual(await readdir(outside), ['personal.txt'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
