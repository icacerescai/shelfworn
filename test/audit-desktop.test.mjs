import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

test('desktop guards redirects as well as navigation', async () => {
  const source = await readFile(new URL('../desktop/main.mjs', import.meta.url), 'utf8')
  assert.match(source, /on\('will-redirect'.*sameOrigin/)
})

test('the uninstaller keeps every item in the data folder', async () => {
  const source = await readFile(new URL('../desktop/installer.nsh', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /^\s*(?:RMDir|Delete)\b/im)
  assert.doesNotMatch(source, /MessageBox.*forgetAll/)
})

test('the uninstall hook leaves temporary files and junction targets untouched', { skip: process.platform !== 'win32' || !process.env.SHELFWORN_TEST_MAKENSIS }, async () => {
  const { mkdir, writeFile } = await import('node:fs/promises')
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const dir = await mkdtemp(join(tmpdir(), 'shelf-uninstall-'))
  try {
    const data = join(dir, 'Shelfworn')
    const outside = join(dir, 'outside')
    await mkdir(data); await mkdir(outside)
    await writeFile(join(data, 'personal.txt'), 'keep')
    await writeFile(join(outside, 'personal.txt'), 'keep too')
    await symlink(outside, join(data, 'linked'), 'junction')
    const hook = new URL('../desktop/installer.nsh', import.meta.url).pathname.slice(1).replaceAll('/', '\\')
    const executable = join(dir, 'test-hook.exe')
    const script = join(dir, 'test-hook.nsi')
    await writeFile(script, `Name "Hook test"\nOutFile "${executable}"\nSilentInstall silent\nRequestExecutionLevel user\n!include "${hook}"\nSection\n!insertmacro customUnInstall\nSectionEnd\n`)
    const run = promisify(execFile)
    await run(/** @type {string} */ (process.env.SHELFWORN_TEST_MAKENSIS), [script], { cwd: dir, windowsHide: true })
    await run(executable, ['/S'], { cwd: dir, windowsHide: true, env: { ...process.env, LOCALAPPDATA: dir } })
    assert.equal(await readFile(join(data, 'personal.txt'), 'utf8'), 'keep')
    assert.equal(await readFile(join(outside, 'personal.txt'), 'utf8'), 'keep too')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
