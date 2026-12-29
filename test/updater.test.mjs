import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { cp, mkdir, mkdtemp, readdir, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isNewer, openList, Refused } from '../desktop/update-list.mjs'
import { createUpdater } from '../desktop/updater.mjs'
import { publicOf, sealed } from '../tools/sign-update.mjs'

const pair = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
const [ours, spare, theirs] = [pair(), pair(), pair()]
const keys = [publicOf(ours), publicOf(spare)]
const program = randomBytes(300000)
const listed = (/** @type {Buffer} */ bytes) => ({ size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
const list = (version = '0.5.3', bytes = program) => ({ version, date: '2026-12-28', files: { setup: listed(bytes), portable: listed(bytes) } })

/** A release page of its own, and a program that looks at it. @param {import('node:test').TestContext} t @param {{ sealed?: string, file?: Buffer, cut?: number, slow?: number, kind?: 'setup' | 'portable', launcher?: boolean, version?: string }} [how] */
async function place(t, how = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-updater-'))
  /** @type {{ url: string, agent: string | undefined, cookie: string | undefined }[]} */
  const asked = []
  const page = { sealed: how.sealed ?? sealed(list(), ours), file: how.file ?? program, cut: how.cut ?? Infinity }
  const server = createServer(({ url = '', headers }, answer) => {
    asked.push({ url, agent: headers['user-agent'], cookie: headers.cookie })
    if (url === '/updates/latest.json') return void setTimeout(() => answer.end(page.sealed), how.slow ?? 0)
    if (page.cut === Infinity) return void answer.end(page.file)
    answer.writeHead(200, { 'content-length': page.file.length })
    answer.write(page.file.subarray(0, page.cut), () => answer.destroy())
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)))
  t.after(async () => {
    server.closeAllConnections()
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const root = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`
  const launcher = join(dir, 'My Shelfworn.exe')
  await writeFile(launcher, 'the old one')
  /** @type {{ file: string, args: string[] }[]} */
  const left = []
  /** @type {import('../desktop/updater.mjs').Told[]} */
  const said = []
  const clock = { day: '2026-12-28' }
  const make = (/** @type {string} */ version, /** @type {((path: string) => Promise<string>) | undefined} */ read = undefined) => createUpdater({
    read,
    source: { list: `${root}/updates/latest.json`, files: `${root}/v{version}/{name}`, keys }, version, kind: how.kind ?? 'setup', folder: join(dir, 'update'),
    launcher: how.launcher === false ? null : launcher, fetch, leave: (then) => void left.push(then), say: (state) => said.push(state), quiet: 1000, today: () => clock.day
  })
  return { dir, root, clock, page, asked, left, said, launcher, make, updater: make(how.version ?? '0.5.2'), kept: () => readdir(join(dir, 'update')).catch(() => []) }
}

test('a version is newer by its numbers, and one that is not a version never is', () => {
  assert.ok(isNewer('0.5.10', '0.5.9') && isNewer('0.6.0', '0.5.9') && isNewer('1.0.0', '0.99.99'))
  assert.ok(!isNewer('0.5.2', '0.5.2') && !isNewer('0.5.1', '0.5.2') && !isNewer('0.5.3-beta', '0.5.2') && !isNewer('', '0.5.2'))
})

test('a list is believed with either of our keys, and with nobody else\'s', () => {
  assert.equal(openList(sealed(list(), ours), keys).version, '0.5.3')
  assert.equal(openList(sealed(list(), spare), keys).version, '0.5.3')
  assert.throws(() => openList(sealed(list(), theirs), keys), Refused)
  const good = JSON.parse(sealed(list(), ours))
  const changed = Buffer.from(Buffer.from(good.list, 'base64').toString().replace('0.5.3', '0.5.4')).toString('base64')
  assert.throws(() => openList(JSON.stringify({ ...good, list: changed }), keys), Refused)
  assert.throws(() => openList(JSON.stringify({ ...good, signature: '' }), keys), Refused)
  for (const text of ['', '{}', 'null', '<html>']) assert.throws(() => openList(text, keys), Refused, text)
  assert.throws(() => openList(sealed(list(), ours), []), Refused, 'a program without a key believes nobody')
  assert.throws(() => openList(sealed(list('0.5.3-trial'), ours), keys), Refused, 'even a signed trial is not a published update')
})

test('it looks, downloads and installs, one step for each time it is told', async (t) => {
  const it = await place(t)
  assert.deepEqual(await it.updater.look(), { at: 'found', version: '0.5.3', size: program.length, ask: true, daily: true })
  assert.deepEqual(it.asked.map((a) => a.url), ['/updates/latest.json'], 'looking downloads nothing else')
  assert.deepEqual(await it.updater.download(), { at: 'ready', version: '0.5.3', ask: false, daily: true })
  assert.deepEqual(it.asked[1], { url: '/v0.5.3/Shelfworn-Setup.exe', agent: 'Shelfworn', cookie: undefined }, 'who asks says only its name')
  assert.equal(it.left.length, 0, 'downloading opens nothing')
  assert.deepEqual(await it.updater.install(), { at: 'installing', daily: true })
  assert.deepEqual(it.left, [{ file: join(it.dir, 'update', 'Shelfworn-Setup.exe'), args: ['--updated', '/S', '--force-run'] }])
  assert.deepEqual(await readFile(it.left[0].file), program)
  // It opens again as the new one: nothing of the update is left.
  assert.deepEqual(await it.make('0.5.3').settle(), { at: 'idle', daily: true })
  assert.deepEqual(await it.kept(), [])
})

test('the same version, or an older one that was once signed, is not offered', async (t) => {
  for (const version of ['0.5.2', '0.5.1']) {
    const it = await place(t, { sealed: sealed(list(version), ours) })
    assert.deepEqual(await it.updater.look(), { at: 'current', daily: true })
    assert.deepEqual(await it.updater.download(), { at: 'current', daily: true }, 'and cannot be downloaded')
    assert.equal(it.asked.length, 1)
  }
})

test('whoever has the release page and not the key is refused before anything is downloaded', async (t) => {
  const it = await place(t, { sealed: sealed(list('9.0.0', Buffer.from('evil')), theirs), file: Buffer.from('evil') })
  assert.deepEqual(await it.updater.look(), { at: 'trouble', what: 'refused', daily: true })
  await it.updater.download()
  await it.updater.install()
  assert.equal(it.asked.length, 1)
  assert.equal(it.left.length, 0)
})

test('a file that was changed, is longer, or came by half is deleted and never opened', async (t) => {
  const other = Buffer.from(program)
  other[1234] ^= 1
  for (const [how, what] of /** @type {const} */ ([[{ file: other }, 'broken'], [{ file: Buffer.concat([program, Buffer.from('x')]) }, 'broken'], [{ file: program.subarray(0, 1000) }, 'broken'], [{ cut: 1000 }, 'away']])) {
    const it = await place(t, how)
    await it.updater.look()
    assert.deepEqual(await it.updater.download(), { at: 'trouble', what, daily: true })
    assert.deepEqual(await it.kept(), [])
    await it.updater.install()
    assert.equal(it.left.length, 0)
  }
})

test('a file changed after it was downloaded is not opened either', async (t) => {
  const it = await place(t)
  await it.updater.look()
  await it.updater.download()
  const other = Buffer.from(program)
  other[0] ^= 1
  await writeFile(join(it.dir, 'update', 'Shelfworn-Setup.exe'), other)
  assert.deepEqual(await it.updater.install(), { at: 'trouble', what: 'broken', daily: true })
  assert.equal(it.left.length, 0)
  assert.deepEqual(await it.kept(), [])
})

test('a portable takes the place of its own file, whatever it is called', async (t) => {
  const it = await place(t, { kind: 'portable' })
  await it.updater.look()
  await it.updater.download()
  assert.deepEqual(await it.updater.install(), { at: 'installing', daily: true })
  assert.deepEqual(it.left, [{ file: it.launcher, args: [] }])
  assert.deepEqual(await readFile(it.launcher), program)
  await it.make('0.5.3').settle()
  assert.deepEqual((await readdir(it.dir)).sort(), ['My Shelfworn.exe', 'update.json'], 'and only what is kept from one day to the next')
})

test('whenever the power goes while a portable is put in place, there is a whole one under its usual name', async (t) => {
  const it = await place(t, { kind: 'portable' })
  await it.updater.look()
  await it.updater.download()
  const child = fileURLToPath(new URL('fixtures/killed-install.mjs', import.meta.url))
  for (let step = 1, over = false; !over; step++) {
    const dir = join(it.dir, `cut ${step}`)
    const launcher = join(dir, 'My Shelfworn.exe')
    await cp(join(it.dir, 'update'), join(dir, 'update'), { recursive: true })
    await writeFile(launcher, 'the old one')
    const { stdout } = spawnSync(process.execPath, [child, join(dir, 'update'), launcher, keys[0], String(step)], { encoding: 'utf8' })
    over = stdout.trim() === 'installing'
    assert.ok(over || stdout === '', stdout)
    const there = await readFile(launcher).catch(() => null)
    assert.ok(there, `after step ${step} there is nothing under its name`)
    assert.ok(there.equals(program) || (!over && String(there) === 'the old one'), `after step ${step} it is not whole`)
    assert.ok(step < 20)
  }
})

test('a portable whose own file cannot be moved stays as it was', async (t) => {
  const it = await place(t, { kind: 'portable' })
  await it.updater.look()
  await it.updater.download()
  // A folder with something in it cannot be replaced, as a file that is held cannot.
  await rm(it.launcher)
  await mkdir(it.launcher)
  await writeFile(join(it.launcher, 'x'), 'the old one')
  assert.deepEqual(await it.updater.install(), { at: 'trouble', what: 'failed', daily: true })
  assert.equal(await readFile(join(it.launcher, 'x'), 'utf8'), 'the old one')
  assert.equal(it.left.length, 0)
})

test('an update that did not end is said when the old one opens again', async (t) => {
  const it = await place(t)
  await it.updater.look()
  await it.updater.download()
  await it.updater.install()
  assert.deepEqual(await it.make('0.5.2').settle(), { at: 'trouble', what: 'unfinished', daily: true })
  assert.deepEqual(await it.make('0.5.2').settle(), { at: 'idle', daily: true }, 'and only once')
})

test('a mark of an update that was cut short, or is no mark at all, never keeps the program from opening', async (t) => {
  for (const [why, text] of [['empty', ''], ['cut', '{"to":"0.5'], ['zeros', '\0\0\0\0'], ['another thing', '7'], ['nothing', 'null']]) {
    const it = await place(t, { kind: 'portable' })
    await it.updater.look()
    await it.updater.download()
    await writeFile(join(it.dir, 'update', 'going.json'), text)
    const again = it.make('0.5.2')
    assert.deepEqual(await again.settle(), { at: 'trouble', what: 'unfinished', daily: true }, why)
    assert.deepEqual(await it.kept(), [], 'and it is not there the next time')
    assert.equal((await again.look()).at, 'found')
  }
})

test('once a version was seen, a list of one before it is not taken, also after it is opened again', async (t) => {
  const it = await place(t, { sealed: sealed(list('0.5.5'), ours) })
  await it.updater.daily()
  it.page.sealed = sealed(list('0.5.4'), ours)
  assert.deepEqual(await it.updater.look(), { at: 'trouble', what: 'older', daily: true })
  const again = it.make('0.5.2')
  await again.settle()
  assert.deepEqual(await again.look(), { at: 'trouble', what: 'older', daily: true })
  it.clock.day = '2026-12-29'
  assert.equal((await again.daily()).at, 'trouble', 'by itself it says nothing new')
  assert.equal(it.asked.filter(({ url }) => url !== '/updates/latest.json').length, 0, 'and nothing is downloaded')
  // The same one, and the one after it, are good.
  it.page.sealed = sealed(list('0.5.5'), spare)
  assert.equal((await again.look()).at, 'found')
  it.page.sealed = sealed(list('0.5.6'), ours)
  assert.equal((/** @type {any} */ (await again.look())).version, '0.5.6')
  // Whoever has the one that was seen has the latest, whatever comes.
  it.page.sealed = sealed(list('0.5.4'), ours)
  const there = it.make('0.5.6')
  await there.settle()
  assert.equal((await there.look()).at, 'current')
})

test('what is kept of the highest version, missing or damaged, neither keeps it from opening nor holds back a good update', async (t) => {
  const higher = sealed(list('9.0.0'), ours)
  for (const [why, seen] of /** @type {[string, unknown][]} */ ([
    ['missing', undefined], ['a number', '9999.0.0'], ['of another kind', 7], ['nothing', null], ['cut', higher.slice(0, 90)],
    ['of somebody else', sealed(list('9.0.0'), theirs)], ['with one letter changed', higher.replace(/"list":"(.)/, (_, c) => `"list":"${c === 'e' ? 'f' : 'e'}`)]
  ])) {
    const it = await place(t)
    await writeFile(join(it.dir, 'update.json'), JSON.stringify({ day: 'another', seen }))
    await it.updater.settle()
    assert.deepEqual(await it.updater.daily(), { ...found, ask: true, daily: true }, why)
  }
  const it = await place(t)
  await writeFile(join(it.dir, 'update.json'), '{"day":"2026-1')
  await it.updater.settle()
  assert.equal((await it.updater.look()).at, 'found')
})

