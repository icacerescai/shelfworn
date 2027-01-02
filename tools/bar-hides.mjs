// Where the controls leave once nothing is touched and where they stay, in a hidden browser, on a PC and on a telephone: over
// the shelf, with a case in the hand, with it open, with the words of its song and with a comic open. Whatever brings them back
// does so wherever they leave, and nothing that is looked at moves as they come and go. Songs and comics made up here.
//
//   node tools/bar-hides.mjs [--gpu] [--shots] [--only pc|phone]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openComics } from '../server/library/comics/shelf.mjs'
import { openPage } from './browser.mjs'
import { makeComics } from './comics/made.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' }, only: { type: 'string' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const SCREENS = { pc: { width: 1280, height: 720 }, phone: { width: 393, height: 851, scale: 2, mobile: true } }
/** As it was decided, and not as the page has it written: src/hud.js. */
const LEAVES = { explore: true, inspect: true, play: false, lyrics: true, read: true }
const WORDS = { lines: Array.from({ length: 30 }, (_, i) => `A line made up for this, number ${i}`), times: Array.from({ length: 30 }, (_, i) => i * 6) }
const LONGEST = 9000 // the first time they are seen: src/hud.js

const data = await mkdtemp(join(tmpdir(), 'shelfworn-hides-'))
const comics = await openComics({ data })
await comics.setFolders([await makeComics()])
await comics.settled()
/** @type {string[]} */
const wrong = []
try {
  for (const [name, screen] of Object.entries(SCREENS)) if (!values.only || values.only === name) await look(name, screen)
} finally {
  await rm(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
assert.deepEqual(wrong, [])

/** @param {string} name @param {{ width: number, height: number, scale?: number, mobile?: boolean }} screen */
async function look(name, screen) {
  const collection = /** @type {any} */ ({ ...pretendCollection(12), lyrics: async () => WORDS })
  const { page, close } = await openPage({ gpu: values.gpu ? 'integrated' : false, query: `light&sharp=${values.shots ? 0.8 : 0.2}`, ...screen, collection, comics })
  const is = (/** @type {string} */ what, ms = 30000) => page.waitForFunction(what, { timeout: ms })
  /** Whether what governs this place is seen. What is read has its own. */
  const SEEN = `(document.body.classList.contains('reader-bar-on') || (window.cds.comics?.holds() !== 'reading' && [...document.querySelectorAll('#close-up, #views')].some((e) => e.checkVisibility() && Number(getComputedStyle(e).opacity) > 0.99)))`
  // And their fade has ended: until then they still take a finger.
  const GONE = `!document.body.classList.contains('reader-bar-on') && (window.cds.comics?.holds() === 'reading' || [...document.querySelectorAll('#close-up, #views')].every((e) => !e.checkVisibility() || (Number(getComputedStyle(e).opacity) < 0.01 && e.getAnimations().every((a) => a.playState === 'finished'))))`
  const comes = (ms = 3000) => is(SEEN, ms).then(() => true, () => false)
  const leaves = (ms = LONGEST + 4000) => is(GONE, ms).then(() => true, () => false)
  /** What is looked at: where the case is and how large, the words beside it, and the page. */
  const where = () => page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const round = (/** @type {number[]} */ all) => all.map((n) => Math.round(n * 500) / 500)
    const at = cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))]
    const box = (/** @type {string} */ of) => { const r = document.querySelector(of)?.getBoundingClientRect(); return r && round([r.x, r.y, r.width, r.height]) }
    return JSON.stringify({ case: at && round([...at.position.toArray(), ...at.quaternion.toArray()]), seen: at && round(Object.values(cds.stage.discAt(at)).filter((n) => typeof n === 'number')), lens: cds.lens(), words: box('#lyrics'), page: box('.reader canvas'), seat: cds.comics?.state().reader?.seat ?? null })
  })
  const still = async () => { let was = ''; for (let i = 0; i < 40; i++) { const now = await where(); if (now === was) return now; was = now; await wait(300) } return was }

  // Each does nothing else here: a touch on nothing, a movement, a key and a button that are for nothing.
  /** @type {Record<string, () => Promise<unknown>>} */
  const TOUCH = {
    'a finger': async () => page.touchscreen.tap(screen.width / 2, (await page.evaluate(() => /** @type {any} */ (window).cds.comics?.holds() === 'reading')) ? screen.height / 2 : await empty())
  }
  /** @type {Record<string, () => Promise<unknown>>} */
  const MOUSE = {
    'the mouse': async () => { await page.mouse.move(500, 20); await page.mouse.move(560, 24, { steps: 4 }) },
    'a key': async () => page.keyboard.press((await page.evaluate(() => /** @type {any} */ (window).cds.comics?.holds() === 'reading')) ? 'Enter' : 'F9')
  }
  const PAD = { 'a controller': async () => press((await page.evaluate(() => /** @type {any} */ (window).cds.comics?.holds() === 'reading')) ? 9 : 10) }
  /** A height where a finger touches neither a case nor the words. */
  const empty = () => page.evaluate(() => {
    const { stage, placed } = /** @type {any} */ (window).cds
    const words = document.querySelector('#lyrics.on')?.getBoundingClientRect()
    for (let y = innerHeight - 30; y > 60; y -= 10) if (!(words && y > words.top && y < words.bottom) && stage.pick(placed(), innerWidth / 2, y) < 0) return y
    return innerHeight - 30
  })
  const press = async (/** @type {number} */ button) => {
    for (const on of [true, false]) {
      await page.evaluate((n, on) => { const w = /** @type {any} */ (window); w.pad.buttons[n].pressed = on }, button, on)
      await wait(150)
    }
  }
  const plug = (/** @type {boolean} */ on) => page.evaluate((on) => {
    const w = /** @type {any} */ (window)
    w.pad = on ? { id: 'Vendor: 045e', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) } : null
    window.dispatchEvent(Object.assign(new Event(on ? 'gamepadconnected' : 'gamepaddisconnected'), { gamepad: w.pad ?? { id: '' } }))
  }, on)
  async function shot(/** @type {string} */ what) {
    if (!values.shots) return
    await mkdir('shots/bar-hides', { recursive: true })
    await wait(500)
    await page.screenshot({ path: `shots/bar-hides/${name}-${what}.png` })
  }

  /** Any touch brings them, and does what it does: one that goes along the shelf or turns the case too. One where a button is out of sight is not for that button, however slow. @param {'explore' | 'inspect'} place */
  async function touched(place) {
    const at = `${name}, ${place}`
    const state = () => page.evaluate(() => { const { state } = /** @type {any} */ (window).cds; return { goal: state.goal, yaw: state.chosen?.yaw ?? 0, view: state.view, out: Boolean(state.chosen), open: Boolean(state.chosen?.opening) } })
    const was = await state()
    const finger = await page.touchscreen.touchStart(260, 420)
    for (let x = 250; x >= 100; x -= 10) { await finger.move(x, 420); await wait(16) }
    if (!(await comes())) wrong.push(`${at}: a finger that drags does not bring them`)
    await finger.end()
    const now = await state()
    if (place === 'explore' ? Math.abs(now.goal - was.goal) < 0.2 : Math.abs(now.yaw - was.yaw) < 0.2) wrong.push(`${at}: a drag only brings them: ${JSON.stringify([was, now])}`)
    if (!(await leaves())) wrong.push(`${at}: they do not leave after a drag`)
    const from = await state()
    const on = await page.$eval(place === 'explore' ? '#views button:not([aria-pressed="true"])' : '#play', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
    const slow = await page.touchscreen.touchStart(on.x, on.y)
    await wait(420)
    await slow.end()
    if (!(await comes())) wrong.push(`${at}: a slow finger does not bring them`)
    await wait(600)
    const to = await state()
    if (to.view !== from.view || to.out !== from.out || to.open !== from.open || await page.evaluate(() => /** @type {any} */ (window).played)) wrong.push(`${at}: the touch that brings them presses what comes up under it: ${JSON.stringify([from, to])}`)
    console.log(wrong.some((w) => w.startsWith(at)) ? `BAD ${at}, touched` : `ok  ${at}: any touch brings them and does what it does`)
  }

  /**
   * What can still be seen is for the finger: pressed half way out, a button does what it says and they come back. The fade
   * is held there, so that it is the same on any machine.
   */
  async function fading() {
    const had = wrong.length
    // GitHub's machines ask for less movement, and then there is no fade to press during.
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    for (const [what, on, box] of [['the button of the menu', '#more', '#more'], ['a view', '#views button[aria-pressed="false"]', '#views']]) {
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(3000))
      await is(`!document.body.matches('.quiet, .coming') && getComputedStyle(document.querySelector('${box}')).opacity === '1'`)
      const was = await page.evaluate(() => /** @type {any} */ (window).cds.state.view)
      const held = await page.evaluate((on, box) => {
        const button = /** @type {HTMLElement} */ (document.querySelector(on))
        const around = /** @type {HTMLElement} */ (document.querySelector(box))
        // A tap on nothing sends them away.
        ;/** @type {any} */ (window).cds.hud.tapped()
        for (const fade of around.getAnimations({ subtree: true })) {
          fade.pause()
          fade.currentTime = 80
        }
        const r = button.getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, opacity: Number(getComputedStyle(around).opacity) }
      }, on, box)
      assert.ok(held.opacity > 0.3 && held.opacity < 0.8, `${what} is not half way out: ${held.opacity}`)
      await page.touchscreen.tap(held.x, held.y)
      const does = box === '#more' ? "document.querySelector('#menu[open]')" : `window.cds.state.view !== '${was}'`
      const did = await is(does, 3000).then(() => true, () => false)
      const after = await page.evaluate(() => { const { state } = /** @type {any} */ (window).cds; return { discOut: Boolean(state.chosen), resting: document.body.classList.contains('quiet') } })
      if (!did || after.discOut || after.resting) wrong.push(`${name}, fading: ${what} at ${held.opacity.toFixed(2)} opacity: ${JSON.stringify({ did, ...after })}`)
      // As it was, for what is looked at next.
      if (box === '#more') await page.keyboard.press('Escape')
      await page.evaluate((view) => {
        const { cds } = /** @type {any} */ (window)
        // What the keys left on a button would hold them there.
        ;/** @type {HTMLElement | null} */ (document.activeElement)?.blur()
        if (cds.state.chosen) cds.leave()
        if (cds.state.view !== view) /** @type {HTMLElement} */ (document.querySelector(`#views button[data-view="${view}"]`))?.click()
      }, was)
      await is(`!document.querySelector('dialog[open]') && !window.cds.state.chosen && !window.cds.state.then && window.cds.state.view === '${was}'`)
    }
    await page.emulateMediaFeatures([])
    console.log(wrong.length > had ? `BAD ${wrong.slice(had).join('\nBAD ')}` : `ok  ${name}: half way out, a button is still for the finger`)
  }

  /** @param {keyof typeof LEAVES} place */
  async function check(place) {
    const at = `${name}, ${place}`
    const had = wrong.length
    const say = (/** @type {string} */ what) => console.log(wrong.length > had ? `BAD ${wrong.slice(had).join('\nBAD ')}` : `ok  ${at}: ${what}`)
    if (!(await comes())) wrong.push(`${at}: they are not there as it begins`)
    const before = await still()
    await shot(`${place}-shown`)
    const left = await leaves()
    if (left !== LEAVES[place]) wrong.push(`${at}: left alone, they ${left ? 'leave' : 'stay'}`)
    await shot(`${place}-left`)
    if (await still() !== before) wrong.push(`${at}: something moves as they leave: ${before} ${await where()}`)
    if (!LEAVES[place]) return say('they stay')
    if (!left) return say('')
    if (place !== 'read') {
      const kept = await page.evaluate(() => {
        const all = [...document.querySelectorAll('#close-up, #views')].filter((e) => e.checkVisibility())
        const takes = all.some((e) => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) })
        return { room: all.length > 0, takes, keys: all.some((e) => e.contains(document.activeElement)) }
      })
      if (!kept.room || kept.takes || kept.keys) wrong.push(`${at}: out of sight they have to keep their room, and take neither a finger nor the keys: ${JSON.stringify(kept)}`)
    }
    for (const [what, act] of Object.entries({ ...screen.mobile ? TOUCH : MOUSE, ...PAD })) {
      const pad = what in PAD
      if (pad) await plug(true)
      await act()
      if (!(await comes())) { wrong.push(`${at}: ${what} does not bring them`); if (pad) await plug(false); continue }
      if (await still() !== before) wrong.push(`${at}: something moves as ${what} brings them: ${before} ${await where()}`)
      // A key and a controller choose a button of the bar of what is read: it stays for them until they let go of it.
      if (place === 'read' && what !== 'a finger' && what !== 'the mouse') await page.keyboard.press('Escape')
      if (!(await leaves())) wrong.push(`${at}: they do not leave after ${what}`)
      if (pad) await plug(false)
    }
    say(`they leave, and come back with ${Object.keys({ ...screen.mobile ? TOUCH : MOUSE, ...PAD }).join(', ')}`)
  }

  try {
    await is('window.cds?.begun && window.cds.shown() && window.cds.comics?.items.length', 60000)
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.pad = null
      Object.defineProperty(navigator, 'getGamepads', { value: () => (w.pad ? [w.pad] : []) })
      w.cds.freeze(false)
      w.cds.speak('en')
      for (const what of ['play', 'pause']) w.cds.player[what] = async () => { w.played = true }
      w.cds.tutorial.skip()
      w.cds.showCollection('music')
      w.cds.player.position = () => (w.cds.now.trackId ? { at: 72, of: 200 } : null)
      w.cds.hud.come(3000)
    })
    // What a click leaves chosen is not kept once it is out of sight.
    if (!screen.mobile) {
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(3000))
      await wait(500)
      const on = await page.$eval('#views [aria-pressed="true"], #views button', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
      await page.mouse.click(on.x, on.y)
      await page.mouse.move(on.x, 200, { steps: 4 })
    }
    await check('explore')
    if (screen.mobile) {
      await touched('explore')
      await fading()
    }

    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
    await is('window.cds.state.chosen && !window.cds.state.then')
    await check('inspect')
    if (screen.mobile) await touched('inspect')

    await page.evaluate(async () => {
      const { cds } = /** @type {any} */ (window)
      const album = cds.state.chosen.album.id
      Object.assign(cds.now, { trackId: `t${album.slice(1)}-0`, albumId: album, playing: false })
      await cds.lyrics.follow(cds.now.trackId)
      cds.toggleLid()
    })
    await check('play')
    // Nor does a finger or a mouse that goes take them away.
    if (screen.mobile) await page.touchscreen.tap(screen.width / 2, 40)
    else await page.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' })))
    await wait(900)
    if (!(await page.evaluate(SEEN))) wrong.push(`${name}, play: they are sent away by hand`)

    await page.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('words')).click())
    await is("document.querySelector('#lyrics.on')")
    await check('lyrics')
    // The way out of the words: on them too, one touch brings the bar with Lyrics lit.
    if (screen.mobile) {
      const box = await page.$eval('#lyrics', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })
      await page.touchscreen.tap(box.x, box.y)
    } else await page.mouse.move(700, 300, { steps: 3 })
    if (!(await comes())) wrong.push(`${name}, lyrics: on the words nothing brings them`)
    assert.equal(await page.$eval('#words', (e) => e.getAttribute('aria-pressed')), 'true', 'Lyrics is lit')
    if (!(await leaves())) wrong.push(`${name}, lyrics: they do not leave`)
    await page.keyboard.press('Escape')
    await is('!window.cds.state.chosen && !window.cds.state.then')
    console.log(`ok  ${name}: back leaves the words`)

    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('comics'))
    await is("window.cds.collection === 'comics'")
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.comics.take(cds.comics.items[0], Math.round(cds.state.goal)) })
    await is("window.cds.comics.holds() === 'hand'")
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
    await is('document.querySelector("dialog.comic-ask[open]") || window.cds.comics.holds() === "reading"')
    await page.evaluate(() => /** @type {HTMLElement | null} */ (document.querySelector('.comic-ask .ways button:last-child'))?.click())
    await is('window.cds.comics.holds() === "reading" && window.cds.comics.reader()?.state().ready')
    await wait(1500)
    if (screen.mobile) await TOUCH['a finger']()
    else await MOUSE['the mouse']()
    await check('read')
  } finally {
    await close()
  }
}
