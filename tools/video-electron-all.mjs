// Exercise every Video setting through Electron's actual menu, with an isolated library.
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
  const app = await openProgram({ program: program || resolve('node_modules/electron/dist/electron.exe'), flags, env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') } })
  try {
    const { page } = app
    await page.setViewport({ width: 800, height: 450, deviceScaleFactor: 1 })
    await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
    await page.waitForFunction(() => !document.querySelector('#signature'), { timeout: 60000 })
    await page.evaluate(async () => {
      const c = /** @type {any} */ (window).cds, album = c.albums[0]
      const tracks = await (await fetch(`/api/tracks/${album.id}`)).json()
      await c.player.play(album.id, tracks[0].id)
      c.freeze(true); c.still({ view: 'shelf', since: 99, scroll: 0, goal: 0 })
    })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing && (/** @type {any} */ (window).cds.player.position()?.at ?? 0) > 0.1, { timeout: 30000 })
    await page.$eval('#more', (e) => /** @type {HTMLElement} */ (e).click())
    await page.$$eval('#menu .section-tab', (tabs) => /** @type {HTMLElement} */ (tabs[2]).click())
    const initial = await page.evaluate(() => ({ at: /** @type {any} */ (window).cds.player.position().at, href: location.href }))
    /** @type {any[]} */
    const results = []
    const sample = async (/** @type {string} */ group, /** @type {string} */ value) => {
      const before = await page.evaluate(() => { const c = /** @type {any} */ (window).cds; return { values: { ...c.video }, size: [c.stage.size.x, c.stage.size.y], level: c.quality.level() } })
      await page.$eval(`#menu [data-setting="${group}"] [data-key="${value}"]`, (e) => /** @type {HTMLElement} */ (e).click())
      const after = await page.evaluate(() => {
        const c = /** @type {any} */ (window).cds, gl = c.stage.renderer.getContext()
        c.render(); gl.finish()
        return { values: { ...c.video }, stored: JSON.parse(localStorage.getItem('video') ?? '{}'), size: [c.stage.size.x, c.stage.size.y], level: c.quality.level(), effective: c.levels()[c.quality.level()], stage: c.stage.videoState(), gap: c.videoGap, clear: c.glass.isClear(), card: c.stage.card, playing: c.now.playing, at: c.player.position()?.at ?? -1, href: location.href, glError: gl.getError() }
      })
      assert.equal(after.href, initial.href); assert.equal(after.playing, true); assert.equal(after.glError, 0)
      assert.equal(after.clear, after.values.glass === 'simple')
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
        for (const key of KEYS) if (key !== group) assert.equal(after.values[key], before.values[key], `${group} should preserve ${key}`)
      }
      results.push({ group, value, before, after })
    }
    for (const preset of ['auto', 'low', 'medium', 'high', 'ultra', 'auto']) { await sample('preset', preset); await page.screenshot({ path: `${out}/preset-${preset}.png` }) }
    for (const key of KEYS) {
      const choices = CHOICES[key].map(String)
      for (const value of [...choices, choices[0]]) await sample(key, value)
      await page.screenshot({ path: `${out}/${key}-last.png` })
    }
    const last = results.at(-1).after
    assert.ok(last.at > initial.at, 'playback advances while settings change')
    await writeFile(`${out}/results.json`, JSON.stringify({ profile: software ? 'software' : 'gpu', initial, results }, null, 2))
    await page.reload()
    await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
    const restored = await page.evaluate(() => ({ stored: JSON.parse(localStorage.getItem('video') ?? '{}'), values: { .../** @type {any} */ (window).cds.video } }))
    assert.deepEqual(restored.stored, last.stored); assert.deepEqual(restored.values, last.values)
    console.log(`${software ? 'software' : 'gpu'}: ${results.length} menu actions, playback, no reload during changes, and persistence passed on ${last.card}`)
  } finally { await app.close() }
} finally { await rm(dir, { recursive: true, force: true }) }
