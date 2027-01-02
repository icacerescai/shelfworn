// The signature as the person sees it: every time the app opens, for as long as the shelf takes, without a stop while everything
// loads behind it, ended by a press, and without motion. A press before the shelf is there is tools/signature-skip.mjs, and how
// it goes by when the shelf is ready tools/signature-short.mjs. And how long the app takes to open with it.
// The collection is made up, and the pictures are left in shots/.
//
// The door of the site plays it too, from the same code (src/signature-play.js): the site is built and opened at the end,
// in English and Spanish, light and dark, as a telephone and as a PC.
//
//   node tools/signature.mjs [--gpu]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import sharp from 'sharp'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const gpu = process.argv.includes('--gpu')
const size = gpu ? { width: 1600, height: 900, query: 'auto' } : { width: 960, height: 540, query: 'light&sharp=0.6' }
await mkdir('shots', { recursive: true })
const up = () => document.getElementById('signature') !== null
/** Seconds: when its pile has landed, an early end, from when it no longer ends early, and all of it. */
const [LANDED, ENDS, LATEST, WHOLE] = [2.02, 0.8, 4.64, 6]
const NEAR = 0.3 // how far apart the page and its worker may count the same moment, on a busy PC
/** Of all of it: at 60 a second there are 360. A PC that draws without a card, with other work, gets this many at least. */
const [PICTURES, WORST] = gpu ? [340, 60] : [240, 200]

const PASS = 280 // milliseconds from the signature to the shelf
const DARK = 0.01 // of the picture lit: with less there is neither signature nor shelf, and the buttons are half of that
/** Milliseconds of nothing, at the most, from the signature to the shelf: its cases come in from outside the picture. */
const GAP = gpu ? 250 : 600

/** Opens the page again as another day would. @param {import('puppeteer-core').Page} page */
async function another(page) {
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
}

/** Runs in the page: writes down the keys that reach it, and when the signature has gone and there are discs to be seen. */
function watch() {
  const seen = /** @type {any} */ (window)
  seen.keys = []
  // A shelf that is late: its list comes so many seconds after the signature began.
  const late = Number(localStorage.getItem('late'))
  const ask = window.fetch
  if (late) window.fetch = async (what, how) => {
    if (String(what).startsWith('/api/albums')) {
      let begins
      while (!(begins = /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName('signature begins')[0]))) await new Promise((resolve) => setTimeout(resolve, 20))
      await new Promise((resolve) => setTimeout(resolve, begins.detail + late * 1000 - performance.now()))
    }
    return ask(what, how)
  }
  // Before the signature's own, that keeps it.
  for (const what of /** @type {const} */ (['pointerdown', 'keydown'])) addEventListener(what, () => {
    const cover = document.getElementById('signature')
    seen.inTime ??= Boolean(cover && cover.style.pointerEvents !== 'none')
  }, true)
  for (const what of /** @type {const} */ (['keydown', 'keyup'])) addEventListener(what, (e) => seen.keys.push(`${what} ${e.code} ${e.repeat}`), true)
  requestAnimationFrame(function tick() {
    const there = document.getElementById('signature')
    // How much of the shelf was drawn while the signature still covered it.
    if (there && there.style.pointerEvents !== 'none') seen.under = Math.max(seen.under ?? 0, seen.cds?.stage.drawn() ?? 0)
    if (there) seen.was = true
    else if (seen.was) seen.left ??= performance.now()
    if (there || !(seen.cds?.stage.drawn() > 0)) requestAnimationFrame(tick)
    else seen.usable = performance.now()
  })
}

