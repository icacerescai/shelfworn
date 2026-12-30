// A volume in the hand is always seen: node tools/comics/held.mjs [--seed 1] [--runs 40] [--lying] [--page folder] [--serial id]
// Takes made-up volumes to the hand, reads them and comes back to the hand, over and over, each time after another while,
// in the numbers of a seed: closed as it opens, in the middle of a page, at its last page, twice in a row, with the shelf
// seen another way, with and without wear, after the page was away. Each picture drawn meanwhile has to have the volume in it, and so
// has what is on the screen once it rests. In a hidden browser as a telephone, or with --serial in the trial app that is open on a real one.
// `--page` tries another build of the page, made with `node android/web/build.mjs <folder>`. The volumes are made here, in the page: nobody's own are asked for.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import process from 'node:process'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openDevice } from '../android-page.mjs'
import { openPhone } from '../made-phone.mjs'

const { values } = parseArgs({ options: {
  seed: { type: 'string', default: '1' }, runs: { type: 'string', default: '40' }, serial: { type: 'string' }, app: { type: 'string', default: 'dev.shelfworn.app.trial' }, page: { type: 'string' },
  scale: { type: 'string', default: '1' }, level: { type: 'string' }, discs: { type: 'string', default: '57' }, slow: { type: 'string' }, only: { type: 'string' }, stay: { type: 'boolean' }, again: { type: 'boolean' }, lying: { type: 'boolean' }
} })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Always the same numbers from the same seed. @param {number} seed */
function dice(seed) {
  let s = (seed * 2654435761) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const chance = dice(Number(values.seed))
const between = (/** @type {number} */ a, /** @type {number} */ b) => a + (b - a) * chance()
const one = (/** @type {readonly any[]} */ of) => of[Math.floor(chance() * of.length)]

/** The volumes: short and long, read both ways. Their covers are bright: one that is not seen is told by the light there is. */
const SHELF = Array.from({ length: 44 }, (_, i) => {
  const [pages, rtl] = /** @type {[number, boolean][]} */ ([[4, false], [4, true], [32, false], [190, true], [120, false], [24, false]])[i % 6]
  return { id: `made-up-${i}`, series: `Made up ${i % 11}`, number: Math.floor(i / 11) + 1, title: `Number ${i}`, pages, rtl, mark: `made ${i}` }
})

/** In the page, before anything else: what the library would say of the comics is said here. @param {typeof SHELF} shelf @param {{ slow: number }} how */
function pretend(shelf, { slow }) {
  sessionStorage.setItem('signed', '1')
  const status = { phase: 'ready', read: shelf.length, total: shelf.length, volumes: shelf.length, version: 900001, folders: [] }
  /** One page of each eight is a drawing over two, wider than tall. */
  const WIDE = 2
  /** @type {Map<string, Promise<Blob>>} */
  const drawn = new Map()
  /** As large and as full as a real page. @param {number} v @param {number} n */
  async function draw(v, n) {
    const [w, h] = n === WIDE ? [2050, 1400] : [1400, 2050]
    const c = new OffscreenCanvas(w, h)
    const g = /** @type {OffscreenCanvasRenderingContext2D} */ (c.getContext('2d'))
    g.fillStyle = n ? '#f4f0e6' : `hsl(${(v * 47) % 360} 80% 62%)`
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `hsl(${(i * 53 + n * 31 + v * 47) % 360} 70% ${55 + (i % 30)}%)`
      g.fillRect((i * 317 + n * 71) % w, (i * 211 + v * 97) % h, 24 + (i % 60), 18 + (i % 47))
    }
    g.fillStyle = '#fff'
    g.font = '900 420px sans-serif'
    g.fillText(String(n || v), 160, 900)
    return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
  }
  const page = (/** @type {number} */ v, /** @type {number} */ n) => {
    // A volume's own cover, and a few pages that all have.
    const key = n ? `page ${n % 8}` : `cover ${v}`
    const was = drawn.get(key) ?? draw(n ? 0 : v, n % 8 || (n ? 8 : 0))
    drawn.set(key, was)
    return was
  }
  const w = /** @type {any} */ (window)
  w.made = { late: 0, asked: 0 }
  /** Each channel of the page, by its name: an answer comes by the one of who asked. @type {Map<string, BroadcastChannel>} */
  const ways = new Map()
  w.BroadcastChannel = class extends BroadcastChannel {
    constructor(/** @type {string} */ name) {
      super(name)
      ways.set(name, this)
    }
  }
  const post = BroadcastChannel.prototype.postMessage
  BroadcastChannel.prototype.postMessage = function (/** @type {any} */ call) {
    const [, api, what, id, n] = String(call?.url ?? '').split('/')
    if (api !== 'api' || (what !== 'comics' && what !== 'comic')) return post.call(this, call)
    w.made.asked++
    const to = ways.get(`api ${call.ask.split(' ')[0]}`)
    const say = (/** @type {unknown} */ body, type = 'application/json') => setTimeout(() => (to ?? this).dispatchEvent(new MessageEvent('message', { data: { answer: call.ask, status: 200, body, type } })), what === 'comic' ? slow + w.made.late : 0)
    if (what === 'comics') return void say(JSON.stringify({ ...status, ...(JSON.parse(call.body || '{}').version === status.version ? {} : { shelf }) }))
    void page(Number(id.split('-').pop()), Number(n)).then(async (picture) => say(to ? new Uint8Array(await picture.arrayBuffer()) : picture, picture.type))
  }
}

