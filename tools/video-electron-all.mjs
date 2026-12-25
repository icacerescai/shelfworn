// Exercise every Video setting through Electron's actual menu, with an isolated library: the music goes on, and the menu,
// what the keyboard is on and the open case under it stay. tools/menu-live-video.mjs does a few of them with the page drawing.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { CHOICES, KEYS, PRESETS } from '../src/video.js'
import { openProgram } from './app.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-video-all-'))
const software = process.argv.includes('--software')
const out = `shots/video-electron-${software ? 'software' : 'gpu'}`
try {
  const music = join(dir, 'music'), data = join(dir, 'data')
  await mkdir(music); await mkdir(out, { recursive: true })
  const rate = 8000, samples = rate * 600, wave = Buffer.alloc(44 + samples * 2)
  wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 2, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34)
  wave.write('data', 36); wave.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) wave.writeInt16LE(Math.round(500 * Math.sin(i * 0.25)), 44 + i * 2)
  await writeFile(join(music, 'song.wav'), wave)
  const library = await openLibrary({ data }); await library.setOnline(false); await library.setFolders([music])
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 50))
  const program = process.env.SHELFWORN_TEST_PROGRAM
  const flags = [...(program ? [] : [resolve('.')]), ...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [])]
  const open = () => openProgram({ program: program || resolve('node_modules/electron/dist/electron.exe'), flags, env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') } })
  const app = await open()
  try {
    const { page } = app
    await page.setViewport({ width: 800, height: 450, deviceScaleFactor: 1 })
    await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
    await page.waitForFunction(() => !document.querySelector('#signature'), { timeout: 60000 })
    // The audio's own thread says when it ran dry: that is a cut that is heard.
    await page.evaluate(() => {
      const w = /** @type {any} */ (window), Original = w.AudioWorkletNode
      w.dry = 0; w.heard = 0
      w.AudioWorkletNode = class extends Original {
        constructor(/** @type {any} */ context, /** @type {string} */ name, /** @type {any} */ options) {
          super(context, name, options)
          if (name === 'reel') this.port.addEventListener('message', (/** @type {MessageEvent} */ e) => { if (e.data?.played > 0) w.heard++; if (e.data?.starved && e.data.played > 0) w.dry++ })
        }
      }
    })
    await page.evaluate(async () => {
      const c = /** @type {any} */ (window).cds, album = c.albums[0]
      const tracks = await (await fetch(`/api/tracks/${album.id}`)).json()
      await c.player.play(album.id, tracks[0].id)
      c.freeze(true); c.still({ view: 'shelf', since: 99, scroll: 0, goal: 0 })
      await c.bringClose(album, { open: 1, opening: true })
      Object.assign(window, { chosenBefore: c.state.chosen })
    })
    assert.ok(await page.evaluate(() => /** @type {any} */ (window).chosenBefore?.opening), 'no case is open')
    await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing && (/** @type {any} */ (window).cds.player.position()?.at ?? 0) > 0.1, { timeout: 30000 })
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[1]).click())
    await new Promise((resolve) => setTimeout(resolve, 1500))
    const initial = await page.evaluate(() => ({ at: /** @type {any} */ (window).cds.player.position().at, href: location.href, dry: /** @type {any} */ (window).dry }))
    /** @type {any[]} */
    const results = []
    const sample = async (/** @type {string} */ group, /** @type {string} */ value) => {
      const before = await page.evaluate(() => { const c = /** @type {any} */ (window).cds; return { values: { ...c.video }, size: [c.stage.size.x, c.stage.size.y], level: c.quality.level() } })
      await page.$eval(`#menu [data-setting="${group}"] [data-key="${value}"]`, (e) => { /** @type {HTMLElement} */ (e).focus(); /** @type {HTMLElement} */ (e).click() })
      // Automatic measures this PC for a moment, and then keeps what it chose: the next click comes after that.
      if (group === 'preset' && value === 'auto') await page.waitForFunction(() => Boolean(JSON.parse(localStorage.getItem('video') ?? '{}').picked), { timeout: 60000 })
      const after = await page.evaluate(async () => {
        const c = /** @type {any} */ (window).cds, gl = c.stage.renderer.getContext()
        c.render(); gl.finish()
        // What a report of a fault would say of the drawing.
        const open = window.open
        window.open = () => null
        const address = await c.report().finally(() => { window.open = open })
        const said = /Drawing: (\w+)/.exec(new URL(address).searchParams.get('body') ?? '')?.[1]
        const stays = { menu: document.querySelector('#menu')?.hasAttribute('open'), focus: /** @type {HTMLElement} */ (document.activeElement).dataset.key, chosen: c.state.chosen === /** @type {any} */ (window).chosenBefore, open: c.state.chosen?.opening, view: c.state.view }
        return { said, modest: c.stage.modest, stays, values: { ...c.video }, stored: JSON.parse(localStorage.getItem('video') ?? '{}'), size: [c.stage.size.x, c.stage.size.y], level: c.quality.level(), effective: c.levels()[c.quality.level()], stage: c.stage.videoState(), gap: c.videoGap, clear: c.glass.isClear(), card: c.stage.card, playing: c.now.playing, at: c.player.position()?.at ?? -1, href: location.href, glError: gl.getError() }
      })
      assert.equal(after.href, initial.href); assert.equal(after.playing, true); assert.equal(after.glError, 0)
      const simple = after.values.glass === 'simple'
      assert.deepEqual(after.stays, { menu: true, focus: value, chosen: true, open: true, view: 'shelf' }, `${group} ${value}`)
      assert.deepEqual([after.clear, after.modest, after.stage.light, after.said], [simple, simple, simple, simple ? 'light' : 'full'], `${group} ${value}: drawn and reported as glass ${after.values.glass}`)
      assert.equal(after.stage.haze, after.values.shadows === 'on')
      assert.equal(after.stage.detail, after.values.detail)
      assert.equal(after.stage.shine, { off: 0, soft: 0.5, full: 1 }[/** @type {'off' | 'soft' | 'full'} */ (after.values.shine)])
      assert.equal(after.gap, after.values.cap ? 1000 / after.values.cap : 0)
      if (group === 'preset') {
        assert.equal(after.stored.preset, value)
        if (value !== 'auto') assert.deepEqual(after.values, PRESETS[/** @type {keyof typeof PRESETS} */ (value)])
      } else {
        assert.equal(String(after.values[group]), value, `${group} ${value}`)
        assert.equal(after.stored.preset, 'custom')
        for (const key of KEYS) if (key !== group) assert.equal(after.values[key], before.values[key], `${group} ${value} should preserve ${key}: ${JSON.stringify(before.values)} -> ${JSON.stringify(after.values)}`)
      }
      results.push({ group, value, before, after })
    }
    for (const preset of ['auto', 'low', 'medium', 'high', 'ultra', 'auto']) { await sample('preset', preset); await page.screenshot({ path: `${out}/preset-${preset}.png` }) }
    await page.$eval('#menu [data-sub="video"]', (e) => /** @type {HTMLElement} */ (e).click())
    for (const key of KEYS) {
      const choices = CHOICES[key].map(String)
      for (const value of [...choices, choices[0]]) await sample(key, value)
      await page.screenshot({ path: `${out}/${key}-last.png` })
    }
    const last = results.at(-1).after
    assert.ok(last.at > initial.at, 'playback advances while settings change')
    const dry = await page.evaluate(() => /** @type {any} */ (window).dry)
    assert.ok(await page.evaluate(() => /** @type {any} */ (window).heard) > 20, 'the audio thread was listened to')
    assert.equal(dry, initial.dry, `the audio never ran dry while the settings changed (${dry - initial.dry} times)`)
    await writeFile(`${out}/results.json`, JSON.stringify({ profile: software ? 'software' : 'gpu', initial, results }, null, 2))
    await page.reload()
    await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
    const restored = await page.evaluate(() => ({ stored: JSON.parse(localStorage.getItem('video') ?? '{}'), values: { .../** @type {any} */ (window).cds.video } }))
    assert.deepEqual(restored.stored, last.stored); assert.deepEqual(restored.values, last.values)
    // And the program closed and opened again, as a person does.
    await app.close()
    const again = await open()
    try {
      await again.page.setViewport({ width: 800, height: 450, deviceScaleFactor: 1 })
      await again.page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
      const restarted = await again.page.evaluate(() => ({ stored: JSON.parse(localStorage.getItem('video') ?? '{}'), values: { .../** @type {any} */ (window).cds.video } }))
      assert.deepEqual(restarted.stored, last.stored, 'the choice is kept after a restart'); assert.deepEqual(restarted.values, last.values)
    } finally { await again.close() }
    console.log(`${software ? 'software' : 'gpu'}: ${results.length} menu actions, playback, no reload during changes, and persistence passed on ${last.card}`)
  } finally { await app.close().catch(() => {}) }
} finally { await rm(dir, { recursive: true, force: true }) }