/** What opening cost: when it began, when the app could be seen behind it and when it was the person's, and its pictures. @param {import('puppeteer-core').Page} page */
const opening = (page) => page.waitForFunction(() => /** @type {any} */ (window).usable, { timeout: 60000 }).then(() => page.evaluate(() => {
  const { usable, left, under = 0 } = /** @type {any} */ (window)
  const mark = (/** @type {string} */ name) => /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName(name)[0])
  const at = (/** @type {number | undefined} */ t) => (t === undefined ? null : Math.round(t))
  return { begins: at(mark('signature begins')?.detail), ready: at(mark('signature ready')?.startTime), free: at(mark('signature may leave')?.startTime), left: at(left), usable: Math.round(usable), under: Number(under), .../** @type {Partial<import('../src/signature-painter.js').Went>} */ (mark('signature')?.detail) }
}))
/** Seconds that the signature lasted. @param {Awaited<ReturnType<typeof opening>>} it */
const lasted = (it) => (it.early === null || it.early === undefined ? WHOLE : it.early + ENDS)
/** Whether it stood still for a while, or drew too few pictures. @param {Awaited<ReturnType<typeof opening>>} it */
const stopped = (it) => !(Number(it.pictures) >= (PICTURES * lasted(it)) / WHOLE && Number(it.worst) <= WORST)
/** All that is asked of it but that it did not stop. @param {Awaited<ReturnType<typeof opening>>} it @param {string} name */
function cameToItsEnd(it, name) {
  console.log(`${name}:`, JSON.stringify(it))
  assert.ok(it.begins !== null && it.early !== undefined, `${name}: it did not play`)
  const ready = (Number(it.free ?? Infinity) - it.begins) / 1000
  if (it.early === null) assert.ok(ready > LATEST - NEAR, `${name}: the shelf was ready at ${ready} s and it did not end early`)
  else assert.ok(Math.abs(it.early - Math.max(LANDED, ready)) < NEAR, `${name}: the shelf was ready at ${ready} s and it began to end at ${it.early}`)
  assert.ok(Number(it.left) - it.begins >= lasted(it) * 1000 - 100, `${name}: it did not come to its end`)
  // Nobody sees it there, and without a fast card drawing it takes what the signature is drawn with: its pieces stop in the
  // air. A PC with one times itself by drawing it, so there it is not looked at.
  if (!gpu) assert.ok(it.under === 0, `${name}: ${it.under} cases were drawn under the signature`)
}
/** @param {Awaited<ReturnType<typeof opening>>} it @param {string} name */
function playedInFull(it, name) {
  cameToItsEnd(it, name)
  assert.ok(!stopped(it), `${name}: it stopped while the app was loading`)
}
/** How much of a picture is lit, from 0 to 1. @param {string | Buffer} picture */
async function lit(picture) {
  const { data } = await sharp(picture).greyscale().raw().toBuffer({ resolveWithObject: true })
  return data.reduce((n, v) => n + Number(v > 60), 0) / data.length
}

/** The PC of who runs this may ask for less movement, as GitHub's do. @param {import('puppeteer-core').Page} page @param {'reduce' | 'no-preference'} value */
const moving = (page, value) => page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value }])

/** The first opening that is timed, in a browser just made. */
async function inNewBrowser() {
  const browser = await openPage({ ...size, gpu, collection: pretendCollection(30), first: true, signature: true })
  try {
    await browser.page.evaluateOnNewDocument(watch)
    await moving(browser.page, 'no-preference')
    await another(browser.page)
    return { ...browser, first: await opening(browser.page) }
  } catch (error) {
    await browser.close()
    throw error
  }
}

