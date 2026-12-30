// Which way the disc turns, read from the pictures: to the right seen from its label, as in a
// real player, and so to the left seen from its back. And how it ends: straight, when it is no
// longer the one that plays; where it is, when it is only paused.
//
//   node tools/turn.mjs [--gpu]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' } } })
const { page, close } = await openPage({ width: 900, height: 700, gpu: Boolean(values.gpu), query: 'n=20' })
try {
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
  for (const side of ['label', 'back']) {
    const turned = await page.evaluate(async (side) => {
      const { cds } = /** @type {any} */ (window)
      const album = cds.albums[0]
      await cds.bringClose(album, { yaw: (side === 'back' ? Math.PI : 0) - 0.048, open: 1, opening: true })
      cds.state.since = 99
      Object.assign(cds.now, { playing: true, albumId: album.id })
      cds.render()
      // The disc's middle and size on the page, by touching it all over.
      let [x0, x1, y0, y1] = [Infinity, 0, Infinity, 0]
      const matches = (/** @type {number} */ x, /** @type {number} */ y) => cds.stage.onDisc(cds.placed()[0], x, y)
      for (let y = 0; y < innerHeight; y += 2) for (let x = 0; x < innerWidth; x += 2) if (matches(x, y)) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)]
      const gl = cds.stage.renderer.getContext()
      const r = ((x1 - x0) / 2) * (side === 'back' ? 0.312 : 0.7) // the back only has marks near the middle
      const STEPS = 1440
      const ring = () => {
        cds.render()
        return Array.from({ length: STEPS }, (_, i) => {
          const a = (i / STEPS) * 2 * Math.PI // to the right, from three o'clock
          const px = new Uint8Array(4)
          gl.readPixels(Math.round((x0 + x1) / 2 + r * Math.cos(a)), Math.round(gl.drawingBufferHeight - ((y0 + y1) / 2 + r * Math.sin(a))), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
          return px[0] + px[1] + px[2]
        })
      }
      for (let k = 0; k < 120; k++) cds.turn(0.05)
      const a = ring()
      cds.turn(0.16) // 0.2 of a radian, 11.5 degrees
      const b = ring()
      let best = { off: Infinity, shift: 0 }
      for (let shift = -80; shift <= 80; shift++) {
        const off = a.reduce((sum, v, i) => sum + Math.abs(v - b[(i + shift + STEPS) % STEPS]), 0)
        if (off < best.off) best = { off, shift }
      }
      return (best.shift / STEPS) * 360
    }, side)
    console.log(`${side}: ${Math.abs(turned).toFixed(1)} degrees to the ${turned > 0 ? 'right' : 'left'}`)
    assert.ok(Math.abs(turned - (side === 'back' ? -11.5 : 11.5)) < 1.5, `${side}: turns the wrong way`)
  }

  // Time is moved by hand here, so a minute of turning takes no time.
  /** @param {string} where @param {'end' | 'change' | 'pause'} how @param {number} after seconds it plays first */
  const stop = (where, how, after) => page.evaluate(async (where, how, after) => {
    const { cds } = /** @type {any} */ (window)
    const [album, other] = cds.albums
    cds.still({ view: where === 'open' ? 'crate' : where, since: 99, scroll: 0, goal: 0 })
    if (where === 'open') {
      await cds.bringClose(album, { open: 1, opening: true })
      cds.state.since = 99
    }
    cds.render()
    Object.assign(cds.now, { playing: true, albumId: album.id })
    for (let t = 0; t < after; t += 0.01) cds.turn(0.01)
    /** @type {number[]} */
    const path = []
    let spin = cds.discOf(album.id).spin
    if (how === 'pause') cds.now.playing = false
    else Object.assign(cds.now, how === 'end' ? { playing: false, albumId: null } : { albumId: other.id })
    for (let t = 0; t < 20; t += 0.01) {
      cds.turn(0.01)
      const next = cds.discOf(album.id).spin
      path.push((((next - spin + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - Math.PI)
      spin = next
    }
    const off = Math.abs(((spin + Math.PI) % (2 * Math.PI)) - Math.PI)
    Object.assign(cds.now, { playing: false, albumId: null })
    for (let t = 0; t < 20; t += 0.01) cds.turn(0.01)
    return { off: (off * 180) / Math.PI, back: Math.min(...path) * 100, jolt: Math.max(...path.slice(1).map((v, i) => Math.abs(v - path[i]))) * 100, turned: path.reduce((a, b) => a + b, 0), moves: path.findLastIndex((v) => v !== 0) / 100 }
  }, where, how, after)
  let wrong = 0
  for (const where of ['skewed', 'wave', 'shelf', 'crate', 'open']) {
    await page.evaluate((view) => /** @type {any} */ (window).cds.still({ view, since: 99, scroll: 0, goal: 0 }), where === 'open' ? 'crate' : where)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
    for (const how of /** @type {const} */ (['end', 'change', 'pause'])) {
      const runs = []
      for (const after of [2.3, 5.9, 7.1]) runs.push(await stop(where, how, after))
      const good = runs.every((r) => r.back >= -1e-9 && r.jolt < 0.06 && (how === 'pause' ? r.turned < 1.3 && r.off > 5 : r.off < 0.01))
      if (!good) wrong++
      console.log(`${good ? 'ok ' : 'BAD'} ${where}, ${how}: ${runs.map((r) => `${r.off.toFixed(1)} degrees off after ${r.moves.toFixed(1)} s`).join('; ')}`)
    }
  }
  assert.equal(wrong, 0, 'a disc that stopped playing is not straight')
} finally {
  await close()
}
process.exit()
