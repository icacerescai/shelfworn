// What goes in the Setup, the Portable, the APK and the site is the same whichever computer it is built on. The finished files are
// looked at as each is made; here, what they are made of, so that it is known before anything is packed.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { buildPage } from '../android/web/build.mjs'
import { look, ownIn } from '../tools/ships.mjs'

const ROOT = join(import.meta.dirname, '..')
const own = (/** @type {string[]} */ paths) => look(paths.map((path) => join(ROOT, path)))

test('the program for Windows, the Setup and the Portable', async () => {
  const builder = (await readFile(join(ROOT, 'electron-builder.yml'), 'utf8')).replaceAll('\r', '')
  const [, listed] = /^files:\n((?: .*\n)+)/m.exec(builder) ?? []
  const mine = [...(listed ?? '').matchAll(/^ {2}- ([^'!{#\n]+?)(?:\/\*\*)?$/gm)].map(([, path]) => path)
  for (const path of ['server', 'src', 'public', 'licenses', 'desktop/main.mjs']) assert.ok(mine.includes(path), `${path} is not in the list: ${mine}`)
  assert.match(builder, /^afterPack: tools\/ships\.mjs$/m, 'and it is looked at once it is packed')
  const { dependencies } = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'))
  // The libraries, and the browser it runs in, which is not there until something asks for it.
  const others = [...Object.keys(dependencies).filter((name) => name !== 'sharp').map((name) => `node_modules/${name}`), 'node_modules/electron/dist']
  const there = (await Promise.all([...mine, ...others].map((path) => stat(join(ROOT, path)).then(() => [path], () => [])))).flat()
  for (const path of mine) assert.ok(there.includes(path), `${path} ships and is not there`)
  const { files, own: bad } = await own(there)
  assert.ok(files > 300, `${files}`)
  assert.deepEqual(bad, [])
})

test('the page of the APK', async () => {
  const to = await mkdtemp(join(tmpdir(), 'shelfworn-ships-'))
  try {
    await buildPage(to)
    const { files, own: bad } = await look([to])
    assert.ok(files > 40, `${files}`)
    assert.deepEqual(bad, [])
  } finally {
    await rm(to, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('the site, and the rest of the APK', async () => {
  const { files, own: bad } = await own(['web/app', 'web/static', 'web/mine', 'web/discs', 'android/app/src/main', 'public'])
  assert.ok(files > 60, `${files}`)
  assert.deepEqual(bad, [])
})

test('it is seen in letters of one byte and of two, and inside an APK, and an address of the web is not one', async () => {
  const [windows, unix] = [['C:', 'Users', 'somebody', 'x'].join('\\'), ['', 'home', 'somebody', 'x'].join('/')]
  for (const text of [windows, windows.replaceAll('\\', '/'), windows.replaceAll('\\', '\\\\'), unix, ['', 'Users', 'somebody', 'x'].join('/'), ['', 'c', 'Users', 'somebody', 'x'].join('/')]) {
    assert.equal(ownIn(Buffer.from(`\0${text}\0`, 'latin1')), 1, text)
    assert.equal(ownIn(Buffer.from(` ${text} `, 'utf16le')), 1, `${text}, two bytes`)
    assert.equal(ownIn(Buffer.concat([Buffer.from('M'), Buffer.from(` ${text} `, 'utf16le')])), 1, `${text}, two bytes from an odd place`)
  }
  for (const text of ['https://example.org/home/somebody/x', 'example.org/Users/somebody/x', ['', 'home', 'runner', 'work'].join('/')]) assert.equal(ownIn(Buffer.from(text)), 0, text)
  // An APK of one file, packed as they are.
  const name = Buffer.from('a/b')
  const packed = deflateRawSync(Buffer.from(`\0${unix}\0`))
  const head = Buffer.alloc(30), list = Buffer.alloc(46), end = Buffer.alloc(22)
  head.writeUInt16LE(name.length, 26)
  list.writeUInt16LE(8, 10)
  list.writeUInt32LE(packed.length, 20)
  list.writeUInt16LE(name.length, 28)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(head.length + name.length + packed.length, 16)
  const folder = await mkdtemp(join(tmpdir(), 'shelfworn-ships-'))
  try {
    await writeFile(join(folder, 'one.apk'), Buffer.concat([head, name, packed, list, name, end]))
    const { files, own: bad } = await look([folder])
    assert.deepEqual([files, bad.length], [1, 1])
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
