// The menu over a case whose disc sounds, with the page drawing all the while: a few Video choices, both skins, and the lyrics.
// Each one of the Video choices is in tools/video-electron-all.mjs.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-audio-'))
const path = join(dir, 'track.wav')
const rate = 8000
const samples = rate * 900
const wave = Buffer.alloc(44 + samples * 2)
wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8)
wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 2, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34)
wave.write('data', 36); wave.writeUInt32LE(samples * 2, 40)
for (let i = 0; i < samples; i++) wave.writeInt16LE(Math.round(500 * Math.sin(i * 0.25)), 44 + i * 2)
await writeFile(path, wave)
const collection = { ...pretendCollection(20), audio: async () => ({ path, size: wave.length, type: 'audio/wav', missing: null }), lyrics: async () => ({ lines: ['First line', 'Second line', 'Third line'], times: [0, 20, 40] }) }
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection, query: 'auto', open: true })
try {
  await page.evaluate(async () => {
    const w = /** @type {any} */ (window)
    const cds = w.cds
    cds.freeze(false)
    const album = cds.albums[0]
    const tracks = await (await fetch(`/api/tracks/${album.id}`)).json()
    await cds.player.play(album.id, tracks[0].id)
    await cds.bringClose(album, { open: 1, opening: true })
    w.beforeVideo = { chosen: cds.state.chosen, view: cds.state.view, token: {} }
  })
  await page.waitForFunction(() => {
    const c = /** @type {any} */ (window).cds
    return c.now.playing && (c.player.position()?.at ?? 0) > 0.1
  }, { timeout: 30000 })
  await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
  await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[1]).click())
  /** @type {[string, string[]][]} */
  const groups = [['preset', ['ultra', 'low']], ['glass', ['full', 'simple']]]
  for (const [setting, values] of groups) {
    if (setting === 'glass') await page.click('#menu [data-sub=video]')
    for (const value of values) {
    const before = await page.evaluate(() => /** @type {any} */ (window).cds.player.position().at)
    await page.click(`#menu [data-setting=${setting}] [data-key="${value}"]`)
    await page.waitForFunction((previous) => {
      const w = /** @type {any} */ (window)
      return w.cds.now.playing && (w.cds.player.position()?.at ?? 0) > previous
    }, { timeout: 15000 }, before).catch((error) => { throw new Error(`music stopped after ${setting} ${value}: ${error.message.split('\n')[0]}`) })
    const state = await page.evaluate(() => {
      const w = /** @type {any} */ (window)
      return { open: document.querySelector('#menu')?.hasAttribute('open'), focus: /** @type {HTMLElement} */ (document.activeElement).dataset.key, chosen: w.beforeVideo.chosen === w.cds.state.chosen, caseOpen: w.cds.state.chosen?.opening, view: w.cds.state.view === w.beforeVideo.view, values: w.cds.video, glass: w.cds.video.glass, overlay: w.cds.glass.isClear(), simpleClass: document.body.classList.contains('simple-glass') }
    })
    assert.deepEqual([state.open, state.focus, state.chosen, state.caseOpen, state.view], [true, value, true, true, true], `${setting} ${value}`)
    if (setting !== 'preset') assert.equal(String(state.values[setting]), value, `${setting} is applied`)
    assert.equal(state.overlay, state.glass === 'simple')
    assert.equal(state.simpleClass, state.glass === 'simple')
    // The cases are drawn, and the report says they are, as they would be after starting again.
    const drawing = await page.evaluate(async () => {
      const w = /** @type {any} */ (window)
      const open = window.open
      window.open = () => null
      try {
        const address = await w.cds.report()
        return { light: w.cds.stage.videoState().light, modest: w.cds.stage.modest, said: /Drawing: (\w+)/.exec(new URL(address).searchParams.get('body') ?? '')?.[1] }
      } finally {
        window.open = open
      }
    })
    const simple = state.glass === 'simple'
    assert.deepEqual([drawing.said, drawing.modest], [simple ? 'light' : 'full', simple], `${setting} ${value}: reported and drawn as glass ${state.glass}`)
    assert.equal(drawing.light, simple, `${setting} ${value}: buffers made for glass ${state.glass}`)
    }
  }
  await page.click('#menu .video-fine .sub-back')
  // How the cases look is with the shelf.
  await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[0]).click())
  // Its fine print is painted by the processor in CI, where each one takes some 20 seconds.
  for (const skin of ['classic', 'translucent', 'classic']) {
    const before = await page.evaluate(() => /** @type {any} */ (window).cds.player.position().at)
    await page.click(`#menu .case-block [data-key=${skin}]`)
    await page.waitForFunction((wanted, previous) => {
      const w = /** @type {any} */ (window)
      const cds = w.cds
      return cds.skin.get() === wanted && cds.state.chosen === w.beforeVideo.chosen && cds.state.chosen?.finer && Boolean(cds.state.chosen.finer.front) === (wanted === 'classic') && Boolean(cds.placed()[0]?.skin.front) === (wanted === 'classic') && cds.now.playing && (cds.player.position()?.at ?? 0) > previous
    }, { timeout: 90000 }, skin, before).catch(async (error) => {
      console.error('skin did not settle', skin, await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        const c = w.cds
        return { skin: c.skin.get(), same: c.state.chosen === w.beforeVideo.chosen, finer: Boolean(c.state.chosen?.finer), front: Boolean(c.state.chosen?.finer?.front), placed: Boolean(c.placed()[0]?.skin.front), playing: c.now.playing, at: c.player.position()?.at, menu: /** @type {HTMLDialogElement} */ (document.getElementById('menu')).open }
      }))
      throw error
    })
    assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
  }
  await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
  await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds.lyrics.now()), { timeout: 30000 })
  await page.evaluate(async () => {
    const cds = /** @type {any} */ (window).cds
    await cds.player.seek(2)
    cds.toggleLyrics()
  })
  await page.waitForFunction(() => document.querySelectorAll('#lyrics.on p.seek-line').length === 3, { timeout: 30000 })
  await page.$eval('#lyrics p.seek-line:nth-child(3)', (e) => /** @type {HTMLElement} */ (e).click())
  await page.waitForFunction(() => (/** @type {any} */ (window).cds.player.position()?.at ?? 0) >= 40, { timeout: 15000 })
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.testButtons = Array.from({ length: 17 }, () => ({ pressed: false }))
    Object.defineProperty(navigator, 'getGamepads', { value: () => [{ id: 'Vendor: 054c', connected: true, buttons: w.testButtons }] })
    const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: navigator.getGamepads()[0] }); window.dispatchEvent(e)
  })
  const press = async (/** @type {number} */ i) => {
    await page.evaluate((n) => { /** @type {any} */ (window).testButtons[n].pressed = true }, i)
    await new Promise((resolve) => setTimeout(resolve, 150))
    await page.evaluate((n) => { /** @type {any} */ (window).testButtons[n].pressed = false }, i)
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  await press(8)
  await press(13)
  await press(12)
  const selectedLine = await page.evaluate(() => [...document.querySelectorAll('#lyrics p')].indexOf(/** @type {HTMLParagraphElement} */ (document.activeElement)))
  assert.ok(selectedLine >= 0)
  await press(0)
  await page.waitForFunction((at) => {
    const time = /** @type {any} */ (window).cds.player.position()?.at ?? -1
    return time >= at && time < at + 5
  }, { timeout: 15000 }, [0, 20, 40][selectedLine])
  console.log('Video choices applied while audio, position, case, view and menu continued')
  console.log('Both skins updated the focused case in both directions while playback continued')
  console.log('Synced lyrics seek by mouse and controller')
} finally {
  await close()
  await rm(dir, { recursive: true, force: true })
}