test('without a connection it says so', async (t) => {
  const it = await place(t)
  const gone = createUpdater({ source: { list: 'http://127.0.0.1:1/', files: '', keys }, version: '0.5.2', kind: 'setup', folder: join(it.dir, 'update'), fetch, leave: () => assert.fail('it left') })
  assert.deepEqual(await gone.look(), { at: 'trouble', what: 'away', daily: true })
})

const found = { at: 'found', version: '0.5.3', size: program.length }

test('by itself it looks once a day, however many times it is opened', async (t) => {
  const it = await place(t)
  assert.deepEqual(await it.updater.daily(), { ...found, ask: true, daily: true })
  await it.updater.daily()
  const again = it.make('0.5.2')
  await again.settle()
  assert.deepEqual(await again.daily(), { at: 'idle', daily: true })
  assert.equal(it.asked.length, 1, 'two openings the same day are one request')
  it.clock.day = '2026-12-29'
  assert.equal((await again.daily()).at, 'found')
  assert.equal(it.asked.length, 2)
})

test('turned off it makes no request, the next days neither, and it can still be told to look', async (t) => {
  const it = await place(t)
  assert.deepEqual(await it.updater.turn(false), { at: 'idle', daily: false })
  await it.updater.daily()
  it.clock.day = '2026-12-30'
  const again = it.make('0.5.2')
  await again.settle()
  assert.deepEqual(await again.daily(), { at: 'idle', daily: false })
  assert.equal(it.asked.length, 0)
  assert.deepEqual(await again.look(), { ...found, ask: true, daily: false })
  await again.turn(true)
  it.clock.day = '2026-12-31'
  await again.daily()
  assert.equal(it.asked.length, 2)
})

