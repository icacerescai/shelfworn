// Motion of a case of two: the first tray glides when the other CD begins to sound (it does not pop), and the
// ring that tells the place never shows on a closed classic case. And the paper of its spine is as wide as the spine.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-motion-'))
const path = join(dir, 'track.wav')
const rate = 8000, count = rate * 300, wave = Buffer.alloc(44 + count * 2)
wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8)
wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 2, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34)
wave.write('data', 36); wave.writeUInt32LE(count * 2, 40)
await writeFile(path, wave)
const collection = /** @type {any} */ ({ ...pretendCollection(12, { doubleEvery: 4, art: true }), audio: async () => ({ path, size: wave.length, type: 'audio/wav', missing: null }) })
const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection, query: 'auto', open: true })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 90000 })
  // The case of two is deeper, and its paper reaches both sides: drawn, not its last column over and over.
  const [one, two] = await page.evaluate(async () => {
    const { blankCover, spineLabel } = await import(/** @type {string} */ ('/src/art.js'))
    return [1, 2].map((discs) => {
      const album = { id: 'two', artist: 'Somebody', title: 'Record', year: 2026, tracks: 10, discs, hasCover: false }
      const { width, height } = spineLabel(blankCover(album), album)
      return { width, height }
    })
  })
  assert.ok(two.width > one.width * 1.6 && two.height === one.height, `the paper of a case of two is as wide as its spine: ${two.width} against ${one.width}`)
  await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.freeze(false); c.skin.set('classic'); return c.choose(2) })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 60000 })
  // A closed classic case shows no ring.
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.opening), false)
  assert.equal(await page.evaluate(async () => { const m = await import(/** @type {string} */ ('/src/case-display.js')); return m.showDiscGauge(true, /** @type {any} */ (window).cds.state.chosen.open) }), false, 'the ring is hidden while the booklet covers the disc')
  await page.evaluate(async () => { const c = /** @type {any} */ (window).cds; const t = c.state.chosen.list.tracks; await c.player.play(c.state.chosen.album.id, t[0].id) })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /** @type {any} */ (window).cds.placed()[0]?.leaf > 0.3, { timeout: 15000 })
  await wait(800)
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.leafSeen = []
    const tick = () => { w.leafSeen.push(w.cds.placed()[0]?.leaf ?? -1); w.leafTimer = requestAnimationFrame(tick) }
    tick()
  })
  // The first track of the second CD begins to sound.
  await page.evaluate(async () => { const c = /** @type {any} */ (window).cds; const t = c.state.chosen.list.tracks; await c.player.play(c.state.chosen.album.id, t[10].id) })
  await wait(1500)
  const seen = await page.evaluate(() => { cancelAnimationFrame(/** @type {any} */ (window).leafTimer); return /** @type {number[]} */ (/** @type {any} */ (window).leafSeen) })
  const steps = seen.slice(1).map((v, i) => Math.abs(v - seen[i]))
  assert.ok((seen.at(-1) ?? 0) > 0.49, `it ends where the second CD shows: ${seen.at(-1)}`)
  assert.ok(Math.max(...steps) < 0.12, `no pop (the whole way is 0.17): the biggest step between pictures is ${Math.max(...steps).toFixed(3)}`)
  assert.ok(seen.some((v) => v > 0.36 && v < 0.47), 'and it passes through the places between')
  // Two cases that pass one another: the one that goes back is not seen by then, or it would cut the one in front.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then none is on its way
  const passes = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const press = (/** @type {string} */ key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    const go = (/** @type {number} */ n) => { for (let i = 0; i < n; i++) cds.advance(1 / 60) }
    cds.freeze(true)
    go(60)
    const was = cds.state.chosen.album.id
    press('Escape')
    go(4)
    press('ArrowRight')
    go(4)
    press('Enter')
    /** @type {number[]} */
    const seen = []
    for (let i = 0; i < 60; i++) {
      go(1)
      const [front, ...others] = cds.placed()
      const old = others.find((/** @type {any} */ p) => p.album === was && p.out !== undefined)
      if (old && old.out <= front.out) seen.push(old.fade)
    }
    return { other: cds.state.chosen?.album.id !== was, seen }
  })
  assert.ok(passes.other && passes.seen.length > 5, `one case passed the other: ${JSON.stringify(passes)}`)
  assert.ok(Math.max(...passes.seen) < 0.05, `the case that goes back is not seen where the other comes through: ${Math.max(...passes.seen)}`)
  console.log(`two cases pass, and the one that goes is not seen: ${passes.seen.length} pictures`)
  console.log(`tray glides: ${seen.length} pictures, biggest step ${Math.max(...steps).toFixed(3)}`)
} finally { await close(); await rm(dir, { recursive: true, force: true }) }