// One stop does not say whose it is. GitHub's machines have 4 processors and no graphics card, and stop it about 1 time in
// 15, each at another moment, with nothing for its painter to do but wait. A stop that is the app's comes again, so another
// browser as new as that one opens it once more, and that one is not forgiven.
let browser = await inNewBrowser()
if (stopped(browser.first)) {
  cameToItsEnd(browser.first, 'the first time')
  console.log('it stopped, so another new browser opens it')
  await browser.close()
  browser = await inNewBrowser()
}
const { page, close, first } = browser
try {
  playedInFull(first, 'the first time')
  await another(page)
  playedInFull(await opening(page), 'the second')

  /** Opens it and films what is on the screen as it leaves. @param {string} name @param {number} late seconds from its beginning to the list of the shelf, or 0 for at once */
  async function filmed(name, late) {
    /** @type {{ at: number, data: string }[]} */
    const film = []
    const cdp = await page.createCDPSession()
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      film.push({ at: Number(metadata.timestamp) * 1000, data })
      void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    })
    await page.evaluate((late) => localStorage.setItem('late', String(late)), late)
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 60, everyNthFrame: 1 })
    await another(page)
    const it = await opening(page)
    await new Promise((resolve) => setTimeout(resolve, 2500))
    await cdp.send('Page.stopScreencast')
    const leaves = await page.evaluate((left) => (localStorage.removeItem('late'), performance.timeOrigin + Number(left)), it.left) - PASS
    await cdp.detach()
    const seen = await Promise.all(film.map(async ({ at, data }) => ({ at: Math.round(at - leaves), lit: await lit(Buffer.from(data, 'base64')) })))
    /** How long there was nothing, at the longest: each picture stays until the next. */
    let [gap, from] = [0, /** @type {number | null} */ (null)]
    for (const { at, lit } of [...seen, { at: 2500, lit: 1 }]) {
      if (from !== null && at > 0) gap = Math.max(gap, at - Math.max(from, 0))
      from = lit < DARK ? from ?? at : null
    }
    console.log(`${name}:`, JSON.stringify({ ...it, gap }), `lit, each with its milliseconds from when it leaves: ${seen.filter(({ at }) => at > -100 && at < 1200).map(({ at, lit }) => `${at}:${(100 * lit).toFixed(1)}%`).join(' ')}`)
    assert.ok(seen.some(({ at, lit }) => at > PASS && lit >= DARK), `${name}: the shelf was not seen`)
    assert.ok(gap <= GAP, `${name}: nothing was to be seen for ${gap} ms as it left`)
    return it
  }
  const quick = await filmed('a quick shelf', 0)
  if (gpu) assert.ok(Number(quick.left) - Number(quick.begins) < 3500, 'the shelf was ready and it stayed')
  const slow = await filmed('a slow shelf', LATEST + 0.2)
  assert.equal(slow.early, null, 'the shelf was late and it did not play whole')
  assert.ok(Number(slow.left) - Number(slow.begins) >= WHOLE * 1000 - 100 && Number(slow.left) >= Number(slow.ready), 'it left before the shelf was ready')

  // Its pictures on their own: taking one holds the others back.
  await another(page)
  for (const [name, from] of /** @type {const} */ ([['start', 900], ['middle', 1700]])) {
    await page.waitForFunction((from) => performance.now() > /** @type {any} */ (performance.getEntriesByName('signature begins')[0])?.detail + from, { timeout: 30000 }, from)
    await page.screenshot({ path: `shots/signature-${name}.png` })
    assert.ok(await lit(`shots/signature-${name}.png`) > 0.003, `${name}: nothing is seen of it`)
  }
  await page.waitForFunction(() => Number(getComputedStyle(document.getElementById('signature') ?? document.body).opacity) < 1 || !document.getElementById('signature'), { polling: 'raf', timeout: 60000 })
  await page.screenshot({ path: 'shots/signature-passage.png' })
  await opening(page)

  const where = () => page.evaluate(() => {
    const { state } = /** @type {any} */ (window).cds
    return { chosen: state.chosen !== null, goal: state.goal }
  })
  const canBeSeen = () => page.waitForFunction(() => performance.getEntriesByName('signature ready').length, { polling: 20, timeout: 60000 })
  /** It leaves soon after the app can be seen, and a press that comes later is the app's: that one is not counted. @param {() => Promise<void>} press @param {() => Promise<void>} [undo] */
  async function pressed(press, undo) {
    for (let i = 0; i < 6; i++) {
      await another(page)
      await canBeSeen()
      await press()
      if (await page.evaluate(() => /** @type {any} */ (window).inTime)) return opening(page)
      await undo?.()
    }
    return assert.fail('no press came in time')
  }
  const clicked = await pressed(() => page.mouse.click(400, 300))
  console.log('ended by a click:', JSON.stringify(clicked))
  assert.ok(Number(clicked.left) - Number(clicked.ready) < 2500, 'the click did not end it')
  assert.deepEqual(await where(), { chosen: false, goal: 0 }, 'the click that ended it moved the app')
  console.log('ended by a key:', JSON.stringify(await pressed(() => page.keyboard.down('ArrowRight'), () => page.keyboard.up('ArrowRight'))))
  await page.keyboard.down('ArrowRight') // held down, it repeats
  await page.keyboard.up('ArrowRight')
  assert.deepEqual(await where(), { chosen: false, goal: 0 }, 'the key that ended it moved the app')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.goal === 1, { timeout: 20000 })
    .catch(async (error) => Promise.reject(new Error(`the next key did not move it: ${JSON.stringify(await page.evaluate(() => /** @type {any} */ (window).keys))} ${JSON.stringify(await where())}`, { cause: error })))
  console.log('ok: once the app can be seen a click and a key end it and do nothing else; the next key moves')

  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds, { timeout: 60000 })
  assert.equal(await page.evaluate(up), false)
  console.log('without it:', JSON.stringify(await opening(page)))

  await moving(page, 'reduce')
  await another(page)
  const still = await opening(page)
  console.log('reduced motion:', JSON.stringify(still))
  assert.equal(still.begins, null, 'it moved for who asked for less movement')
} finally {
  await close()
}

