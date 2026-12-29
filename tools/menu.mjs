// Everything with a mouse and no keys, as from a sofa: the bubble, the menu and each thing in it, on a
// 4K television at 300%, and with a finger on a telephone. A hidden browser and a pretend player.
//
//   node tools/menu.mjs [--gpu | --integrated] [--shots folder]
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, integrated: { type: 'boolean' }, shots: { type: 'string' } } })
const gpu = values.integrated ? /** @type {const} */ ('integrated') : Boolean(values.gpu)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const collection = pretendCollection(30)

/** @param {import('puppeteer-core').Page} page */
function hands(page) {
  const look = () => page.evaluate(() => {
    const { state, zoom, sound, rows, guides, now } = /** @type {any} */ (window).cds
    return { open: document.querySelector('#menu[open]') !== null, goal: state.goal, zoom: zoom.toZ, level: sound.level, muted: sound.muted, order: rows.by(), guides: guides.on, chosen: Boolean(state.chosen), lang: document.documentElement.lang, full: Boolean(document.fullscreenElement), playing: now.playing, asked: /** @type {any} */ (window).asked ?? [], more: Number(getComputedStyle(/** @type {Element} */ (document.getElementById('more'))).opacity) }
  })
  const middle = (/** @type {string} */ at) => page.$eval(at, (e) => {
    const r = e.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  return {
    look, middle,
    until: async (/** @type {(s: Awaited<ReturnType<typeof look>>) => boolean} */ good, /** @type {string} */ what, ms = 8000) => {
      for (const end = Date.now() + ms; ; await wait(50)) {
        const s = await look()
        if (good(s)) return s
        if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(s)}`)
      }
    },
    /** A button of the menu by its place in the list. @param {string} says */
    tile: async (says) => {
      const at = await page.evaluate((says) => {
        const e = [...document.querySelectorAll('#menu button')].find((b) => b.textContent === says || b.getAttribute('aria-label') === says)
        const r = e?.getBoundingClientRect()
        return r && r.width ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
      }, says)
      assert.ok(at, `there is «${says}»`)
      return at
    },
    empty: () => page.evaluate(() => {
      const { stage, placed } = /** @type {any} */ (window).cds
      for (let y = 20; y < innerHeight - 140; y += 12) for (let x = 12; x < innerWidth / 2; x += 12) if (stage.pick(placed(), x, y) < 0) return { x, y }
      throw new Error('nothing is empty')
    }),
    /** The player only writes down what it is asked for. */
    pretend: () => page.evaluate(() => {
      const { player, now, albums } = /** @type {any} */ (window).cds
      /** @type {any[]} */
      const asked = []
      Object.assign(window, { asked })
      for (const what of ['play', 'pause', 'resume', 'skip', 'seek']) player[what] = async (/** @type {any} */ with_) => void asked.push([what, with_])
      player.position = () => ({ at: 61, of: 200 })
      Object.assign(now, { playing: true, albumId: albums[12].id, trackId: 't' })
    }),
    picture: async (/** @type {string} */ name) => void (values.shots && (await page.screenshot({ path: join(values.shots, `${name}.png`) })))
  }
}

const tv = await openPage({ width: 1280, height: 720, scale: values.shots ? 1.5 : 1, gpu, collection, query: 'light' })
try {
  const { page } = tv
  const { look, until, tile, empty, pretend, picture, middle } = hands(page)
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await pretend()
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.left())
  await until((s) => s.more === 0, 'at rest there is no bubble')
  const nothing = await empty()
  await page.mouse.move(nothing.x, nothing.y)
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.left())
  await page.mouse.click(nothing.x, nothing.y)
  await until((s) => s.more === 1, 'a click on nothing shows it')
  await picture('1-bubble')
  step('a click on nothing shows the bubble')

  const more = await middle('#more')
  await page.mouse.click(more.x, more.y)
  await until((s) => s.open, 'it opens')
  await wait(400)
  await picture('2-menu')
  const press = async (/** @type {string} */ says) => {
    const { x, y } = await tile(says)
    await page.mouse.click(x, y)
    await wait(120)
    return look()
  }
  let s = await press('Closer')
  assert.equal(s.zoom, 1.25)
  s = await press('Closer')
  assert.ok(s.zoom > 1.5)
  s = await press('Farther')
  assert.equal(s.zoom, 1.25)
  assert.equal((await press('Normal size')).zoom, 1)
  step('closer, farther and normal size')

  await press('Previous')
  await press('Next')
  await press('Pause')
  assert.deepEqual((await look()).asked, [['skip', -1], ['skip', 1], ['pause', undefined]].map(([a, b]) => (b === undefined ? [a, null] : [a, b])))
  const slide = async (/** @type {number} */ nth, /** @type {number} */ part) => {
    const box = await page.$$eval('#menu input', (all, nth) => {
      const r = all[nth].getBoundingClientRect()
      return { x: r.x, y: r.y + r.height / 2, width: r.width }
    }, nth)
    await page.mouse.move(box.x + box.width * 0.5, box.y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * part, box.y, { steps: 5 })
    await page.mouse.up()
    await wait(100)
  }
  await slide(0, 0.75)
  const [what, to] = (await look()).asked.at(-1)
  assert.equal(what, 'seek')
  assert.ok(Math.abs(to - 150) < 8, `${to}`)
  await slide(1, 0.3)
  assert.ok(Math.abs((await look()).level - 0.3) < 0.05)
  assert.equal((await press('Mute')).muted, true)
  assert.equal((await press('Sound on')).muted, false)
  step('previous, next, pause, the place in the track, the volume and silence')

  // With the lid open the ring round the disc does the same.
  await page.mouse.click(nothing.x, nothing.y)
  await until((s) => !s.open, 'the menu closes')
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    cds.choose(cds.rows.placeOf(cds.now.albumId))
  })
  await until((s) => s.chosen, 'the case that sounds comes close')
  await wait(900)
  await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen.open > 0.99, { timeout: 20000 })
  await wait(400)
  /** A point of the page on the ring, some way round it from the top. @param {number} turn */
  const ring = (turn) => page.evaluate((turn) => {
    const { stage, placed } = /** @type {any} */ (window).cds
    let [best, off] = [{ x: 0, y: 0 }, Infinity]
    for (let y = 0; y < innerHeight; y += 4) for (let x = 0; x < innerWidth; x += 4) {
      const at = stage.roundDisc(placed()[0], x, y)
      if (at?.near && Math.abs(at.turn - turn) < off) [best, off] = [{ x, y }, Math.abs(at.turn - turn)]
    }
    return best
  }, turn)
  const told = () => page.evaluate(() => /** @type {any} */ (window).cds.gauge.trackShows)
  const [from, half, far] = [await ring(0.3), await ring(0.5), await ring(0.8)]
  await page.mouse.move(from.x + 40, from.y - 40)
  for (let i = 0; i < 40 && (await told()) < 0.9; i++) {
    await page.mouse.move(from.x + (i % 2), from.y)
    await wait(60)
  }
  assert.ok((await told()) > 0.9, 'the ring shows when the hand moves')
  await picture('3-ring')
  const turned = () => page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.yaw)
  const yaw = await turned()
  await page.mouse.down()
  await page.mouse.move(half.x, half.y, { steps: 4 })
  await page.mouse.move(far.x, far.y, { steps: 4 })
  await page.mouse.up()
  const [did, where] = (await look()).asked.at(-1)
  assert.equal(did, 'seek')
  assert.ok(Math.abs(where - 160) < 4, `${where}`)
  assert.equal(await turned(), yaw, 'and the case does not turn')
  const asked = (await look()).asked.length
  await page.mouse.click(far.x, far.y)
  assert.equal((await look()).asked.length, asked + 1, 'a click on it goes there')
  await page.evaluate(() => /** @type {any} */ (window).cds.leave())
  await until((s) => !s.chosen, 'back to the discs')
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.left())
  await page.mouse.click(nothing.x, nothing.y)
  await wait(300)
  await page.mouse.click(more.x, more.y)
  await until((s) => s.open, 'the menu again')
  await wait(400)
  step('the ring round the open disc shows when the hand moves, and takes the track along')

  s = await press('Last disc')
  assert.equal(((s.goal % 30) + 30) % 30, 29)
  assert.equal((((await press('First disc')).goal % 30) + 30) % 30, 0)
  await press('Find it')
  assert.equal(await page.evaluate(() => {
    const { rows, state, now } = /** @type {any} */ (window).cds
    return rows.album(Math.round(state.goal)).id === now.albumId
  }), true)
  for (const [says, by] of [['Year', 'year'], ['Album', 'album'], ['Artist', 'artist']]) assert.equal((await press(says)).order, by)
  assert.equal((await press('Letters, years')).guides, true)
  await press('Letters, years')
  step('first and last disc, the one that plays, the order, letters and years')

  assert.equal((await press('Full screen')).full, true)
  await page.waitForFunction(() => document.getElementById('menu')?.textContent?.includes('Leave full screen'), { timeout: 10000 }) // it is said when the menu next looks
  assert.equal((await press('Leave full screen')).full, false)
  assert.equal((await press('Español')).lang, 'es')
  await wait(200)
  await picture('3-es')
  await tile('Pantalla completa')
  assert.equal((await press('English')).lang, 'en')
  step('full screen in and out, and the language')

  const sounds = () => page.evaluate(() => [localStorage.getItem('touches'), [...document.querySelectorAll('#menu button')].find((b) => b.textContent === 'Sounds as you move')?.getAttribute('aria-pressed')])
  await press('Sounds as you move')
  assert.deepEqual(await sounds(), ['off', 'false'])
  await press('Sounds as you move')
  assert.deepEqual(await sounds(), ['on', 'true'])
  await page.evaluate(() => void (window.open = (address) => (Object.assign(window, { opened: String(address) }), null)))
  await press('Report a problem')
  assert.match(await page.evaluate(() => /** @type {any} */ (window).opened), /^https:\/\/github\.com\/icacerescai\/shelfworn\/issues\/new\?/)
  step('the sounds of moving off and on, and a report of a problem')

  // The window of a browser on a laptop, and ever smaller ones.
  for (const [width, height] of [[1536, 730], [1366, 650], [1280, 720], [1024, 600], [800, 500]]) {
    await page.setViewport({ width, height })
    await wait(500)
    const [all, seen] = await page.$eval('#menu', (e) => [e.scrollHeight, e.clientHeight])
    console.log(`    in ${width}x${height} ${all > seen ? `${all - seen} of its ${all} pixels are further down` : 'all of it is seen'}`)
    await picture(`fit-${width}x${height}`)
  }
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: values.shots ? 1.5 : 1 })
  await wait(500)

  await wait(5000)
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.hud.shown()), true)
  // Where a disc is: the click that closes the menu is for nothing else.
  const disc = await page.evaluate(() => {
    const { stage, placed } = /** @type {any} */ (window).cds
    for (let y = 200; y < innerHeight - 140; y += 12) for (let x = 12; x < innerWidth / 2; x += 12) if (stage.pick(placed(), x, y) >= 0) return { x, y }
    throw new Error('no disc')
  })
  await page.mouse.click(disc.x, disc.y)
  s = await until((s) => !s.open, 'a click outside closes it')
  assert.equal(s.chosen, false)
  await page.mouse.move(disc.x + 30, disc.y + 30)
  await page.keyboard.press('Space')
  await wait(100)
  assert.equal((await look()).open, false, 'the Space is for the music')
  step('it stays while it is open, and a click outside only closes it')

  const { goal } = await look()
  const start = await empty()
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(start.x + 400, start.y, { steps: 12 })
  await page.mouse.up()
  await wait(500)
  assert.notEqual(Math.round((await look()).goal), Math.round(goal))
  await wait(800)
  const again = await empty()
  await page.mouse.click(again.x, again.y, { count: 2 })
  await wait(300)
  assert.equal(await page.evaluate(() => {
    const { rows, state, now } = /** @type {any} */ (window).cds
    return rows.album(Math.round(state.goal)).id === now.albumId
  }), true)
  step('dragging over nothing still browses, and twice on nothing still goes to the disc that plays')

  await page.mouse.click(more.x, more.y)
  await until((s) => s.open, 'open')
  await page.click('#menu .settings-row')
  await page.click('#settings [data-section=controls]')
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.settings.at()), 'controls')
  step('the keys have their place there')

  // As Edge is with F11: the window fills the screen and the page did not ask.
  await page.evaluate(() => {
    document.querySelectorAll('dialog').forEach((d) => d.close())
    Object.defineProperty(navigator, 'userAgent', { value: `${navigator.userAgent} Edg/159.0.0.0` })
  })
  const top = (/** @type {string} */ at) => page.$eval(at, (e) => e.getBoundingClientRect().top)
  const usual = await top('#more')
  const devtools = await page.createCDPSession()
  const { windowId } = await devtools.send('Browser.getWindowForTarget')
  // The window itself, as F11 does: Chrome takes no notice when told to pretend this.
  const fills = async (/** @type {'fullscreen' | 'normal'} */ windowState) => {
    await devtools.send('Browser.setWindowBounds', { windowId, bounds: { windowState } })
    await wait(500)
  }
  await fills('fullscreen')
  assert.ok(await page.evaluate(() => matchMedia('(display-mode: fullscreen)').matches), 'the window fills the screen')
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
  // Each thing that hangs from the top, open or not: the tutorial is put there, as on a first day.
  const HANG = ['#more', '#help-button', '#surprise', '#menu', '#tutorial']
  const tops = () => page.evaluate((all) => all.map((at) => {
    const e = document.querySelector(at) ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: at.slice(1), className: 'put' }))
    return parseFloat(getComputedStyle(e).getPropertyValue('top'))
  }), HANG)
  await page.mouse.move(600, 500)
  for (const [i, y] of (await tops()).entries()) assert.ok(y < 40, `${HANG[i]} keeps a place for a bar that is not there: ${y}`)
  await picture('5-full-screen')
  await page.mouse.move(600, 0)
  for (const [i, y] of (await tops()).entries()) assert.ok(y > 80, `${HANG[i]} is not under Edge's bar: ${y}`)
  await page.evaluate(() => document.querySelectorAll('.put').forEach((e) => e.remove()))
  const under = await middle('#more')
  await page.mouse.click(under.x, under.y)
  await until((s) => s.open, 'it opens under the bar')
  await wait(400)
  await picture('5-under-the-bar')
  assert.ok(await top('#menu') > 80, "the menu is under Edge's bar")
  assert.ok(await page.$eval('#menu', (e) => e.getBoundingClientRect().bottom <= innerHeight), 'and the whole of it is on the screen')
  await page.mouse.move(600, 600)
  assert.ok(await top('#menu') > 80, 'the menu does not move under the hand')
  await page.evaluate(() => document.querySelectorAll('dialog').forEach((d) => d.close()))
  await page.mouse.move(600, 610)
  assert.ok(await top('#more') < 40, 'with the mouse away the bubble goes back to the top')
  await fills('normal')
  assert.equal(await top('#more'), usual)
  step("in full screen with F11 what hangs from the top is at the top, and under Edge's bar only while that is out")
} finally {
  await tv.close()
}

const phone = await openPage({ width: 393, height: 780, scale: 2, gpu, collection, outside: 'the-pc.example.ts.net' })
try {
  const { page } = phone
  const { until, tile, pretend, picture, middle, look } = hands(page)
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  await pretend()
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
  await wait(500)
  const more = await middle('#more')
  await page.touchscreen.tap(more.x, more.y)
  await until((s) => s.open, 'a finger opens it')
  await wait(400)
  await picture('4-phone')
  const box = await page.$eval('#menu', (e) => ({ ...e.getBoundingClientRect().toJSON(), all: e.scrollHeight, seen: e.clientHeight }))
  assert.ok(box.left >= 0 && box.right <= 393 && box.bottom <= 780)
  const small = await page.$$eval('#menu button', (all) => all.filter((b) => b.getBoundingClientRect().height && Math.min(b.getBoundingClientRect().height, b.getBoundingClientRect().width) < 40).map((b) => b.textContent))
  assert.deepEqual(small, [], 'every one is large enough for a finger')
  const { x, y } = await tile('Closer')
  await page.touchscreen.tap(x, y)
  await wait(200)
  assert.equal((await look()).zoom, 1.25)
  await page.touchscreen.tap(60, 760)
  await until((s) => !s.open, 'and closes outside')
  step(`with a finger the same, ${box.all > box.seen ? 'and it scrolls' : 'all of it on the screen'}`)
} finally {
  await phone.close()
}
process.exit()
