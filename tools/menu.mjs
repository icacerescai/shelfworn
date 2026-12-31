// The menu with a mouse and no keys, as from a sofa, and with a finger on a telephone: each of its own buttons is pressed
// where it is seen, and does what it says. They are found by what they do and not by their words. A hidden browser and a
// pretend player. The rest of the menu is in menu-everywhere.mjs and menu-controller.mjs, and its volume in bar.mjs.
//
//   node tools/menu.mjs [--gpu | --integrated] [--shots folder]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, integrated: { type: 'boolean' }, shots: { type: 'string' } } })
const gpu = values.integrated ? /** @type {const} */ ('integrated') : Boolean(values.gpu)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const collection = pretendCollection(30)
const ORDER = '#menu .order-choice button'
// The views are not in the menu: they are the pill at the foot of the shelf.
const VIEW = '#views button'
if (values.shots) await mkdir(values.shots, { recursive: true })

/** @param {import('puppeteer-core').Page} page */
async function hands(page) {
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
  // The player only writes down what it is asked for.
  await page.evaluate(() => {
    const { player, now, albums, hud } = /** @type {any} */ (window).cds
    /** @type {any[]} */
    const asked = []
    Object.assign(window, { asked })
    for (const what of ['play', 'pause', 'resume', 'skip', 'seek']) player[what] = async (/** @type {any} */ how) => void asked.push([what, how ?? null])
    player.position = () => ({ at: 61, of: 200 })
    Object.assign(now, { playing: true, albumId: albums[12].id, trackId: 't' })
    hud.come(60000)
  })
  await wait(500)
  const look = () => page.evaluate(() => {
    const { state, sound, rows, now } = /** @type {any} */ (window).cds
    return { open: document.querySelector('#menu[open]') !== null, view: state.view, goal: state.goal, front: rows.album(Math.round(state.goal))?.id, sounds: now.albumId, order: rows.by(), muted: sound.muted, chosen: Boolean(state.chosen), asked: /** @type {any} */ (window).asked }
  })
  /** The middle of it, once it is in sight and nothing is over it. @param {string} at */
  const middle = async (at) => {
    await page.$eval(at, (e) => e.scrollIntoView({ block: 'nearest' }))
    await wait(120)
    const got = await page.$eval(at, (e) => {
      const r = e.getBoundingClientRect()
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2]
      return { x, y, free: r.width > 0 && e.contains(document.elementFromPoint(x, y)) }
    })
    assert.ok(got.free, `${at} cannot be pressed: ${JSON.stringify(got)}`)
    return got
  }
  return {
    look, middle,
    until: async (/** @type {(s: Awaited<ReturnType<typeof look>>) => boolean} */ good, /** @type {string} */ what, ms = 8000) => {
      for (const end = Date.now() + ms; ; await wait(50)) {
        const s = await look()
        if (good(s)) return s
        if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(s)}`)
      }
    },
    /** The keys of a choice that are seen. @param {string} all @returns {Promise<string[]>} */
    keys: (all) => page.$$eval(all, (e) => e.filter((b) => b.getClientRects().length).map((b) => String(/** @type {HTMLElement} */ (b).dataset.key))),
    /** A place with a disc, or with none, away from the menu. @param {boolean} disc */
    place: (disc) => page.evaluate((disc) => {
      const { stage, placed } = /** @type {any} */ (window).cds
      for (let y = 100; y < innerHeight - 140; y += 12) for (let x = 12; x < innerWidth / 2; x += 12) if ((stage.pick(placed(), x, y) >= 0) === disc) return { x, y }
      throw new Error(disc ? 'no disc' : 'nothing is empty')
    }, disc),
    picture: async (/** @type {string} */ name) => void (values.shots && (await page.screenshot({ path: join(values.shots, `${name}.png`) })))
  }
}

const pc = await openPage({ width: 1280, height: 720, gpu, collection, query: 'light' })
try {
  const { page } = pc
  const { look, until, middle, keys, place, picture } = await hands(page)
  const press = async (/** @type {string} */ at) => {
    const { x, y } = await middle(at)
    await page.mouse.click(x, y)
    await wait(150)
    return look()
  }
  const more = await middle('#more')
  await page.mouse.click(more.x, more.y)
  await until((s) => s.open, 'it opens')
  await wait(500)
  await picture('pc')

  for (const act of ['before', 'after', 'play']) await press(`#menu .play-block [data-act=${act}]`)
  assert.deepEqual((await look()).asked, [['skip', -1], ['skip', 1], ['pause', null]])
  const line = await page.$eval('#menu .seek-line-row input', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y + r.height / 2, width: r.width } })
  await page.mouse.move(line.x + line.width * 0.3, line.y)
  await page.mouse.down()
  await page.mouse.move(line.x + line.width * 0.75, line.y, { steps: 5 })
  await page.mouse.up()
  const [what, to] = (await until((s) => s.asked.length > 3, 'the line moves the song')).asked.at(-1)
  assert.ok(what === 'seek' && Math.abs(to - 150) < 8, `${what} ${to}`)
  assert.equal((await press('#menu [data-act=mute]')).muted, true)
  assert.equal((await press('#menu [data-act=mute]')).muted, false)
  step('previous, next, pause, the place in the song and silence')

  const orders = await keys(ORDER)
  assert.ok(orders.length >= 3, `orders: ${orders}`)
  for (const by of [...orders.slice(1), orders[0]]) {
    assert.equal((await press(`${ORDER}[data-key=${by}]`)).order, by)
    assert.equal(await page.$eval(`${ORDER}[data-key=${by}]`, (e) => e.getAttribute('aria-pressed')), 'true', `${by} is not marked`)
  }
  step(`each order: ${orders.join(', ')}`)

  // The window of a browser on a laptop, and ever smaller ones: what does not fit is scrolled to, and pressed.
  for (const [width, height] of [[1366, 650], [1024, 600], [800, 500]]) {
    await page.setViewport({ width, height })
    await wait(500)
    const box = await page.$eval('#menu', (e) => { const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom } })
    assert.ok(box.left >= 0 && box.top >= 0 && box.right <= width && box.bottom <= height, `in ${width}x${height} it is out of the window: ${JSON.stringify(box)}`)
    for (const at of [`${ORDER}[data-key=${orders[0]}]`, '#menu .settings-row', '#menu .play-block [data-act=play]']) await middle(at)
  }
  await page.setViewport({ width: 1280, height: 720 })
  await wait(500)
  step('in smaller windows too all of it can be pressed')

  await page.mouse.move(12, 400)
  await wait(4000)
  assert.ok((await look()).open, 'it goes by itself')
  // Where a disc is: the click that closes the menu is for nothing else.
  const disc = await place(true)
  await page.mouse.click(disc.x, disc.y)
  let s = await until((s) => !s.open, 'a click outside closes it')
  await wait(300)
  s = await look()
  assert.equal(s.chosen, false, 'that click takes a disc out')
  step('it stays while it is open, and a click outside only closes it')

  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
  await wait(400)
  const { view: first } = s
  const views = await page.$$eval(VIEW, (e) => e.filter((b) => b.getClientRects().length).map((b) => String(/** @type {HTMLElement} */ (b).dataset.view)))
  assert.ok(views.length >= 3 && views.includes(first), `views: ${views}`)
  for (const view of [...views.filter((v) => v !== first), first]) {
    await press(`${VIEW}[data-view=${view}]`)
    s = await until((s) => s.view === view, `the view ${view}`)
  }
  step(`each view: ${views.join(', ')}`)
  await wait(800)

  // Away from the disc that sounds, dragging over nothing, and back to it from the menu.
  const from = await place(false)
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 400, from.y, { steps: 12 })
  await page.mouse.up()
  await wait(800)
  if ((await look()).front === s.sounds) await page.keyboard.press('ArrowRight')
  await until((s) => s.front !== s.sounds, 'the shelf is somewhere else')
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(60000))
  await wait(400)
  const again = await middle('#more')
  await page.mouse.click(again.x, again.y)
  await until((s) => s.open, 'it opens again')
  await wait(500)
  await press('#menu .now-row')
  await until((s) => s.front === s.sounds, 'the song that sounds leads to its disc')
  step('the song that sounds leads to its disc')
} finally {
  await pc.close()
}