// A cover that comes late keeps the signature up well past the look that follows the start, at whether the card takes a
// picture: that one is not drawn under it either.
{
  const collection = pretendCollection(30)
  const { cover } = collection
  const slowly = async (/** @type {string} */ id) => (id === collection.albums[1].id && await new Promise((resolve) => setTimeout(resolve, 7000)), cover(id))
  const { page, close } = await openPage({ ...size, gpu, collection: { ...collection, cover: slowly }, first: true, signature: true })
  try {
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
    await page.evaluateOnNewDocument(watch)
    await another(page)
    playedInFull(await opening(page), 'one cover that comes late')
  } finally {
    await close()
  }
}

/**
 * Runs in the site's page: the theme it is opened in, and of each sound that begins, how long it is, how long after
 * beginning it is ended, and how loud it is where the rattle would be, from 3.4 to 4.5 s of it.
 * @param {string} theme
 */
function hears(theme) {
  localStorage.setItem('theme', theme)
  const sounds = (/** @type {any} */ (window).sounds = /** @type {{ seconds: number, ends: number | null, rattle: number }[]} */ ([]))
  const start = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (/** @type {[number?, number?, number?]} */ ...args) {
    const buffer = /** @type {AudioBuffer} */ (this.buffer)
    const stretch = buffer.getChannelData(0).subarray(Math.round(3.4 * buffer.sampleRate), Math.round(4.5 * buffer.sampleRate))
    const one = { seconds: buffer.duration, ends: /** @type {number | null} */ (null), rattle: stretch.reduce((most, x) => Math.max(most, Math.abs(x)), 0) }
    sounds.push(one)
    const began = (args[0] ?? 0) - (args[1] ?? 0)
    const stop = this.stop.bind(this)
    this.stop = (when = 0) => {
      one.ends = when - began
      stop(when)
    }
    return start.apply(this, args)
  }
}

/**
 * The signature at the door of the site: the same drawing and sound as the app's when the shelf is ready, ended by a press,
 * and none for who asked for less movement. The site never goes on to what the app does while it waits: its logo stays
 * still until the shelf is there.
 */
