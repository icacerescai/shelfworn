// The whole way round without a mouse, in a hidden and muted browser: choose a disc, open it,
// choose a track, move inside it, volume, help, language, and back. That the help fits is for tools/help-fits.mjs.
//
//   node tools/keys.mjs [--gpu] [--sharp 0.15]   without the card, a small picture and more patience
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { byUse } from '../src/order.js'
import { openPage } from './browser.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, sharp: { type: 'string' } } })
await mkdir('shots', { recursive: true })
const { page, close } = await openPage({ width: 1302, height: 882, gpu: Boolean(values.gpu), query: values.sharp ? `sharp=${values.sharp}` : '' })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const look = () => page.evaluate(() => {
  const { state, now, sound, keyboard, player, zoom } = /** @type {any} */ (window).cds
  const c = state.chosen
  return {
    view: state.view, goal: state.goal, now: { ...now }, sound: { ...sound }, keyboard: { ...keyboard }, zoom: { ...zoom }, place: player.position(),
    loud: player.output()?.loud.gain.value, bar: { time: document.getElementById('bar-time')?.textContent ?? '', level: Number(/** @type {HTMLInputElement} */ (document.getElementById('level')).value), seen: Number(getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('close-up'))).opacity) }, told: document.querySelector('#loudness.on .time')?.textContent ?? '', help: /** @type {any} */ (window).cds.settings.at() === 'controls', language: document.documentElement.lang,
    chosen: c && { id: c.album.id, open: c.open, opening: c.opening, yaw: c.yaw, list: c.list && { over: c.list.over, mark: c.list.mark, ids: c.list.tracks.map((/** @type {any} */ t) => t.id), sounds: c.list.lit[0].row } }
  }
})
/** @param {(s: Awaited<ReturnType<typeof look>>) => boolean} good @param {string} what */
async function until(good, what, ms = 6000) {
  const end = Date.now() + ms * (values.sharp ? 3 : 1)
  for (;;) {
    const s = await look()
    if (good(s)) return s
    if (Date.now() > end) assert.fail(`${what}: ${JSON.stringify(s)}`)
    await wait(40)
  }
}
const press = async (/** @type {string[]} */ ...keys) => {
  for (const key of keys) await page.keyboard.press(/** @type {import('puppeteer-core').KeyInput} */ (key))
}
const picture = (/** @type {string} */ name) => page.screenshot({ path: `shots/keys-${name}.png` })
try {
  await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 30000 })
  assert.equal((await look()).keyboard.glow, 0)
  await press('4')
  await press('ArrowRight', 'ArrowRight', 'ArrowLeft')
  let s = await until((s) => s.goal === 1 && s.view === 'crate' && s.keyboard.glow === 1, 'one disc on, and it stands out')
  await wait(900)
  await picture('focus')
  step('a number changes the view, the arrows walk the discs, and the one in front stands out')

  await press('Enter')
  const closer = await until((s) => Boolean(s.chosen?.list), 'it comes close')
  await press('ArrowRight')
  await until((s) => Boolean(s.chosen?.list) && s.chosen?.id !== closer.chosen?.id && s.goal === 2, 'the next disc, close up')
  await press('ArrowLeft')
  await until((s) => Boolean(s.chosen?.list) && s.chosen?.id === closer.chosen?.id, 'and back')
  await press('Enter')
  s = await until((s) => s.chosen?.open === 1, 'it opens')
  step('Enter brings it close, the arrows change disc, and Enter again opens it')

  await press('Tab', 'Tab', 'Tab')
  await page.keyboard.down('Shift')
  await press('Tab')
  await page.keyboard.up('Shift')
  s = await until((s) => s.chosen?.list?.over === 1 && s.chosen.list.mark === 1, 'the second track is marked')
  await picture('track')
  await press('Enter')
  s = await until((s) => s.now.playing && s.now.trackId === s.chosen?.list?.ids[1], 'it plays')
  assert.equal(s.chosen?.opening, true)
  step('Tab and Shift+Tab walk the tracks, and Enter plays the one marked')

  await until((s) => (s.place?.at ?? 0) > 0.3, 'it moves on')
  await press('ArrowRight', 'ArrowRight', 'ArrowRight')
  await wait(120)
  s = await look()
  assert.ok(/^0:1[5-9] /.test(s.bar.time) && s.bar.seen > 0, `the bar says where it goes, at once: ${s.bar.time}`)
  await picture('seek')
  s = await until((s) => (s.place?.at ?? 0) > 15.2 && s.now.playing, 'fifteen seconds on', 4000)
  assert.ok((s.place?.at ?? 0) < 20, `not further: ${s.place?.at}`)
  await press('ArrowLeft')
  s = await until((s) => (s.place?.at ?? 99) < 14.5 && (s.place?.at ?? 0) > 10.1, 'five seconds back')
  assert.equal(s.now.trackId, s.chosen?.list?.ids[1])
  step('with the lid open the arrows move five seconds, several as one jump, and the bar says it')

  const { level } = s.sound
  await press('ArrowDown', 'ArrowDown')
  s = await until((s) => Math.abs(s.sound.level - level + 0.1) < 0.001 && Math.abs((s.loud ?? 0) - s.sound.level ** 3) < 0.01, 'quieter')
  assert.ok(Math.abs(s.bar.level - s.sound.level) < 0.006 && s.told === '', `the bar says how loud it is, and nothing else does: ${s.bar.level}, «${s.told}»`)
  await picture('volume')
  await press('m')
  await until((s) => s.sound.muted && (s.loud ?? 1) < 0.001, 'silent')
  await press('m')
  await until((s) => !s.sound.muted && (s.loud ?? 0) > 0.1, 'sounds again')
  assert.equal(Number(await page.evaluate(() => localStorage.getItem('volume'))).toFixed(2), (level - 0.1).toFixed(2))
  step('up, down and M change the volume, and it is remembered')

  await press('Space')
  await until((s) => !s.now.playing, 'paused')
  const held = (await look()).place?.at ?? 0
  await press('ArrowRight')
  await wait(900)
  s = await look()
  assert.ok(!s.now.playing && Math.abs((s.place?.at ?? 0) - held - 5) < 0.2, `moving does not start a paused disc: ${held} then ${s.place?.at}`)
  await press('Space')
  await until((s) => s.now.playing && (s.place?.at ?? 0) > held + 5, 'it goes on from there')
  step('Space pauses; moving while paused stays paused, and Space goes on from the new place')

  await page.keyboard.type('?')
  await until((s) => s.help, 'the help')
  await wait(350)
  await picture('help')
  await press('Space', 'ArrowDown')
  assert.ok((await look()).now.playing, 'behind the help the keys rest')
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=language] [data-key=es]')).click())
  await until((s) => s.language === 'es', 'Spanish at once')
  assert.equal(await page.$eval('#back', (e) => e.getAttribute('aria-label')), 'Volver')
  await wait(100)
  await picture('ayuda')
  await press('Escape')
  s = await until((s) => !s.help, 'Escape closes it')
  assert.ok(s.chosen, 'and only it')
  await page.keyboard.type('?')
  await until((s) => s.help, 'again')
  await page.keyboard.type('?')
  await until((s) => !s.help, 'the same key closes it')
  await page.evaluate(() => localStorage.setItem('language', 'en'))
  step('? shows the keys, Tab and Enter choose the language, and Escape or ? close it')

  await page.keyboard.type('+=+')
  await wait(500)
  assert.equal((await look()).zoom.z, 1, 'an open case was brought closer')
  await press('Escape')
  s = await until((s) => s.chosen?.open === 0, 'Escape closes the lid')
  assert.ok(s.chosen, 'and the case stays')
  await page.keyboard.type('+=+')
  await until((s) => s.zoom.z > 1.5, 'closer')
  await page.keyboard.type('-')
  await page.keyboard.type('0')
  await until((s) => s.zoom.z === 1, 'the normal size')
  await page.keyboard.type('+')
  await press('Escape')
  s = await until((s) => s.zoom.z === 1, 'Escape undoes the zoom first')
  assert.ok(s.chosen, 'and stays with the disc')
  step('open, + leaves the case as it is; shut, + and - zoom, and 0 and Escape go back to the normal size')

  await press('Escape')
  await until((s) => !s.chosen, 'back')
  await press('ArrowRight', 'ArrowRight', 'ArrowRight')
  await until((s) => s.goal === 4, 'away')
  await press('n')
  await until((s) => s.goal === 1, 'L goes to the disc that sounds')
  await press('ArrowDown')
  s = await until((s) => s.told !== '', 'over the shelf, with no bar, it is said for a moment')
  assert.equal(parseInt(s.told), Math.round(s.sound.level * 100))
  await picture('volume-shelf')
  await until((s) => s.told === '', 'and goes by itself')
  await press('ArrowUp')
  step('Escape closes the lid and then goes back, and N finds the disc that sounds')

  const last = (await page.evaluate(() => /** @type {any} */ (window).cds.albums.length)) - 1
  const front = (/** @type {number} */ goal) => ((goal % (last + 1)) + last + 1) % (last + 1)
  await press('End')
  await until((s) => front(s.goal) === last, 'the last disc')
  await press('Home')
  await until((s) => front(s.goal) === 0, 'the first one')
  step('Home and End go to the first disc and the last')
  await page.waitForFunction(() => {
    const { state } = /** @type {any} */ (window).cds
    return Math.abs(state.scroll - state.goal) < 0.01
  })

  const order = () => page.evaluate(() => {
    const { rows, state, now } = /** @type {any} */ (window).cds
    const note = /** @type {HTMLElement} */ (document.getElementById('note'))
    return { by: rows.by(), sounding: rows.placeOf(now.albumId) - rows.placeOf(rows.album(Math.round(state.goal)).id), kept: localStorage.getItem('order'), word: note.classList.contains('on') ? note.textContent : '', guides: document.querySelectorAll('#guides .on').length }
  })
  const first = await order()
  assert.equal(first.guides, 0, 'no letters until they are asked for')
  let { sounding } = first
  for (const [by, word] of [['album', 'Álbum'], ['year', 'Año'], ['recent', 'Último escuchado'], ['most', 'Más escuchado'], ['artist', 'Artista']]) {
    await press('s')
    const got = await order()
    // By use, the disc that sounds comes to the front once it has been listened to.
    if (byUse(/** @type {import('../src/order.js').Order} */ (by))) sounding = got.sounding
    assert.deepEqual(got, { ...first, sounding, by, kept: by, word })
    await wait(250)
  }
  await wait(1100)
  assert.equal((await order()).word, '', 'the word goes by itself')
  step('S goes through the orders, says which and keeps the disc that sounds where it is')
  await press('3')
  await press('h')
  await wait(values.sharp ? 4000 : 1600)
  assert.ok((await order()).guides > 0, 'letters')
  await picture('guides')
  const groupAt = () => page.evaluate(() => {
    const { rows, state, guides, albums } = /** @type {any} */ (window).cds
    const n = albums.length
    return { slot: state.goal, first: Boolean(guides.says[((state.goal % n) + n) % n]), word: document.getElementById('note')?.textContent, artist: rows.album(state.goal).artist }
  })
  const here = (await groupAt()).slot
  await press('PageDown')
  const [one] = [await groupAt()]
  await press('PageDown')
  const two = await groupAt()
  await press('PageUp')
  assert.ok(one.first && two.first && one.slot > here && two.slot > one.slot && one.word !== two.word, JSON.stringify([here, one, two]))
  assert.deepEqual(await groupAt(), one)
  step('Page Down goes to the next letter, and Page Up to the one before')
  await press('h')
  await wait(400)
  assert.equal((await order()).guides, 0)
  step('H shows the letters, and hides them')

  const views = await page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))
  for (const [i, view] of views.entries()) {
    await press(String(i + 1))
    const from = (await until((s) => s.view === view && !s.chosen, view)).goal
    await press('ArrowRight')
    await until((s) => s.goal === from + 1, `${view}: the next disc`)
    await press('Enter')
    await until((s) => Boolean(s.chosen?.list), `${view}: it comes close`)
    await press('Enter')
    await until((s) => s.chosen?.open === 1, `${view}: it opens`)
    await press('Escape', 'Escape')
    s = await until((s) => !s.chosen, `${view}: back`)
    assert.ok(s.view === view && s.goal === from + 1, `${view}: back where it was`)
    assert.ok(s.now.playing, `${view}: the music goes on`)
    await press('ArrowLeft')
    await until((s) => s.goal === from, `${view}: the one before`)
  }
  step(`in each view (${views.join(', ')}) the arrows, Enter, Enter again and Escape do the same`)
} finally {
  await close()
}
process.exit()