/** In the page, once it is there: looks at each picture as it is drawn. */
function watch() {
  const w = /** @type {any} */ (window)
  const { cds } = w
  if (w.seen) return
  const seen = w.seen = { drawn: 0, wrong: /** @type {string[]} */ ([]), lost: 0, back: 0, last: 0, log: /** @type {string[]} */ ([]) }
  const { draw } = cds.stage
  const canvas = cds.stage.renderer.domElement
  canvas.addEventListener('webglcontextlost', () => seen.lost++)
  canvas.addEventListener('webglcontextrestored', () => seen.back++)
  cds.stage.draw = (/** @type {any[]} */ cases, /** @type {any} */ view, /** @type {any} */ turned) => {
    draw(cases, view, turned)
    seen.drawn++
    seen.last = performance.now()
    const s = cds.comics?.state()
    if (!s?.out || s.reader) return
    const it = cases.find((c) => c.book?.out && c.album === s.out.id)
    const numbers = it && [...it.position.toArray(), ...it.quaternion.toArray(), ...it.scale.toArray()]
    // Taken while another view was still coming, it flies in from beside the picture: it is asked for once it is there.
    const why = !it ? 'it is not among what is drawn' : !numbers.every(Number.isFinite) ? `it is nowhere: ${numbers}` : it.seen === false && s.out.turn > 0.95 ? 'it is out of the picture' : !it.book.group.children.length ? 'it was thrown away' : ''
    if (why && seen.wrong.length < 5) seen.wrong.push(`${why}; ${JSON.stringify({ ...s, goal: cds.state.goal, scroll: cds.state.scroll, slots: cds.slots().length })}`)
  }
}

