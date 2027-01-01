import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { test } from 'node:test'
import { about as aboutHere, createSender, doorFor } from '../desktop/usage.mjs'
import { clean, LIST, OFF, startsOff, weekOf } from '../src/usage-list.js'
import { createUsage } from '../src/usage.js'

const about = JSON.parse(readFileSync('package.json', 'utf8'))
const HERE = { zone: 'America/Asuncion', country: 'PY' }
const SPAIN = { zone: 'Europe/Madrid', country: 'ES' }
const DAY = 86400000
const MONDAY = new Date(2027, 0, 4, 10, 17, 33).getTime()
const WORDS = ['Zarzamora', 'Quetzalcoatl', 'Murcielago', 'Xilofonista']
/** Lets what was promised be kept. */
const turnOver = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

/** One device, with a clock of its own, which goes on being the same when it is opened again. @param {{ zone?: string, country?: string, answers?: string }} [where] */
function device(where = HERE) {
  const kept = new Map()
  const it = {
    time: MONDAY, where, answers: 'sent', stopped: 0, kept,
    /** @type {any[][]} */
    sent: [],
    /** @type {(() => void)[]} */
    waiting: [],
    /** @type {ReturnType<typeof createUsage>} */
    usage: /** @type {any} */ (null),
    async open() {
      it.waiting = []
      it.usage = createUsage({
        bridge: { app: 'installed', version: '0.5.4', system: 'Windows 11', get country() { return it.where.country ?? '' }, send: async (notices) => { it.sent.push(structuredClone(notices)); return /** @type {'sent'} */ (it.answers) }, stop: () => void it.stopped++ },
        keep: { get: async (key) => structuredClone(kept.get(key)), put: async (key, value) => void kept.set(key, structuredClone(value)) },
        mark: { get: () => kept.has('opening'), set: (on) => void (on ? kept.set('opening', true) : kept.delete('opening')) },
        zone: () => it.where.zone ?? '', now: () => it.time, after: (_, what) => { it.waiting.push(what); return it.waiting.length }, random: () => 0.5
      })
      await it.usage.begin()
      return it.usage
    },
    async minute() {
      for (const what of it.waiting.splice(0)) what()
      await turnOver()
    },
    all: () => it.sent.flat()
  }
  return it
}
/** The first screen, and the folder is chosen. @param {ReturnType<typeof device>} d */
async function begins(d) {
  const usage = await d.open()
  usage.fresh()
  await turnOver()
  usage.leave()
}
/** Opens it, uses it, and closes it. @param {ReturnType<typeof device>} d */
async function useIt(d) {
  const usage = await d.open()
  usage.shelf(1500)
  for (const [name, value, file] of /** @type {[string, string, string?][]} */ ([['opened', 'music'], ['first', 'song'], ['view', 'wave'], ['feature', 'search'], ['error', 'format', 'WMA']])) usage.note(name, value, file)
  await turnOver()
  await d.minute()
  usage.leave()
}

// --- Where it starts off -------------------------------------------------------------------------------