async function atTheDoor() {
  execFileSync(process.execPath, ['web/build.mjs'], { stdio: ['ignore', 'ignore', 'inherit'] })
  if (!gpu) process.env.SOFT ??= '1'
  const { visit } = await import('../web/tools/visit.mjs')
  const SLOW = 90000
  /** Seconds of its sound, at the most, when it leaves early: the pile lands and what sounds then dies away. */
  const DIES = 3.4
  /** Its sound, which is no shorter than all of it: those of the shelf are a moment. @param {import('puppeteer-core').Page} page */
  const its = (page) => page.evaluate((whole) => /** @type {any} */ (window).sounds.find((/** @type {{ seconds: number }} */ s) => s.seconds >= whole) ?? null, WHOLE)
  const inside = () => !document.getElementById('door') && !document.body.classList.contains('outside') && !document.body.classList.contains('arriving')
  /** @typedef {{ path: '/' | '/es/', theme: 'light' | 'dark', screen: 'phone' | 'desk', press?: boolean, reduced?: boolean }} How */
  const called = (/** @type {How} */ { path, theme, screen, press, reduced }) => `the door, ${path === '/' ? 'en' : 'es'}, ${theme}, ${screen}${press ? ', pressed' : ''}${reduced ? ', less movement' : ''}`
  /** @param {How} how @param {(path: string) => Promise<void> | void} [gate] */
  const open = ({ path, theme, screen, reduced }, gate) => visit({ path, screen, reduced, gate, language: path === '/' ? 'en-US' : 'es-AR', before: async (page) => { await page.evaluateOnNewDocument(hears, theme) } })

  /** @param {How} asked */
  async function comeIn(asked) {
    const { path, theme, screen, press = false, reduced = false } = asked
    const name = called(asked)
    const v = await open(asked)
    const { page } = v
    try {
      await page.waitForSelector('#enter.ready', { timeout: SLOW })
      if (screen === 'desk') await page.click('#enter')
      else await page.tap('#enter')
      if (!reduced) {
        await page.waitForFunction(() => performance.getEntriesByName('signature begins')[0], { timeout: SLOW })
        await v.wait(press ? 900 : 2600)
        if (press) await (screen === 'desk' ? page.mouse.click(40, 40) : page.touchscreen.tap(40, 40))
        else {
          const { channels } = await sharp(await page.screenshot({ path: `shots/signature-site-${path === '/' ? 'en' : 'es'}-${theme}-${screen}.png` })).stats()
          assert.ok(theme === 'light' ? channels[0].mean > 140 : channels[0].mean < 80, `${name}: the ground is not that of the theme`)
          assert.ok(channels[0].stdev > 4, `${name}: nothing is drawn`)
        }
      }
      await page.waitForFunction(inside, { timeout: SLOW })
      const how = await page.evaluate(() => /** @type {any} */ (performance.getEntriesByName('signature')[0])?.detail ?? null)
      const sound = await its(page)
      if (reduced) {
        assert.equal(await page.evaluate(() => performance.getEntriesByName('signature begins').length), 0, `${name}: it moved`)
        assert.equal(sound, null, `${name}: it sounded`)
      } else {
        assert.ok(sound, `${name}: its sound did not begin`)
        assert.ok(sound.ends !== null && sound.ends <= DIES, `${name}: its sound goes on after it: ${JSON.stringify(sound)}`)
        assert.ok(sound.rattle < 0.001, `${name}: the rattle is in its sound`)
        if (!press) {
          assert.ok(how?.pictures > 30, `${name}: it was not drawn apart, as the app draws it: ${JSON.stringify(how)}`)
          assert.ok(how.early !== null && Math.abs(how.early - LANDED) < NEAR, `${name}: it did not leave as soon as its pile had landed: ${how.early}`)
        } else assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen), null, `${name}: the press did something else too`)
      }
      assert.equal(await page.evaluate(() => document.querySelectorAll('#signature').length), 0, `${name}: something of it was left`)
      assert.deepEqual([v.outside, v.errors], [[], []])
      console.log(`ok ${name}`, how ? JSON.stringify(how) : '')
    } finally {
      await v.close()
    }
  }

  /**
   * The shelf is held back for longer than it takes to say so: by its list, which the app has words for, or by a few of its
   * covers, which the door says in the same words.
   * @param {How} asked @param {'list' | 'covers'} what @param {boolean} [again] whether the button that asks again is pressed
   */
  async function heldBack(asked, what, again = false) {
    const name = `${called(asked)}, held back by its ${what}${again ? ', asked again' : ''}`
    let free = () => {}
    const held = new Promise((resolve) => { free = () => resolve(undefined) })
    let covers = 0
    const v = await open(asked, (path) => ((what === 'list' ? path === '/api/albums' : path.startsWith('/covers/') && ++covers <= 4) ? held : undefined))
    const { page } = v
    try {
      await page.waitForSelector('#enter', { timeout: SLOW })
      await v.wait(1500)
      await page.click('#enter')
      await page.waitForFunction(() => performance.getEntriesByName('signature begins')[0], { timeout: SLOW })
      const picture = async () => sharp(await page.screenshot()).raw().toBuffer()
      await v.wait(3500)
      const early = await picture()
      await v.wait(2500)
      assert.ok(early.equals(await picture()), `${name}: something moves while it waits`)
      assert.equal(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.getElementById('stage'))).visibility), 'hidden', `${name}: the cases are seen before the shelf is there`)
      await page.waitForSelector('#stuck[open]', { timeout: 20000 })
      await v.wait(400)
      await page.screenshot({ path: `shots/signature-site-held-${what}.png` })
      const panel = await page.$eval('#stuck', (e) => ({ top: e.getBoundingClientRect().top / innerHeight, says: document.getElementById('stuck-says')?.textContent }))
      assert.ok(panel.top > 0.55, `${name}: what it says covers the logo: ${JSON.stringify(panel)}`)
      assert.match(panel.says ?? '', asked.path === '/' ? /taking long/ : /tardando/)
      const sound = await its(page)
      assert.ok(sound.ends !== null && sound.ends <= DIES && sound.rattle < 0.001, `${name}: it sounds while it waits: ${JSON.stringify(sound)}`)
      if (again) {
        const reloaded = page.waitForNavigation({ timeout: 20000 })
        await page.click('#stuck-again')
        // The list is asked for again where the app was asking for it; for the rest, the page starts again.
        if (what === 'covers') await reloaded
        else reloaded.catch(() => {})
      }
      free()
      await page.waitForFunction(what === 'covers' && again ? () => document.getElementById('enter')?.classList.contains('ready') : inside, { timeout: SLOW })
      assert.equal(await page.evaluate(() => document.querySelector('#stuck[open]')), null, `${name}: what it says stays`)
      console.log(`ok ${name}`)
    } finally {
      free()
      await v.close()
    }
  }

  for (const path of /** @type {const} */ (['/', '/es/'])) for (const theme of /** @type {const} */ (['light', 'dark'])) for (const screen of /** @type {const} */ (['phone', 'desk'])) await comeIn({ path, theme, screen })
  await comeIn({ path: '/', theme: 'light', screen: 'desk', press: true })
  await comeIn({ path: '/es/', theme: 'dark', screen: 'phone', press: true })
  await comeIn({ path: '/', theme: 'light', screen: 'phone', reduced: true })
  await heldBack({ path: '/', theme: 'light', screen: 'phone' }, 'list')
  await heldBack({ path: '/es/', theme: 'dark', screen: 'desk' }, 'covers')
  await heldBack({ path: '/es/', theme: 'light', screen: 'phone' }, 'covers', true)
}
await atTheDoor()
process.exit()