const SCALE = Number(values.scale)
/** @type {{ call: (method: string, params?: object) => Promise<any>, page: (what: Function, ...args: unknown[]) => Promise<any>, close: () => Promise<unknown>, adb?: (...how: string[]) => string, screen?: () => Buffer, wrong: string[] }} */
let on
const first = `(${pretend})(${JSON.stringify(SHELF)}, ${JSON.stringify({ slow: Number(values.slow ?? (values.serial ? 0 : 60)) })})`
if (values.serial) {
  const device = await openDevice({ serial: values.serial, app: values.app })
  /** @type {string[]} */
  const wrong = []
  device.hear((method, params) => method === 'Runtime.exceptionThrown' && wrong.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text))
  await device.call('Runtime.enable')
  // How the person left the page is put back at the end.
  const was = await device.page(() => sessionStorage.getItem('was') ?? JSON.stringify(localStorage))
  await device.page((/** @type {string} */ was) => sessionStorage.setItem('was', was), was)
  on = { ...device, wrong, async close() {
    if (values.stay) return device.close() // as it is, to be looked at, or for the next part with --again
    try {
      await device.page(async (/** @type {string} */ was) => {
        const base = /** @type {IDBDatabase} */ (await new Promise((done, failed) => {
          const asked = indexedDB.open('shelfworn-reader', 1)
          asked.onsuccess = () => done(asked.result)
          asked.onerror = () => failed(asked.error)
        }))
        const change = base.transaction(['kept', 'smalls'], 'readwrite')
        for (const store of ['kept', 'smalls']) {
          const keys = change.objectStore(store).getAllKeys()
          keys.onsuccess = () => {
            for (const key of keys.result) if (/made-up-|Made up /.test(String(key))) change.objectStore(store).delete(key)
          }
        }
        await new Promise((done) => { change.oncomplete = done })
        base.close()
        sessionStorage.removeItem('was')
        localStorage.clear()
        for (const [key, value] of Object.entries(JSON.parse(was))) localStorage.setItem(key, String(value))
      }, was)
      await device.call('Page.reload')
    } finally { device.close() }
  } }
  if (!values.again) await device.load(values.page, first)
} else {
  const it = await openPhone({ discs: Number(values.discs), scale: SCALE, given: values.page })
  const begun = () => it.page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.albums.length, { timeout: 60000 })
  await it.page.goto(`http://127.0.0.1:${it.port}/`)
  // Its music is chosen as a person does; the comics are said to be there from the next start on.
  await it.page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.getElementById('music'))?.open, { timeout: 30000 })
  await it.page.evaluate(async () => {
    const get = (/** @type {string} */ id) => /** @type {HTMLButtonElement} */ (document.getElementById(id))
    while (get('choose').disabled) await new Promise((then) => setTimeout(then, 50))
    get('choose').click()
    while (get('done').hidden || get('done').disabled) await new Promise((then) => setTimeout(then, 50))
    get('done').click()
  }).catch(() => {}) // it starts again
  await begun()
  await it.page.evaluateOnNewDocument(first)
  await it.page.reload()
  await begun()
  const cdp = await it.page.createCDPSession()
  on = { call: /** @type {any} */ (cdp.send.bind(cdp)), page: /** @type {any} */ (it.page.evaluate.bind(it.page)), close: it.close, wrong: it.wrong }
}
const { call, page } = on