test('a version that was not wanted is not asked about again, and the one after it is', async (t) => {
  const it = await place(t)
  await it.updater.daily()
  assert.deepEqual(await it.updater.skip(), { ...found, ask: false, daily: true })
  it.clock.day = '2026-12-29'
  const again = it.make('0.5.2')
  await again.settle()
  assert.deepEqual(await again.daily(), { ...found, ask: false, daily: true }, 'it is there in Settings, and nobody is asked')
  assert.equal((/** @type {any} */ (await again.look())).ask, true, 'whoever looks for it wants to know')
  it.page.sealed = sealed(list('0.5.4'), ours)
  it.clock.day = '2026-12-30'
  const later = it.make('0.5.2')
  await later.settle()
  assert.equal((/** @type {any} */ (await later.daily())).ask, true)
})

test('"Not now" is kept though its file is held for a moment, and whoever closes can wait for it', async (t) => {
  const it = await place(t)
  const book = join(it.dir, 'update.json')
  await it.updater.daily()
  // A folder in its place refuses the write as an antivirus does.
  await rm(book)
  await mkdir(book)
  void it.updater.skip()
  setTimeout(() => void rmdir(book), 150)
  await it.updater.written()
  const { day, skipped } = JSON.parse(await readFile(book, 'utf8'))
  assert.deepEqual([day, skipped], ['2026-12-28', '0.5.3'])
})

