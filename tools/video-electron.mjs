// Compare the two presets in the real app, with an isolated collection and a muted test track.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { openProgram } from './app.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-video-electron-'))
try {
  const music = join(dir, 'music'), data = join(dir, 'data')
  await mkdir(music)
  const rate = 8000, samples = rate * 90, wave = Buffer.alloc(44 + samples * 2)
  wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 2, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34)
  wave.write('data', 36); wave.writeUInt32LE(samples * 2, 40)
  for (let i = 0; i < samples; i++) wave.writeInt16LE(Math.round(500 * Math.sin(i * 0.25)), 44 + i * 2)
  await writeFile(join(music, 'song.wav'), wave)
  const library = await openLibrary({ data })
  await library.setOnline(false)
  await library.setFolders([music])
  while (library.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 50))
  const app = await openProgram({ program: resolve('node_modules/electron/dist/electron.exe'), flags: [resolve('.')], env: { SHELFWORN_DATA: data, LOCALAPPDATA: join(dir, 'local') } })
  try {
    const { page } = app
    await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds?.ready()), { timeout: 90000 })
    await page.waitForFunction(() => !document.querySelector('#signature'), { timeout: 60000 })
    await page.evaluate(async () => {
      const cds = /** @type {any} */ (window).cds
      const album = cds.albums[0]
      const tracks = await (await fetch(`/api/tracks/${album.id}`)).json()
      await cds.player.play(album.id, tracks[0].id)
      cds.freeze(true)
      cds.still({ view: 'shelf', since: 99, scroll: 0, goal: 0 })
    })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing && (/** @type {any} */ (window).cds.player.position()?.at ?? 0) > 0.1, { timeout: 30000 })
    await mkdir('shots/menu', { recursive: true })
    const results = []
    for (const preset of ['high', 'ultra']) {
      const before = await page.evaluate(() => /** @type {any} */ (window).cds.player.position().at)
      const actual = await page.evaluate((name) => {
        const cds = /** @type {any} */ (window).cds
        cds.videoPage.choose(name); cds.render()
        const level = cds.quality.level(), gl = cds.stage.renderer.getContext()
        const limit = gl.getInternalformatParameter(gl.RENDERBUFFER, cds.stage.modest ? gl.R11F_G11F_B10F : gl.RGBA16F, gl.SAMPLES)[0]
        return { name, card: cds.stage.card, effective: cds.levels()[level], samples: Math.min(cds.levels()[level].samples, limit), size: { x: cds.stage.size.x, y: cds.stage.size.y } }
      }, preset)
      await page.screenshot({ path: `shots/menu/electron-${preset}.png` })
      await page.waitForFunction((at) => /** @type {any} */ (window).cds.now.playing && (/** @type {any} */ (window).cds.player.position()?.at ?? 0) > at, { timeout: 15000 }, before)
      results.push(actual)
      console.log(JSON.stringify(actual))
    }
    assert.ok(results[1].size.x > results[0].size.x)
  } finally { await app.close() }
} finally { await rm(dir, { recursive: true, force: true }) }