/** @param {(s: any) => unknown} is @param {string} what @param {number} [most] */
async function until(is, what, most = 20000) {
  for (const end = performance.now() + most; ; await wait(40)) {
    const s = await page(() => /** @type {any} */ (window).cds.comics?.state() ?? null)
    if (is(s)) return s
    if (performance.now() > end) throw new Error(`${what}: ${JSON.stringify(s)}`)
  }
}
/** One step back from the pages, or from the way there; its bar, when it is over them, takes the first. */
async function leave() {
  for (let i = 0; i < 3; i++) {
    await page(() => /** @type {any} */ (window).cds.stepBack())
    const s = await until(() => true, '')
    if (!s.reader) return s
  }
  throw new Error('the reader does not close')
}
/** In the page: another app was over it for a while. @param {number} ms */
async function away(ms) {
  for (const hidden of [true, false]) {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    document.dispatchEvent(new Event('visibilitychange'))
    if (hidden) await new Promise((then) => setTimeout(then, ms))
  }
}
/** In the page: the graphics card is taken away from the shelf, and comes back after a while that nobody waits for. @param {number} ms */
function takeCard(ms) {
  const card = /** @type {any} */ (window).cds.stage.renderer.getContext().getExtension('WEBGL_lose_context')
  card.loseContext()
  setTimeout(() => card.restoreContext(), ms)
}
/** To the shelf, from wherever it is. */
async function putBack() {
  await page(() => { const { cds } = /** @type {any} */ (window); for (let i = 0; i < 6 && cds.comics.state().holds; i++) cds.stepBack() })
  await until((s) => !s.holds, 'it does not go back')
}
const touch = (/** @type {string} */ type, /** @type {[number, number][]} */ ...points) => call('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) })
/** @param {number} x @param {number} y */
async function tap(x, y) {
  await touch('touchStart', [x, y])
  await wait(30)
  await touch('touchEnd')
}
let shot = 0
/**
 * How much of the middle of the screen has any light. On a telephone it is the screen itself that is looked at: what the WebView
 * answers for `Page.captureScreenshot` is black where a canvas has just changed its size, while the volume is there to be seen.
 */
async function light() {
  const whole = on.screen ? on.screen() : Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).data, 'base64')
  const { width = 1, height = 1 } = await sharp(whole).metadata()
  const across = Math.round(Math.min(width * 0.66, height * 0.36))
  // Only the middle, where nothing but the volume is: no notice of the telephone is kept.
  const picture = await sharp(whole).extract({ left: Math.round((width - across) / 2), top: Math.round(height * 0.2), width: across, height: Math.round(height * 0.5) }).png().toBuffer()
  const grey = await sharp(picture).resize(40, 60, { fit: 'fill' }).greyscale().raw().toBuffer()
  return { much: grey.filter((v) => v > 45).length / grey.length, picture }
}

/** @type {string[]} */
const gone = []
/** @type {string[]} */
let did = []
/** What was drawn since the last time, and what is on the screen now. @param {string} when @param {boolean} rests */
async function look(when, rests) {
  const { wrong, lost, back } = await page(() => { const { seen } = /** @type {any} */ (window); return { wrong: seen.wrong.splice(0), lost: seen.lost, back: seen.back } })
  for (const why of wrong) gone.push(`${when}: ${why}`)
  if (rests) {
    const { much, picture } = await light()
    if (much < 0.5) {
      await mkdir('shots', { recursive: true })
      await writeFile(`shots/held-${values.serial ? 'phone' : 'browser'}-${values.seed}-${++shot}.png`, picture)
      gone.push(`${when}: ${Math.round(much * 100)} % of the middle of the screen has light (shots/held-${values.serial ? 'phone' : 'browser'}-${values.seed}-${shot}.png)`)
    }
  }
  if (gone.length) throw new Error(`the volume in the hand is not seen\n  ${gone.join('\n  ')}\n  lost ${lost}, back ${back}\n  ${did.join(', ')}`)
}

/**
 * As it was told by who saw it: a comic is looked at in the hand, read, and brought back to the hand, where it was not. It is
 * left at a page that is wider than tall. @param {string} view @param {string} id
 */