/** A reader that finds the file held so many times. @param {number} times @returns {(path: string) => Promise<string>} */
const heldFor = (times) => async (path) => {
  if (times-- > 0) throw Object.assign(new Error('held'), { code: 'EBUSY' })
  return readFile(path, 'utf8')
}

test('what was kept is read though its file is held for a moment as it opens', async (t) => {
  const it = await place(t)
  await it.updater.daily()
  await it.updater.skip()
  it.clock.day = '2026-12-29'
  const again = it.make('0.5.2', heldFor(2))
  await again.settle()
  assert.deepEqual(await again.daily(), { ...found, ask: false, daily: true })
})

test('what was kept and cannot be read is not written over, and it does not look by itself', async (t) => {
  const it = await place(t)
  const book = join(it.dir, 'update.json')
  await it.updater.daily()
  await it.updater.skip()
  const was = await readFile(book, 'utf8')
  it.clock.day = '2026-12-29'
  const again = it.make('0.5.2', heldFor(8))
  await again.settle()
  const before = it.asked.length
  assert.equal((await again.daily()).at, 'idle')
  assert.equal(it.asked.length, before)
  assert.equal(await readFile(book, 'utf8'), was)
  await again.turn(false)
  assert.deepEqual(JSON.parse(await readFile(book, 'utf8')), { ...JSON.parse(was), off: true }, 'what is said later is added to it')
})

