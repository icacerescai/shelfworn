// The bar under a disc in the hand, in a hidden browser, on a PC and on a telephone, by day and by night, with songs made up here:
// what it says, that all of it fits and nothing of it lies over the rest, and what each button does.
//
//   node tools/bar.mjs [--gpu] [--shots] [--only pc|phone|side]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { readInEveryState } from './pill-states.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'boolean' }, only: { type: 'string' } } })
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const SCREENS = { pc: { width: 1280, height: 720 }, phone: { width: 393, height: 851, scale: 2, mobile: true }, side: { width: 800, height: 360, scale: 2, mobile: true } }
const TRACKS = [
  { id: 'first', title: 'The first song', seconds: 228, codec: 'FLAC', disc: 1, number: 1, trouble: null },
  { id: 'second', title: 'A song whose name goes on for longer than any bar has room for, and then some', seconds: 4000, codec: 'FLAC', bits: 24, hz: 96000, disc: 1, number: 2, trouble: null }
]
const WORDS = { lines: Array.from({ length: 30 }, (_, i) => `A line made up for this, number ${i}`), times: Array.from({ length: 30 }, (_, i) => i * 6) }

for (const [name, screen] of Object.entries(SCREENS)) {
  if (values.only && values.only !== name) continue
  const collection = /** @type {any} */ ({ ...pretendCollection(12), tracks: () => TRACKS, lyrics: async (/** @type {string} */ id) => (id === 'first' ? WORDS : null) })
  const { page, close } = await openPage({ gpu: Boolean(values.gpu), query: `light&sharp=${values.shots ? 0.8 : 0.2}`, ...screen, collection })
  const is = (/** @type {string} */ what) => page.waitForFunction(what, { timeout: 30000 })
  const text = (/** @type {string} */ id) => page.$eval(`#${id}`, (e) => e.textContent)
  /** Every piece that is seen lies inside the bar, whole, and over no other. */
  async function fits(/** @type {string} */ when) {
    const wrong = await page.evaluate(() => {
      const bar = /** @type {HTMLElement} */ (document.getElementById('close-up'))
      const [all, pieces] = [bar.getBoundingClientRect(), ['back', 'before', 'play', 'after', 'words', 'mute', 'level', 'row-menu', 'bar-name', 'bar-quality', 'bar-time'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id))).filter((e) => e.getClientRects().length)]
      const boxes = pieces.map((e) => ({ id: e.id, r: e.getBoundingClientRect() }))
      const out = boxes.filter(({ r }) => r.left < all.left || r.right > all.right || r.top < all.top || r.bottom > all.bottom).map(({ id }) => `${id} is out of the bar`)
      if (all.left < 0 || all.right > innerWidth || all.bottom > innerHeight) out.push('the bar is out of the window')
      if (Math.abs(all.left - (innerWidth - all.right)) > 1) out.push('the bar is not in the middle')
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => { if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 0.5 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 0.5) out.push(`${a.id} lies over ${b.id}`) }))
      const [words, menu] = ['words', 'row-menu'].map((id) => /** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect())
      // What is pressed is in one line, all of one size; on a telephone held upright the three of the player are together, and the rest as far from each other.
      const pressed = boxes.filter(({ id }) => ['back', 'before', 'play', 'after', 'words', 'mute', 'row-menu'].includes(id)).sort((a, b) => a.r.left - b.r.left)
      for (const { id, r } of pressed) {
        if (Math.abs(r.top - pressed[0].r.top) > 1 || Math.abs(r.height - pressed[0].r.height) > 1) out.push(`${id} is not in line with ${pressed[0].id}`)
        if (['back', 'row-menu'].includes(id) && Math.abs(r.width - r.height) > 1) out.push(`${id} is not a circle`)
      }
      // Glass is for what leaves and what opens; the player is loose, and a word has a line, or is full once it is on.
      for (const { id } of pressed) {
        const s = getComputedStyle(/** @type {HTMLElement} */ (document.getElementById(id)))
        const [ring, ground] = [s.boxShadow !== 'none', s.backgroundColor !== 'rgba(0, 0, 0, 0)']
        const on = document.getElementById(id)?.ariaPressed === 'true'
        const is = id === 'words' ? (on ? ground && !ring : ring && !ground) ? 'right' : `${ring ? 'with' : 'without'} a line and ${s.backgroundColor}` : ring ? 'glass' : ground ? 'solid' : 'loose'
        const asked = id === 'words' ? 'right' : id === 'back' || id === 'row-menu' ? 'glass' : 'loose'
        if (is !== asked && !document.getElementById(id)?.matches(':hover')) out.push(`${id} is ${is}, and is to be ${asked}`)
      }
      // Two groups, one at each end, with one same space; held upright the player is in the middle of what is between them.
      const at = Object.fromEntries(pressed.map(({ id, r }) => [id, r]))
      const one = menu.left - words.right
      if (one < 3.5 || one > 16.5) out.push(`the lyrics are ${one} px from the menu`)
      for (const [a, b] of [['before', 'play'], ['play', 'after']]) if (Math.abs(at[b].left - at[a].right - one) > 1) out.push(`from ${a} to ${b} there are ${at[b].left - at[a].right} px, and ${one} at the right`)
      if (innerWidth < 601) {
        const [left, right] = [at.before.left - at.back.right, words.left - at.after.right]
        if (Math.abs(left - right) > 1) out.push(`the player is ${left} px from back and ${right} from the lyrics`)
      }
      // On a narrow one they are drawn smaller, for one line, and take the finger 4 px further each way. At 350 px or less the player, which has nothing round it, is narrower too.
      const least = innerWidth > 392 ? 44 : 40
      if (matchMedia('(pointer: coarse)').matches) for (const { id, r } of boxes) if (!id.startsWith('bar-') && Math.min(r.width, r.height) < (innerWidth > 350 || !['before', 'play', 'after'].includes(id) ? least : 32)) out.push(`${id} is small for a finger`)
      return out
    })
    assert.deepEqual(wrong, [], `${name}, ${when}`)
  }
  async function shot(/** @type {string} */ what) {
    if (!values.shots) return
    await mkdir('shots', { recursive: true })
    for (const theme of ['dark', 'light']) {
      if (await page.evaluate((theme) => (document.documentElement.dataset.theme === 'light') !== (theme === 'light'), theme)) await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#menu .look-btn')).click())
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(9000))
      await wait(1500)
      await page.screenshot({ path: `shots/bar-${name}-${what}-${theme}.png` })
    }
  }
  try {
    await is('window.cds?.begun && window.cds.shown()')
    await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      Object.assign(w, { at: 72, did: [] })
      const { player } = w.cds
      player.position = () => (w.cds.now.trackId ? { at: w.at, of: w.cds.now.trackId === 'first' ? 228 : 4000 } : null)
      player.seek = async (/** @type {number} */ to) => void (w.did.push(['seek', Math.round(to)]), (w.at = to))
      player.skip = async (/** @type {number} */ by) => void w.did.push(['skip', by])
      player.pause = async () => void w.did.push(['pause'])
      player.play = async (/** @type {string} */ id) => void w.did.push(['play', id])
      w.cds.freeze(false)
      w.cds.tutorial.skip()
      w.cds.choose(Math.round(w.cds.state.goal))
    })
    await is('!document.getElementById("close-up").hidden && document.getElementById("bar-quality").textContent')
    await wait(900)
    assert.equal(await page.$eval('#before', (e) => /** @type {HTMLButtonElement} */ (e).disabled), true, 'nothing sounds: there is nothing before it')
    await fits('a disc that does not sound')
    await page.evaluate(() => document.getElementById('play')?.click())
    assert.equal(await page.evaluate(() => /** @type {any} */ (window).did[0][0]), 'play', 'play is of the disc in the hand')
    step(`${name}: a disc that does not sound can be played, and all of the bar fits`)

    const song = (/** @type {string} */ id) => page.evaluate(async (id) => {
      const { cds } = /** @type {any} */ (window)
      Object.assign(cds.now, { playing: true, albumId: cds.state.chosen.album.id, trackId: id })
      await cds.lyrics.follow(id)
    }, id)
    await song('first')
    await is('document.getElementById("bar-name").textContent.startsWith("The first song · ")')
    assert.equal(await text('bar-time'), '1:12 / 3:48')
    assert.equal(await text('bar-quality'), 'FLAC')
    await fits('a disc that sounds')
    assert.ok(await page.$eval('#bar-name', (e) => e.scrollWidth <= e.clientWidth), 'a short name is read whole')
    await shot('shut')
    for (const id of ['before', 'after', 'play']) await page.evaluate((id) => document.getElementById(id)?.click(), id)
    assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).did.slice(1)), [['skip', -1], ['skip', 1], ['pause']])
    const line = await page.$eval('#place', (e) => { const r = e.getBoundingClientRect(); const knob = matchMedia('(pointer: coarse)').matches ? 24 : 16; return { left: r.left + knob / 2, width: r.width - knob, y: r.top + r.height / 2 } }) // the middle of the knob goes from here to here
    // By itself the bar leaves after a while, and then it takes no press: a mouse that comes to it brings it, and it is there to be pressed.
    await page.evaluate(() => /** @type {any} */ (window).cds.hud.left())
    await page.mouse.move(line.left + line.width * 0.32, line.y - 60)
    await page.mouse.move(line.left + line.width * 0.32, line.y)
    assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.hud.shown()), 'the mouse came to the bar, and it is not there')
    await page.mouse.down()
    await page.mouse.move(line.left + line.width * 0.75, line.y, { steps: 6 })
    await page.mouse.up()
    const sought = await page.evaluate(() => /** @type {any} */ (window).did.at(-1))
    assert.ok(sought[0] === 'seek' && Math.abs(sought[1] - 171) < 9, `dragged to ${sought}`)
    step(`${name}: it says the song, its time and its file, and moves it`)

    // How loud it is: on a PC in the bar. On a telephone that is for its own buttons, and a controller is told over the picture.
    const loud = () => page.evaluate(() => ({ level: Math.round(/** @type {any} */ (window).cds.sound.level * 100), muted: /** @type {any} */ (window).cds.sound.muted, bar: Math.round(Number(/** @type {HTMLInputElement} */ (document.getElementById('level')).value) * 100), sign: document.getElementById('mute')?.getAttribute('aria-label'), told: document.querySelector('#loudness.on .time')?.textContent ?? '' }))
    if (name === 'pc') {
      // The mouse is over the bar for as long as it is asked, however slow the machine: with the bar away the same is said over the picture.
      await page.mouse.move(640, 300)
      const at = await page.$eval('#level', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 8, width: r.width - 16, y: r.top + r.height / 2 } })
      await page.mouse.move(at.x, at.y)
      await page.mouse.click(at.x + at.width * 0.4, at.y)
      let now = await loud()
      assert.ok(Math.abs(now.level - 40) < 4 && now.bar === now.level, `a click on it: ${JSON.stringify(now)}`)
      const { level } = now
      await wait(300)
      await page.mouse.wheel({ deltaY: -100 })
      await wait(100)
      now = await loud()
      assert.deepEqual([now.level, now.bar, now.told], [level + 5, level + 5, ''], 'a notch of the wheel over it, said by the bar alone')
      await page.mouse.move(640, 300)
      for (const deltaY of [100, 500, -300]) await page.mouse.wheel({ deltaY })
      await wait(200)
      assert.equal((await loud()).level, level + 5, 'over the disc the wheel is not the volume')
      await page.mouse.move(at.x, at.y)
      await page.evaluate(() => document.getElementById('mute')?.click())
      now = await loud()
      assert.deepEqual([now.muted, now.bar, now.sign], [true, 0, 'Sound on'])
      await page.evaluate(() => document.getElementById('mute')?.click())
      assert.deepEqual(await loud(), { ...now, muted: false, bar: level + 5, sign: 'Mute' })
      // With the bar away, a controller changes it and it is said over the picture; a key brings the bar.
      await page.mouse.move(640, 300)
      await page.evaluate(() => /** @type {any} */ (window).cds.hud.left())
      await is('document.body.classList.contains("quiet")')
      await page.keyboard.press('ArrowDown')
      now = await loud()
      assert.deepEqual([now.level, now.bar, now.told], [level, level, ''], 'an arrow brings the bar, which says it')
      step('pc: the volume is in the bar, for a click, the wheel over it, silence and the arrows')
    } else {
      assert.equal(await page.$eval('#level', (e) => e.getClientRects().length), 0, 'on a telephone the volume is in the bar')
      await page.keyboard.press('ArrowDown')
      const now = await loud()
      assert.equal(now.told, `${now.level}%`, 'with no control in sight it is said over the picture')
      await is('!document.querySelector("#loudness.on")')
      step(`${name}: the volume is not in the bar, and a change of it is said for a moment`)
    }

    await page.evaluate(() => document.getElementById('words')?.click())
    await is('window.cds.state.chosen?.words === 1 && document.getElementById("words").getAttribute("aria-pressed") === "true"')
    if (name === 'pc') {
      const words = await page.$eval('#words', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, ink: getComputedStyle(e).color } })
      await page.mouse.move(words.x, words.y)
      await wait(400)
      assert.equal(await page.$eval('#words', (e) => getComputedStyle(e).color), words.ink, 'under the mouse the letters of a full pill are not read')
      await page.mouse.move(5, 5)
    }
    await shot('words')
    await page.evaluate(() => document.getElementById('words')?.click())
    await is('document.getElementById("words").getAttribute("aria-pressed") === "false"')
    await page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
    await is('window.cds.state.chosen.open > 0.98')
    await fits('an open disc')
    await shot('open')
    if (name === 'pc') {
      // Round the open disc there is nothing to take by mistake, and over it the wheel is for nothing.
      const beside = (/** @type {number} */ turn) => page.evaluate((turn) => {
        const { stage, placed } = /** @type {any} */ (window).cds
        let [best, off] = [{ x: 0, y: 0 }, Infinity]
        for (let y = 0; y < innerHeight; y += 4) for (let x = 0; x < innerWidth; x += 4) {
          const at = stage.roundDisc(placed()[0], x, y)
          if (at && Math.abs(at.radius - 1.02) < 0.015 && Math.abs(at.turn - turn) < off) [best, off] = [{ x, y }, Math.abs(at.turn - turn)]
        }
        return best
      }, turn)
      const held = () => page.evaluate(() => { const { state, sound } = /** @type {any} */ (window).cds; return { yaw: state.chosen.yaw, pitch: state.chosen.pitch, level: sound.level, open: state.chosen.opening, asked: /** @type {any} */ (window).did.length } })
      const [from, to] = [await beside(0.3), await beside(0.5)]
      const rested = await held()
      for (const at of [from, { x: from.x - 60, y: from.y - 60 }]) {
        await page.mouse.move(at.x, at.y)
        for (const deltaY of [100, -300]) await page.mouse.wheel({ deltaY })
      }
      await wait(300)
      assert.deepEqual(await held(), rested, 'with a disc in the hand the wheel changes nothing')
      await page.mouse.move(from.x, from.y)
      await wait(400)
      await page.mouse.down()
      await page.mouse.move(to.x, to.y, { steps: 6 })
      await page.mouse.up()
      const turned = await held()
      assert.deepEqual(turned, rested, 'a drag round the disc of an open case moves neither the case nor the song')
      // In the menu too the wheel is for the volume only over it, and only if it begins there.
      await page.evaluate(() => { document.getElementById('row-menu')?.click() })
      await is('document.getElementById("menu").open')
      await wait(500)
      const volume = await page.$eval('#menu .vol-row input', (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
      const { level } = await held()
      await page.mouse.move(volume.x, volume.y)
      await page.mouse.wheel({ deltaY: -100 })
      await wait(100)
      assert.ok(Math.abs((await held()).level - level - 0.05) < 0.001, 'a notch over the volume of the menu is 5 in 100')
      await page.mouse.wheel({ deltaY: 100 })
      await wait(300)
      await page.mouse.move(volume.x, volume.y - 80)
      await page.mouse.wheel({ deltaY: 20 })
      // The panel rolls, and leaves the volume under a pointer that is still: the next notch, however late, is not for it.
      const rolls = (/** @type {string} */ by) => page.$eval('#menu .vol-row', (e, by) => { /** @type {HTMLElement} */ (e).style.translate = by }, by)
      await rolls('0 -80px')
      await wait(400)
      assert.ok(await page.evaluate((x, y) => document.elementFromPoint(x, y)?.closest('.vol-row'), volume.x, volume.y - 80), 'the volume is not under the pointer')
      await page.mouse.wheel({ deltaY: 20 })
      await wait(100)
      assert.ok(Math.abs((await held()).level - level) < 0.001, 'on its way down the menu the wheel leaves the volume alone')
      await rolls('')
      await wait(400)
      await page.mouse.move(volume.x, volume.y)
      await page.mouse.wheel({ deltaY: -100 })
      await wait(100)
      assert.ok(Math.abs((await held()).level - level - 0.05) < 0.001, 'with the pointer taken to the volume the wheel is for it again')
      await page.keyboard.press('Escape')
      await is('!document.getElementById("menu").open')
      step('pc: round the open disc nothing moves the song, and the wheel is for the volume only over it, in the menu too')
    }
    const ends = () => page.evaluate(() => ['bar-quality', 'bar-time'].map((id) => Math.round(/** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().right)))
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.state.chosen.album.artist = 'Somebody and the Orchestra of a Town with a Very Long Name Indeed'; cds.now.trackId = 'second'; cds.hud.come(9000) })
    await is('document.getElementById("bar-quality").textContent === "FLAC 24/96"')
    const [, time] = await ends()
    await song('second')
    await fits('a long name')
    assert.equal((await ends())[1], time, 'a long name moves the time')
    assert.ok(await page.$eval('#bar-name', (e) => e.scrollWidth > e.clientWidth && e.clientWidth > 40), 'a long name is cut, and still read')
    await shot('long')
    // A song with no lyrics: the button is as any other, and says so when it is pressed.
    for (const [lang, says] of Object.entries({ en: 'This song has no lyrics.', es: 'Esta canción no tiene letra.' })) {
      await page.evaluate((lang) => { const { cds } = /** @type {any} */ (window); cds.speak(lang); cds.hud.come(9000) }, lang)
      await readInEveryState(page, `${name}, ${lang}, a song with no lyrics`)
      await page.evaluate(() => document.getElementById('words')?.click())
      await is(`document.getElementById("note").classList.contains("on") && document.getElementById("note").textContent === ${JSON.stringify(says)}`)
    }
    await page.evaluate(() => /** @type {any} */ (window).cds.speak('en'))
    step(`${name}: the lyrics come and go from the bar, and a long name does not push anything out`)
    if (name === 'phone') {
      await page.evaluate(() => /** @type {any} */ (window).cds.speak('es'))
      for (const width of [360, 320]) {
        await page.setViewport({ width, height: 640, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
        await wait(700)
        await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(9000))
        await fits(`${width} px in Spanish`)
      }
      step('phone: all of it fits down to 320 px, in Spanish')
    }
  } finally {
    await close()
  }
}
process.exit()