async function asTold(view, id) {
  did = [`as it was told: ${id} in ${view}, left at a wide page`]
  await page((/** @type {string} */ view, /** @type {string} */ id) => {
    const { cds } = /** @type {any} */ (window)
    cds.show(view)
    cds.state.goal = cds.state.scroll = cds.rows.placeOf(`comic:${id}`)
    cds.wake()
  }, view, id)
  await wait(900)
  await page(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
  await until((s) => s.out?.phase === 'held', 'it does not come to the hand')
  await wait(500)
  await look('before it is read', true)
  await page(() => document.getElementById('read')?.click())
  await until((s) => s.reader?.ready && !s.reader.moves, 'it does not open', 30000)
  await page(() => /** @type {any} */ (window).cds.comics.reader()?.goTo(2))
  await until((s) => s.reader?.page === 2 && s.reader.sharp && !s.reader.moves, 'the wide page does not come')
  await leave()
  await until((s) => s.out?.phase === 'held' && s.out.cover === 0, 'it does not come back to the hand')
  await wait(500)
  await look('back from its pages', true)
  await page(() => { const { cds } = /** @type {any} */ (window); cds.comics.closer(9); cds.wake() })
  await wait(900)
  await look('held as close as it comes', true)
  done++
  await putBack()
}

/** A finger is on the volume as Read is touched with another, and goes on moving while it opens. @param {string} view @param {string} id */
async function withFinger(view, id) {
  did = [`a finger stays on it as it opens: ${id} in ${view}`]
  await page((/** @type {string} */ view, /** @type {string} */ id) => {
    const { cds } = /** @type {any} */ (window)
    cds.show(view)
    cds.state.goal = cds.state.scroll = cds.rows.placeOf(`comic:${id}`)
    cds.wake()
  }, view, id)
  await wait(900)
  await page(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
  await until((s) => s.out?.phase === 'held', 'it does not come to the hand')
  const { w, h, goal } = await page(() => ({ w: innerWidth, h: innerHeight, goal: /** @type {any} */ (window).cds.state.goal }))
  await touch('touchStart', [w * 0.9, h / 2])
  await page(() => document.getElementById('read')?.click())
  for (let i = 1; i <= 12; i++) {
    await touch('touchMove', [w * (0.9 - i * 0.07), h / 2])
    await wait(14)
  }
  await touch('touchEnd')
  await wait(700)
  await leave()
  await until((s) => s.out?.phase === 'held' && s.out.cover === 0, 'it does not come back to the hand')
  await wait(400)
  await look('after a finger that stayed on it', true)
  assert.equal(await page(() => /** @type {any} */ (window).cds.state.goal), goal, 'the shelf went along under the volume that is out')
  // Nothing should move the shelf now. If something does, the volume is there all the same.
  await page(() => { const { cds } = /** @type {any} */ (window); cds.state.goal += 20; cds.wake() })
  await wait(900)
  await look('with the shelf somewhere else', true)
  done++
  await putBack()
}

const WHEN = ['at once', 'as it opens', 'as it comes', 'read', 'turning', 'last', 'first', 'wide']
const VIEWS = ['skewed', 'wave', 'shelf', 'arc', 'crate', 'floor']
let done = 0
const took = performance.now()
try {
  if (!values.serial) await page(() => { const { cds } = /** @type {any} */ (window); return cds.player.play(cds.albums[0].id) }) // it sounds meanwhile, but in nobody's telephone
  if (values.lying && !values.serial) await call('Emulation.setDeviceMetricsOverride', { width: 851, height: 393, deviceScaleFactor: SCALE, mobile: true })
  await page(watch)
  await page(() => /** @type {any} */ (window).cds.tutorial?.skip())
  await until((s) => s?.volumes === SHELF.length, 'the made-up volumes do not come', 30000)
  await putBack()
  await page(() => { /** @type {any} */ (window).seen.wrong = [] })
  if (!values.again) {
    await page(() => /** @type {any} */ (window).cds.showCollection('music'))
    await wait(2500) // the discs are there too
  }
  await page(() => /** @type {any} */ (window).cds.showCollection('comics'))
  await wait(900)
  if (values.level) await page((/** @type {number} */ level) => /** @type {any} */ (window).cds.hold(level), Number(values.level))
  const { w, h } = await page(() => ({ w: innerWidth, h: innerHeight }))
  console.log(await page(() => { const { cds } = /** @type {any} */ (window); return `${cds.stage.card}, ${innerWidth} x ${innerHeight} at ${devicePixelRatio}, level ${cds.quality.level()} of ${cds.levels().length}, ${cds.albums.length} discs, ${JSON.stringify(cds.stage.videoState())}` }))
  if (!values.only) for (const view of ['skewed', 'shelf']) await asTold(view, 'made-up-2')
  if (!values.only) await withFinger('arc', 'made-up-24')
  for (let run = 1; run <= Number(values.runs); run++) {
    did = [`run ${run}`]
    if (on.adb) on.adb('shell', 'input keyevent KEYCODE_WAKEUP')
    if (chance() < 0.3) {
      const view = one(VIEWS)
      did.push(view)
      await page((/** @type {string} */ view) => /** @type {any} */ (window).cds.show(view), view)
      await wait(between(0, 900))
    }
    const worn = one([null, 0, 0.6, 1])
    await page((/** @type {number | null} */ worn) => /** @type {any} */ (window).cds.wear.set(worn), worn)
    const late = one([0, 0, 0, 400])
    await page((/** @type {number} */ late) => { /** @type {any} */ (window).made.late = late }, late)
    const id = one(SHELF).id
    did.push(`${id}, wear ${worn}, late ${late}`)
    await page((/** @type {string} */ id) => {
      const { cds } = /** @type {any} */ (window)
      const slot = cds.rows.placeOf(`comic:${id}`)
      cds.state.goal = cds.state.scroll = slot
      cds.wake()
    }, id)
    await wait(between(50, 700))
    await page(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
    await until((s) => s.out, 'it is not taken')
    for (let read = 1; read <= 3; read++) {
      await wait(chance() < 0.5 ? between(0, 500) : between(500, 2200))
      const when = values.only ?? one(WHEN)
      did.push(when)
      if (chance() < 0.5) await tap(w / 2, h * 0.45)
      else await page(() => document.getElementById('read')?.click())
      if (when === 'at once') await wait(between(0, 120))
      else if (when === 'as it opens') await wait(between(100, 1100))
      else {
        if (when === 'as it comes') {
          await until((s) => s.reader || !s.out?.phase || s.holds === 'hand', 'the reader does not come')
          await wait(between(0, 250))
        } else await until((s) => s.reader?.ready && !s.reader.moves, 'it does not open', 30000)
        if (when === 'last') await page(() => /** @type {any} */ (window).cds.comics.reader()?.goTo(9999))
        if (when === 'wide') await page(() => /** @type {any} */ (window).cds.comics.reader()?.goTo(2))
        if (when === 'last' || when === 'wide') await wait(between(200, 1500))
        if (when === 'read' || when === 'turning') for (let i = 0; i < 3; i++) {
          await page(() => /** @type {any} */ (window).cds.comics.reader()?.turn(1))
          await wait(i < 2 || when === 'read' ? 700 : between(0, 300))
        }
      }
      const meanwhile = chance()
      if (meanwhile < 0.15) {
        did.push('away and back')
        await page(away, between(30, 900))
      } else if (meanwhile < 0.3) {
        did.push('without the card')
        await page(takeCard, between(30, 900))
      }
      const s = await leave()
      if (!s.out) break
      if (chance() < 0.3) {
        await wait(between(0, 300))
        did.push('tapped again')
        await tap(w * between(0.3, 0.7), h * between(0.3, 0.6))
        await wait(between(0, 1500))
        if ((await until(() => true, '')).holds !== 'hand') await leave()
      }
      await look('on its way', false)
      await until((s) => s.holds !== 'hand' || (s.out.phase === 'held' && s.out.cover === 0), 'it does not come to the hand')
      await wait(between(80, 900))
      if ((await page(() => /** @type {any} */ (window).cds.comics.state().holds)) !== 'hand') break
      await look('in the hand', true)
      done++
    }
    await putBack()
    await wait(between(0, 900))
    if (run % 10 === 0) console.log(`  ${run} volumes, ${done} times back from the reader`)
  }
  assert.deepEqual(on.wrong, [])
  console.log(`${done} times from the reader to the hand, seed ${values.seed}: it was always there (${Math.round((performance.now() - took) / 1000)} s)`)
} catch (error) {
  console.error(error, on.wrong)
  process.exitCode = 1
} finally {
  await on.close()
}
process.exit()