test('by itself it says nothing of a connection there is not, of one that never ends, nor of a list that is not ours', async (t) => {
  const it = await place(t, { slow: 3000 })
  const began = performance.now()
  assert.deepEqual(await it.updater.daily(), { at: 'idle', daily: true })
  assert.ok(performance.now() - began < 2500, 'it is given up')
  assert.deepEqual(it.said, [], 'and nothing is said meanwhile')
  const other = await place(t, { sealed: sealed(list('9.0.0'), theirs) })
  assert.deepEqual(await other.updater.daily(), { at: 'idle', daily: true })
  assert.deepEqual(other.said, [])
  const gone = createUpdater({ source: { list: 'http://127.0.0.1:1/', files: '', keys }, version: '0.5.2', kind: 'setup', folder: join(it.dir, 'gone'), fetch, leave: () => assert.fail('it left') })
  assert.deepEqual(await gone.daily(), { at: 'idle', daily: true })
})

test('where it cannot write down that it looked, it does not look', async (t) => {
  const it = await place(t)
  const nowhere = createUpdater({ source: { list: `${it.root}/updates/latest.json`, files: '', keys }, version: '0.5.2', kind: 'setup', folder: join(it.dir, 'My Shelfworn.exe', 'update'), fetch, leave: () => assert.fail('it left') })
  assert.deepEqual(await nowhere.daily(), { at: 'idle', daily: true })
  assert.equal(it.asked.length, 0)
})

test('one that was downloaded and never had its moment is asked about the next time, without downloading it again', async (t) => {
  const it = await place(t)
  await it.updater.look()
  await it.updater.download()
  const again = it.make('0.5.2')
  assert.deepEqual(await again.settle(), { at: 'ready', version: '0.5.3', ask: true, daily: true })
  assert.equal((await again.install()).at, 'installing')
  assert.equal(it.asked.length, 2)
  // Not if it is no longer newer, nor if somebody else signed what is there.
  const other = await place(t)
  await other.updater.look()
  await other.updater.download()
  assert.deepEqual(await other.make('0.5.3').settle(), { at: 'idle', daily: true })
  assert.deepEqual(await other.kept(), [])
})