test('in Europe, Canada, South Korea and China it starts off, by the zone or by the country', () => {
  for (const zone of ['Europe/Madrid', 'Europe/London', 'Europe/Zurich', 'Europe/Istanbul', 'Atlantic/Reykjavik', 'Atlantic/Canary', 'Atlantic/Azores', 'Atlantic/Madeira', 'Africa/Ceuta', 'Arctic/Longyearbyen', 'Asia/Nicosia', 'America/Cayenne', 'America/Martinique', 'America/Guadeloupe', 'Indian/Reunion', 'Indian/Mayotte', 'America/Toronto', 'America/Montreal', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Regina', 'America/Halifax', 'America/St_Johns', 'America/Iqaluit', 'America/Whitehorse', 'America/Dawson_Creek', 'Canada/Eastern', 'Asia/Seoul', 'Asia/Shanghai', 'Asia/Urumqi']) assert.equal(startsOff(zone, 'PY'), true, zone)
  for (const country of ['ES', 'FR', 'DE', 'IE', 'NO', 'IS', 'LI', 'CH', 'GB', 'TR', 'CY', 'RE', 'CA', 'KR', 'CN', 'es']) assert.equal(startsOff('America/Asuncion', country), true, country)
  for (const [zone, country] of [['America/Asuncion', 'PY'], ['America/New_York', 'US'], ['America/Argentina/Buenos_Aires', 'AR'], ['Asia/Tokyo', 'JP'], ['Australia/Sydney', 'AU'], ['Africa/Lagos', 'NG'], ['America/Detroit', 'US'], ['America/Anchorage', 'US'], ['America/Sao_Paulo', 'BR'], ['America/Lima', '']]) assert.equal(startsOff(zone, country), false, zone)
})

test('with no zone, or one that is nowhere, it starts off', () => {
  for (const zone of ['', undefined, null, 'UTC', 'GMT', 'Etc/UTC', 'Etc/GMT+3', 'Nowhere', 'EST']) assert.equal(startsOff(zone, 'PY'), true, String(zone))
})

test('the privacy page names every place where it starts off, and the others lead to it', () => {
  const privacy = readFileSync('docs/privacy.md', 'utf8')
  const section = privacy.slice(privacy.indexOf('## Telemetry')).split('\n## ')[0]
  for (const { name } of OFF) assert.ok(section.includes(name), name)
  for (const file of ['README.md', 'README.es.md', 'docs/guide.md', 'docs/guide.es.md']) assert.match(readFileSync(file, 'utf8'), /privacy\.md#telemetry\)/, file)
})

// --- What the person says ------------------------------------------------------------------------------

test('what a person chose counts more than where they are', async () => {
  const spain = device(SPAIN)
  await spain.open()
  assert.equal(spain.usage.on(), false)
  await spain.usage.turn(true)
  await useIt(spain)
  assert.ok(spain.sent.length, 'turned on in Spain, it sends')

  const here = device()
  await here.open()
  assert.equal(here.usage.on(), true)
  await here.usage.turn(false)
  for (let week = 0; week < 3; week++, here.time += 7 * DAY) await useIt(here)
  assert.equal(here.sent.length, 0, 'turned off in Paraguay, it does not')
})

test('it is on from the start, for whoever begins and for whoever updates', async () => {
  for (const [fresh, tenure] of /** @type {const} */ ([[true, 'first week'], [false, 'before']])) {
    const d = device()
    if (fresh) await begins(d)
    await d.open()
    assert.equal(d.usage.on(), true)
    d.usage.leave()
    await useIt(d)
    assert.ok(d.sent.length)
    assert.ok(d.all().every((n) => n.tenure === tenure), tenure)
  }
})

test('whoever had it before and is left with no collection does not begin again', async () => {
  const d = device()
  await useIt(d)
  await begins(d)
  d.time += 7 * DAY
  await useIt(d)
  assert.ok(d.all().every((n) => n.tenure === 'before'))
})

test('where it starts off, nothing leaves until it is turned on', async () => {
  for (const where of [SPAIN, { zone: 'America/Asuncion', country: 'ES' }, { zone: 'Europe/Madrid', country: 'PY' }, { zone: '', country: 'PY' }, { zone: 'UTC', country: '' }, { zone: 'America/Toronto', country: 'CA' }, { zone: 'Asia/Seoul', country: 'KR' }]) {
    const d = device(where)
    const usage = await d.open()
    usage.fresh()
    for (let week = 0; week < 5; week++, d.time += 7 * DAY) await useIt(d)
    assert.equal(d.sent.length, 0, JSON.stringify(where))
    assert.equal(d.kept.size, 0, 'and nothing was counted')
    await d.usage.turn(true)
    await useIt(d)
    assert.ok(d.sent.length)
  }
})

test('only where it starts off is the person asked, and no answer is made for them', async () => {
  for (const [zone, country, asked] of /** @type {const} */ ([['Europe/Madrid', 'ES', true], ['America/Toronto', 'CA', true], ['Asia/Seoul', 'KR', true], ['', 'PY', true], ['UTC', '', true], ['America/Asuncion', 'PY', false], ['America/Sao_Paulo', 'BR', false], ['America/New_York', 'US', false]])) {
    const d = device({ zone, country })
    const opening = d.open()
    assert.equal(d.usage.asks(), false, 'not before it is known what they chose')
    await opening
    assert.deepEqual([d.usage.asks(), d.usage.on()], [asked, !asked], zone)
  }
})

test('left as it is, the box is a no, and is not seen again', async () => {
  const d = device(SPAIN)
  const usage = await d.open()
  usage.fresh()
  await usage.turn(false) // what going on without a tick says
  for (let week = 0; week < 3; week++, d.time += 7 * DAY) {
    await useIt(d)
    assert.equal(d.usage.asks(), false)
  }
  assert.equal(d.sent.length, 0)
  assert.deepEqual(d.kept.get('usage'), { choice: false })
})

test('ticked in the first screen it is on, of somebody who begins, and is not asked again', async () => {
  const d = device(SPAIN)
  const usage = await d.open()
  usage.fresh()
  await usage.turn(true)
  assert.deepEqual([usage.on(), usage.asks(), d.sent.length], [true, false, 0])
  usage.leave()
  await useIt(d)
  assert.ok(d.sent.length)
  assert.ok(d.all().every((n) => n.tenure === 'first week'))
  assert.equal(d.usage.asks(), false)
})

test('whoever already chose in Settings is not asked, nor where what they chose cannot be read', async () => {
  for (const choice of [true, false]) {
    const d = device(SPAIN)
    d.kept.set('usage', { choice })
    await d.open()
    assert.equal(d.usage.asks(), false)
  }
  const held = createUsage({
    bridge: { app: 'installed', version: '0.5.4', system: 'Windows 11', country: 'ES', send: async () => 'sent', stop() {} },
    keep: { get: async () => { throw new Error('held') }, put: async () => {} }, mark: { get: () => false, set() {} }, zone: () => 'Europe/Madrid'
  })
  await held.begin()
  assert.equal(held.asks(), false)
  const closed = createUsage({ bridge: null, keep: { get: async () => null, put: async () => {} }, mark: { get: () => false, set() {} }, zone: () => 'Europe/Madrid' })
  await closed.begin()
  assert.equal(closed.asks(), false, 'with nowhere to send it, nobody is asked')
})

test('whoever goes to Europe without having chosen stops sending', async () => {
  const d = device()
  await useIt(d)
  const before = d.sent.length
  d.where = SPAIN
  for (let week = 0; week < 3; week++) { d.time += 7 * DAY; await useIt(d) }
  assert.equal(d.sent.length, before)
  assert.deepEqual(d.kept.get('usage'), {})
})

test('turning it off deletes what was kept and stops what was on its way', async () => {
  const d = device()
  await useIt(d)
  const before = d.sent.length
  const usage = await d.open()
  usage.shelf(1000)
  usage.note('view', 'crate')
  usage.turn(false)
  await turnOver()
  assert.deepEqual(d.kept.get('usage'), { choice: false })
  assert.equal(d.kept.has('opening'), false)
  assert.equal(d.stopped, 1)
  assert.deepEqual(usage.last(), [])
  await d.minute()
  for (let week = 0; week < 5; week++, d.time += 7 * DAY) await useIt(d)
  assert.equal(d.sent.length, before)
})

test('a choice made before what was kept is read is not written over by it', async () => {
  const d = device()
  /** @type {(value: unknown) => void} */
  let answer = () => {}
  const usage = createUsage({
    bridge: { app: 'installed', version: '0.5.4', system: 'Windows 11', country: 'PY', send: async () => 'sent', stop() {} },
    keep: { get: () => new Promise((done) => { answer = done }), put: async (key, value) => void d.kept.set(key, value) }, mark: { get: () => false, set() {} },
    zone: () => 'America/Asuncion', now: () => MONDAY, after: () => 0
  })
  const begun = usage.begin()
  usage.turn(false)
  answer({ choice: true })
  await begun
  await turnOver()
  assert.equal(usage.on(), false)
  assert.equal(d.kept.get('usage').choice, false)
})

test('what cannot be read is taken for a no, and nothing leaves', async () => {
  let sent = 0
  /** @type {(() => void)[]} */
  const waiting = []
  const usage = createUsage({
    bridge: { app: 'installed', version: '0.5.4', system: 'Windows 11', country: 'PY', send: async () => { sent++; return 'sent' }, stop() {} },
    keep: { get: async () => { throw new Error('held') }, put: async () => {} }, mark: { get: () => false, set() {} },
    zone: () => 'America/Asuncion', now: () => MONDAY, after: (_, what) => waiting.push(what)
  })
  await usage.begin()
  usage.shelf(1000)
  usage.note('view', 'wave')
  for (const what of waiting) what()
  await turnOver()
  assert.equal(sent, 0)
  assert.equal(usage.on(), false)
})

// --- What leaves ---------------------------------------------------------------------------------------

test('only what is in the list leaves, whatever is said of a collection full of words of its own', async () => {
  const d = device()
  await begins(d)
  for (let day = 0; day < 15; day++, d.time += DAY) {
    const usage = await d.open()
    usage.shelf(900)
    for (const word of WORDS) {
      for (const name of [...Object.keys(LIST), word, 'constructor', '__proto__']) usage.note(name, word, word)
      usage.note('error', 'format', `C:\\${word}\\${word}.flac`)
      usage.note('error', `EACCES: C:\\${word}`, 'flac')
    }
    usage.note('view', 'wave')
    await turnOver()
    await d.minute()
    usage.leave()
  }
  const said = JSON.stringify([d.sent, [...d.kept]])
  for (const word of WORDS) assert.ok(!said.toLowerCase().includes(word.toLowerCase()), word)
  assert.ok(d.all().some((n) => n.name === 'view' && n.value === 'wave'))
  for (const notice of d.all()) {
    assert.deepEqual(Object.keys(notice).filter((key) => key !== 'file').sort(), ['app', 'name', 'system', 'tenure', 'value', 'version', 'week'])
    assert.ok(LIST[notice.name].includes(notice.value), `${notice.name} ${notice.value}`)
    assert.deepEqual(clean(notice), notice)
  }
})

test('a notice with anything else in it is not one', () => {
  const good = { name: 'view', value: 'wave', week: '2027-01-04', app: 'installed', version: '0.5.4', system: 'Windows 11', tenure: 'before' }
  assert.deepEqual(clean(good), good)
  assert.deepEqual(clean({ ...good, title: 'Zarzamora' }), good, 'what is not known is left out')
  for (const wrong of [{ name: 'title' }, { value: 'Zarzamora' }, { week: '2027-01-05' }, { week: '2027-01-04T10:17' }, { week: 1 }, { app: 'x' }, { version: '0.5.4 of Ana' }, { system: 'Redmi Note 12' }, { tenure: '37 days' }, { value: ['wave'] }]) assert.equal(clean({ ...good, ...wrong }), null, JSON.stringify(wrong))
  for (const wrong of [null, undefined, 'view', 3, []]) assert.equal(clean(wrong), null)
  assert.equal(clean({ ...good, name: 'error', value: 'format', file: 'flac' })?.file, 'flac')
  assert.equal(clean({ ...good, name: 'error', value: 'format', file: 'Zarzamora.flac' })?.file, 'other')
  assert.equal('file' in /** @type {object} */ (clean({ ...good, file: 'flac' })), false, 'only an error has a kind of file')
})

test('two notices have nothing in common but version, system, how long ago it began and the week', async () => {
  const d = device()
  await begins(d)
  await useIt(d)
  d.time += 8 * DAY + 3723456
  await useIt(d)
  const text = JSON.stringify(d.sent)
  assert.ok(!/\d\d:\d\d|\d{6,}|[0-9a-f]{8}-/.test(text), 'neither an hour, nor a long number, nor an id')
  for (const { week } of d.all()) assert.equal(new Date(`${week}T00:00:00Z`).getUTCDay(), 1, 'a Monday')
  for (const batch of d.sent) {
    const facts = batch.map(({ name, value, file, week }) => [name, value, file, week].join())
    assert.equal(new Set(facts).size, facts.length, 'each fact once')
    for (const notice of batch) assert.equal(typeof notice.value, 'string', 'one fact in each')
  }
  // What goes out of the PC, as it is written there.
  const { sender, asked, close } = await listener()
  await sender.send(d.all())
  const [one] = JSON.parse(asked[0].body)
  assert.deepEqual(Object.keys(one.payload).sort(), ['data', 'hostname', 'name', 'timestamp', 'url', 'website'])
  for (const { payload } of JSON.parse(asked[0].body)) assert.equal((payload.timestamp - 4.5 * 86400) % (7 * 86400), 0, 'midday of a Monday: with midnight it was still Sunday in America, the week before')
  await close()
})

test('ten devices for three weeks are ten a week', async () => {
  /** @type {any[]} */
  const all = []
  for (let i = 0; i < 10; i++) {
    const d = device()
    for (let day = 0; day < 21; day++, d.time += DAY) for (let times = 0; times <= i % 3; times++) await useIt(d)
    all.push(...d.all())
  }
  const used = all.filter((n) => n.name === 'used')
  assert.deepEqual(['2027-01-04', '2027-01-11', '2027-01-18'].map((week) => used.filter((n) => n.week === week).length), [10, 10, 10])
  const days = all.filter((n) => n.name === 'days')
  assert.deepEqual([...new Set(days.map((n) => n.value))], ['4-7'])
  assert.equal(days.length, 20, 'the third week is told in the fourth')
})

test('how long ago it began is told roughly, and the first song only of whoever began with it', async () => {
  const d = device()
  await begins(d)
  const seen = []
  for (let week = 0; week < 14; week++, d.time += 7 * DAY) { await useIt(d); seen.push(d.all().findLast((n) => n.name === 'used').tenure) }
  assert.deepEqual(seen, ['first week', ...Array(3).fill('2-4'), ...Array(8).fill('5-12'), '13+', '13+'])
  assert.deepEqual(d.all().filter((n) => n.name.startsWith('first')).map((n) => [n.name, n.value]).sort(), [['first', 'song'], ['first-took', '5 min']])
  const old = device()
  await useIt(old)
  assert.deepEqual(old.all().filter((n) => n.name.startsWith('first')), [])
  assert.ok(old.all().every((n) => n.tenure === 'before'))
})

test('an opening that never got to the shelf is told the next time, and one that was closed is not', async () => {
  const d = device()
  await useIt(d)
  const told = () => d.all().filter((n) => n.name === 'error' && n.value === 'no shelf').length
  await d.open()
  d.usage.leave()
  await useIt(d)
  assert.equal(told(), 0)
  await d.open() // and it dies
  await useIt(d)
  assert.equal(told(), 1)
})

test('the first screen has no shelf to get to: left there, nothing is told of it', async () => {
  for (const late of [false, true]) {
    const d = device()
    const opening = d.open()
    if (late) await opening
    d.usage.fresh()
    await opening
    assert.equal(d.kept.has('opening'), false)
    await useIt(d)
    assert.deepEqual(d.all().filter((n) => n.name === 'error' && n.value === 'no shelf'), [])
    assert.ok(d.all().every((n) => n.tenure === 'first week'))
  }
})

test('no more than five errors a week', async () => {
  const d = device()
  await d.open()
  d.usage.shelf(1000)
  for (const file of ['mp3', 'flac', 'm4a', 'ogg', 'opus', 'wav', 'aiff']) for (let i = 0; i < 9; i++) d.usage.note('error', 'format', file)
  await turnOver()
  await d.minute()
  assert.equal(d.all().filter((n) => n.name === 'error').length, 5)
})

test('with no connection it is tried at the next opening, and what may have got there is not sent twice', async () => {
  const d = device()
  d.answers = 'away'
  await useIt(d)
  const [lost] = d.sent
  assert.deepEqual(d.usage.last(), [], 'what did not leave is not said to have')
  d.answers = 'sent'
  await useIt(d)
  const key = (/** @type {any} */ n) => JSON.stringify(n)
  for (const notice of lost) assert.ok(d.sent[1].some((n) => key(n) === key(notice)))
  await useIt(d)
  assert.equal(d.sent.length, 2, 'nothing new, nothing sent')
  assert.deepEqual(d.usage.last(), d.sent[1])
})

test('nothing is sent before the shelf is seen', async () => {
  const d = device()
  const usage = await d.open()
  usage.note('view', 'wave')
  await turnOver()
  assert.equal(d.waiting.length, 0)
  await d.minute()
  assert.equal(d.sent.length, 0)
  usage.shelf(1000)
  await turnOver()
  assert.equal(d.sent.length, 0, 'nor at once')
  await d.minute()
  assert.equal(d.sent.length, 1)
})

// --- The way out ----------------------------------------------------------------------------------------

/** Our own server, on this PC. @param {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void} [how] @param {number} [longest] until it is left: short only where that is looked at, as a busy PC takes its time */
async function listener(how = (_, res) => res.end('{}'), longest = 20000) {
  /** @type {{ body: string, headers: import('node:http').IncomingHttpHeaders }[]} */
  const asked = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d)).on('end', () => { asked.push({ body, headers: req.headers }); how(req, res) })
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', () => done(undefined)))
  server.unref() // a check that fails half way does not keep the rest waiting
  const where = { address: `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/`, site: 'made-up' }
  return { asked, where, sender: createSender({ where, fetch, longest }), close: () => { server.closeAllConnections(); return new Promise((done) => server.close(done)) } }
}
const NOTICE = { name: 'view', value: 'wave', week: '2027-01-04', app: 'installed', version: '0.5.4', system: 'Windows 11', tenure: 'before' }

const REAL = { address: 'https://shelfworn.dev/pulse/app', site: 'apps', trial: 'trials' }

test('it goes to one address of our own, where the apps, the trials and the website are kept apart', () => {
  const { address, site, trial } = about.shelfwornUsage
  assert.equal(address, REAL.address)
  for (const id of [site, trial]) assert.match(id, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  assert.notEqual(site, trial)
})

test('only one for people counts as one: what is being made or tried sends nothing, or to the trials', () => {
  const people = { packaged: true, version: '0.5.4', build: null, hidden: false }
  assert.deepEqual(doorFor(REAL, {}, people), { address: REAL.address, site: 'apps' })
  for (const change of [{ packaged: false }, { version: '0.5.4-trial' }, { build: 'abcdef123456' }, { hidden: true }]) {
    assert.equal(doorFor(REAL, {}, { ...people, ...change }), null, JSON.stringify(change))
    assert.deepEqual(doorFor(REAL, { SHELFWORN_USAGE: 'trial' }, { ...people, ...change }), { address: REAL.address, site: 'trials' })
  }
  for (const said of ['', 'apps', 'https://example.com/']) assert.equal(doorFor(REAL, { SHELFWORN_USAGE: said }, people), null, said)
})

test('with no address nothing is asked of the network', async () => {
  let asked = 0
  const sender = createSender({ where: null, fetch: async () => { asked++; throw new Error('asked') } })
  assert.equal(await sender.send([NOTICE]), 'away')
  assert.equal(asked, 0)
})

test('what the page is told of where it runs is in the list', () => {
  const here = { portable: false, version: '0.5.4', release: '10.0.26100', country: 'PY', fell: false }
  for (const [change, app, system] of /** @type {[object, string, string][]} */ ([[{}, 'installed', 'Windows 11'], [{ portable: true }, 'portable', 'Windows 11'], [{ release: '10.0.19045' }, 'installed', 'Windows 10']])) {
    const said = aboutHere({ ...here, ...change })
    assert.deepEqual([said.app, said.system], [app, system])
    assert.ok(clean({ ...NOTICE, app: said.app, version: said.version, system: said.system }))
  }
})

test('the tools can only point it at this same PC', () => {
  assert.deepEqual(doorFor(REAL, { SHELFWORN_USAGE: 'http://127.0.0.1:4000/' }, { packaged: false, version: '0.5.4', build: null, hidden: true }), { address: 'http://127.0.0.1:4000/', site: 'made-up' })
  for (const other of ['https://example.com/', 'http://127.0.0.1.example.com/', 'http://127.0.0.1:4000@example.com/', 'http://localhost:1/', 'http://127.0.0.1:80/../../x y', '', 'trial', undefined]) assert.equal(doorFor(null, { SHELFWORN_USAGE: other }, { packaged: true, version: '0.5.4', build: null, hidden: false }), null, other)
})

test('there is one door: no other file says where it goes', () => {
  /** @param {string} folder @returns {string[]} */
  const files = (folder) => readdirSync(folder).flatMap((name) => { const at = join(folder, name); return name === 'node_modules' || name === 'build' || name === 'test' ? [] : statSync(at).isDirectory() ? files(at) : /\.(m?js|cjs|kt|gradle|html)$/.test(name) ? [at] : [] })
  const all = ['src', 'server', 'desktop', 'android', 'public'].flatMap(files)
  assert.deepEqual(all.filter((at) => readFileSync(at, 'utf8').includes('shelfwornUsage')).map((at) => at.replaceAll('\\', '/')).sort(), ['android/app/build.gradle', 'desktop/main.mjs'])
  for (const at of all) for (const [url] of readFileSync(at, 'utf8').matchAll(/https?:\/\/[\w.-]*shelfworn\.dev[^\s'"`)]*/g)) assert.ok(['https://shelfworn.dev', 'https://shelfworn.dev/discord'].includes(url), `${at}: ${url}`)
})

test('what goes out is looked at again, and has neither cookies nor a name', async () => {
  const { sender, asked, close } = await listener()
  assert.equal(await sender.send([NOTICE, { ...NOTICE, value: 'Zarzamora' }, { ...NOTICE, title: 'Zarzamora' }]), 'sent')
  assert.equal(JSON.parse(asked[0].body).length, 2)
  assert.ok(!asked[0].body.includes('Zarzamora'))
  assert.equal(asked[0].headers['user-agent'], 'Shelfworn')
  assert.equal(asked[0].headers['accept-language'], '*')
  for (const name of ['cookie', 'referer', 'origin']) assert.equal(asked[0].headers[name], undefined)
  await sender.send([{ ...NOTICE, value: 'Zarzamora' }])
  assert.equal(asked.length, 1, 'with nothing right in it, nothing leaves')
  await close()
})

test('a server that does not answer is left after a moment, and counts as sent; one that is not there does not', async () => {
  const mute = await listener(() => {}, 300)
  const from = performance.now()
  assert.equal(await mute.sender.send([NOTICE]), 'sent')
  assert.ok(performance.now() - from < 2000)
  const stopped = mute.sender.send([NOTICE])
  setTimeout(() => mute.sender.stop(), 50)
  assert.equal(await stopped, 'sent')
  await mute.close()
  const gone = await listener()
  await gone.close()
  assert.equal(await gone.sender.send([NOTICE]), 'away')
  for (const code of ['net::ERR_INTERNET_DISCONNECTED', 'net::ERR_NAME_NOT_RESOLVED', 'net::ERR_ADDRESS_UNREACHABLE']) assert.equal(await createSender({ where: mute.where, fetch: async () => { throw new Error(code) } }).send([NOTICE]), 'away', code)
  assert.equal(await createSender({ where: mute.where, fetch: async () => { throw new Error('net::ERR_CONNECTION_RESET') } }).send([NOTICE]), 'sent')
})

test('a week begins on its Monday, by the clock of the person', () => {
  assert.equal(weekOf(new Date(2027, 0, 4, 0, 0).getTime()), '2027-01-04')
  assert.equal(weekOf(new Date(2027, 0, 10, 23, 59).getTime()), '2027-01-04')
  assert.equal(weekOf(new Date(2027, 0, 1).getTime()), '2026-12-28')
})
