import assert from 'node:assert/strict'
import { createPublicKey } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'

const read = (/** @type {string} */ file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')

test('npm test runs only the files of test/, so that no tool is run, and the installer test has its own script', async () => {
  const { scripts } = JSON.parse(await read('package.json'))
  assert.match(scripts.test, /^node --import \.\/tools\/own-folder\.mjs --test "test\/\*\.test\.mjs"$/)
  assert.equal(scripts['test:installer'], 'node tools/test-installer.mjs')
  assert.match(scripts.check, /\bnpm test\b/)
  // What the pattern runs is what is in test/: nothing else is, and each file has the name the pattern asks for.
  const files = (await readdir(new URL('../test/', import.meta.url))).filter((f) => f.endsWith('.mjs'))
  assert.ok(files.length > 0)
  assert.deepEqual(files.filter((f) => !f.endsWith('.test.mjs')), [])
})

test('every action of the workflows is fixed to the full commit of a version, which a tag cannot move', async () => {
  const folder = new URL('../.github/workflows/', import.meta.url)
  for (const name of (await readdir(folder)).filter((f) => /\.ya?ml$/.test(f))) {
    for (const [, line] of (await readFile(new URL(name, folder), 'utf8')).matchAll(/^\s*-?\s*uses:\s*(.+)$/gm)) {
      if (line.startsWith('./')) continue
      assert.match(line, /^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+(\.\d+)*\s*$/, `${name}: ${line}`)
    }
  }
})

test('the installer leaves out sharp and everything sharp needs, none of which the program uses', async () => {
  const lock = JSON.parse(await read('package-lock.json')).packages
  const needed = new Set()
  /** @param {string} name */
  const walk = (name) => {
    const entry = lock[`node_modules/${name}`]
    if (!entry || needed.has(name)) return
    needed.add(name)
    for (const next of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) walk(next)
  }
  walk('sharp')
  assert.ok(needed.has('tslib') && needed.has('@emnapi/runtime'), 'the lock no longer shows what sharp needs')
  const [, listed] = /'!node_modules\/\{([^}]+)\}\/\*\*'/.exec(await read('electron-builder.yml')) ?? []
  assert.ok(listed, 'electron-builder.yml has no list of what stays out')
  const out = new Set(listed.split(','))
  for (const name of needed) assert.ok(out.has(name) || out.has(name.split('/')[0]), `${name} would go in the installer`)
  // And what the program does use is not in that list.
  const { dependencies } = JSON.parse(await read('package.json'))
  for (const name of Object.keys(dependencies)) if (name !== 'sharp') assert.ok(!out.has(name), name)
})

test('of what a library only brings along, nothing goes in the installer', async () => {
  const lock = JSON.parse(await read('package-lock.json')).packages
  const { dependencies } = JSON.parse(await read('package.json'))
  const used = Object.keys(dependencies).filter((name) => name !== 'sharp')
  /** Whatever comes with those that the page does use: it draws with them alone. */
  const brought = new Set()
  /** @param {string} name */
  const walk = (name) => {
    const entry = lock[`node_modules/${name}`]
    for (const next of Object.keys({ ...entry?.dependencies, ...entry?.optionalDependencies })) {
      if (brought.has(next) || used.includes(next)) continue
      brought.add(next)
      walk(next)
    }
  }
  for (const name of used) walk(name)
  assert.ok(brought.has('@napi-rs/canvas-win32-x64-msvc'), 'the lock no longer shows what pdfjs-dist brings')
  const [, listed] = /'!node_modules\/\{([^}]+)\}\/\*\*'/.exec(await read('electron-builder.yml')) ?? []
  const out = new Set(listed?.split(','))
  for (const name of brought) assert.ok(out.has(name) || out.has(name.split('/')[0]), `${name} would go in the installer`)
})

test('the licences name what is built with, and esbuild is one of them', async () => {
  const licences = await read('docs/licences.md')
  const { devDependencies } = JSON.parse(await read('package.json'))
  assert.ok('esbuild' in devDependencies)
  for (const name of ['esbuild', 'emnapi', 'tslib', 'detect-libc', 'semver']) assert.match(licences, new RegExp(name, 'i'), name)
})

test('the fonts that go with PDF.js are named with their licence and where their source is', async () => {
  const licences = await read('docs/licences.md')
  const fonts = (await readdir(new URL('../node_modules/pdfjs-dist/standard_fonts/', import.meta.url))).sort()
  for (const [family, source] of [['Liberation', /Liberation Sans 1\.07\.4.*https:\/\/packages\.debian\.org\/source\/bookworm\/fonts-liberation/], ['Foxit', /Foxit.*https:\/\/pdfium\.googlesource\.com\/pdfium/]]) {
    assert.ok(fonts.some((name) => name.startsWith(/** @type {string} */ (family))) && fonts.includes(`LICENSE_${String(family).toUpperCase()}`), `${family} is not there any more, and need not be named`)
    assert.match(licences, /** @type {RegExp} */ (source))
  }
  assert.deepEqual(fonts.filter((name) => !/^(?:Liberation|Foxit|LICENSE_)/.test(name)), [], 'others that nobody has named')
})

test('nothing of trials, and no notes, is where the installer takes everything', async () => {
  for (const folder of ['src', 'server', 'public']) {
    const files = await readdir(new URL(`../${folder}/`, import.meta.url), { recursive: true })
    assert.deepEqual(files.filter((f) => /\.md$|trial/i.test(f)), [], folder)
  }
  for (const name of await readdir(new URL('../src/volume/', import.meta.url))) assert.doesNotMatch(await read(`src/volume/${name}`), /SAMPLE_/, name)
})

test('what is published looks for updates on main, and believes two keys: the one in use and its spare', async () => {
  const { list, files, keys } = JSON.parse(await read('package.json')).shelfwornUpdates
  assert.equal(list, 'https://raw.githubusercontent.com/icacerescai/shelfworn/main/updates/latest.json')
  assert.equal(files, 'https://github.com/icacerescai/shelfworn/releases/download/v{version}/{name}')
  assert.equal(new Set(keys).size, 2, 'the keys are not there yet: node tools/sign-update.mjs --new-key')
  for (const key of keys) assert.equal(createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }).asymmetricKeyDetails?.namedCurve, 'prime256v1')
})

test('the installer carries every file of desktop/ that the program brings in', async () => {
  const carried = [...(await read('electron-builder.yml')).matchAll(/^ {2}- (desktop\/\S+)/gm)].map(([, file]) => file)
  const seen = new Set()
  /** @param {string} file */
  const follow = async (file) => {
    if (seen.has(file)) return
    seen.add(file)
    for (const [, next] of (await read(file)).matchAll(/^import .*from '\.\/([\w.-]+)'/gm)) await follow(`desktop/${next}`)
  }
  await follow('desktop/main.mjs')
  assert.ok(seen.size > 3)
  assert.deepEqual([...seen].filter((file) => !carried.includes(file)), [])
})