const phone = await openPage({ width: 393, height: 780, scale: 2, gpu, collection, outside: 'the-pc.example.ts.net' })
try {
  const { page } = phone
  const { until, middle, keys, picture } = await hands(page)
  const more = await middle('#more')
  await page.touchscreen.tap(more.x, more.y)
  await until((s) => s.open, 'a finger opens it')
  await wait(600)
  await picture('phone')
  const box = await page.$eval('#menu', (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, bottom: r.bottom } })
  assert.ok(box.left >= 0 && box.right <= 393 && box.bottom <= 780, JSON.stringify(box))
  const small = await page.$$eval('#menu button', (all) => all.filter((b) => b.getClientRects().length && Math.min(b.getBoundingClientRect().height, b.getBoundingClientRect().width) < 40).map((b) => b.textContent || b.getAttribute('aria-label')))
  assert.deepEqual(small, [], 'every one is large enough for a finger')
  const by = (await keys(ORDER))[1]
  const { x, y } = await middle(`${ORDER}[data-key=${by}]`)
  await page.touchscreen.tap(x, y)
  await until((s) => s.order === by, 'a finger chooses an order')
  await page.touchscreen.tap(196, 12)
  await until((s) => !s.open, 'and closes it outside')
  step('with a finger the same, and every button is large enough')
} finally {
  await phone.close()
}
process.exit()
