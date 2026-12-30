import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const OWN = join(ROOT, 'tools', 'own-folder.mjs')

/** Runs a check made here in a temporary folder of its own, where somebody else already has something. @param {import('node:test').TestContext} t @param {string} body @param {Record<string, string>} [more] */
function run(t, body, more = {}) {
  const place = mkdtempSync(join(tmpdir(), 'tidy-'))
  t.after(() => rmSync(place, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }))
  const [temp, theirs, away] = ['temp', 'temp/shelfworn-theirs', 'away'].map((name) => join(place, name))
  for (const folder of [temp, theirs, away]) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'mine.txt'), 'mine')
  }
  const file = join(place, 'check.mjs')
  writeFileSync(file, `import ${JSON.stringify(pathToFileURL(OWN).href)}
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const made = mkdtempSync(join(tmpdir(), 'shelfworn-made-'))
writeFileSync(join(made, 'a.txt'), 'a')
symlinkSync(process.env.AWAY, join(made, 'link'), 'junction')
console.log(made)
${body}`)
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, AWAY: away, KEEP: '', ...more }
  const { status, stdout } = spawnSync(process.execPath, [file], { env, encoding: 'utf8' })
  assert.equal(readFileSync(join(away, 'mine.txt'), 'utf8'), 'mine', 'what a link leads to is not what the run made')
  assert.equal(readFileSync(join(theirs, 'mine.txt'), 'utf8'), 'mine', 'the folder of somebody else stays')
  return { status, made: stdout.trim(), temp, left: () => readdirSync(temp).filter((name) => !['mine.txt', 'shelfworn-theirs'].includes(name)) }
}

test('a run leaves nothing of its own in the temporary folder, and touches nothing of others', (t) => {
  const { status, made, temp, left } = run(t, '')
  assert.equal(status, 0)
  assert.ok(made.startsWith(temp) && !existsSync(made), made)
  assert.deepEqual(left(), [])
})

test('nor does one that fails, in any way, and it still says that it failed', (t) => {
  for (const [body, code] of /** @type {[string, number][]} */ ([["throw new Error('no')", 1], ["await Promise.reject(new Error('no'))", 1], ['process.exit(3)', 3]])) {
    const { status, left } = run(t, body)
    assert.equal(status, code, body)
    assert.deepEqual(left(), [], body)
  }
})

test('what the programs it opens leave goes too', (t) => {
  const { left } = run(t, `const { execFileSync } = await import('node:child_process')
execFileSync(process.execPath, ['-e', "require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'theirs-'))"])`)
  assert.deepEqual(left(), [])
})

test('with KEEP=1 it stays, to be looked at', (t) => {
  const { made, left } = run(t, '', { KEEP: '1' })
  assert.ok(existsSync(join(made, 'a.txt')))
  assert.equal(left().length, 1)
})

test('what is still open when it ends goes once it is let go of', async (t) => {
  const { left } = run(t, `const { spawn } = await import('node:child_process')
spawn(process.execPath, ['-e', 'setTimeout(() => {}, 2500)'], { cwd: made, detached: true, stdio: 'ignore' }).unref()
await new Promise((r) => setTimeout(r, 400))`)
  for (let i = 0; i < 150 && left().length; i++) await new Promise((resolve) => setTimeout(resolve, 100))
  assert.deepEqual(left(), [])
})

test('every tool that makes a folder there has it', () => {
  const files = execFileSync('git', ['ls-files', 'tools', 'web'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((file) => file.endsWith('.mjs') && existsSync(join(ROOT, file)))
  /** @param {string} at @param {Set<string>} [seen] */
  const reaches = (at, seen = new Set()) => {
    if (seen.has(at) || !existsSync(at)) return seen
    seen.add(at)
    for (const [, path] of readFileSync(at, 'utf8').matchAll(/^import\s(?:[^']*?from\s)?'(\.[^']+\.mjs)'/gm)) reaches(resolve(dirname(at), path), seen)
    return seen
  }
  const without = files.filter((file) => /\bmkdtemp(Sync)?\(/.test(readFileSync(join(ROOT, file), 'utf8')) && !reaches(join(ROOT, file)).has(OWN) && join(ROOT, file) !== OWN)
  assert.deepEqual(without.map((file) => relative(ROOT, join(ROOT, file))), [])
  assert.match(JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts.test, /--import \.\/tools\/own-folder\.mjs/, 'and so do the tests')
})
