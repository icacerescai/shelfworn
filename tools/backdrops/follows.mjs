// node tools/backdrops/follows.mjs [--with room] [--card fast|integrated]: whether the light of the room follows discs, comics and books alike. The app goes by its own
// clock, and at each of its pictures the light is written down: when it sets out, when it is there, and whether it ever jumps; along the shelf, with
// one taken out and put back, and from one kind to another. It fails if one of them is left without its light, is late beside the discs, or jumps.
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { goTo, openBoth, wait } from './app.mjs'

const { values } = parseArgs({ options: { with: { type: 'string', default: 'room' }, card: { type: 'string', default: 'fast' } } })
const { page, close, wrong } = await openBoth({ gpu: values.card === 'integrated' ? 'integrated' : true, query: 'sharp=1', width: 1280, height: 720 })
/** @typedef {{ t: number, light: number[], much: number, front: string }} Seen */
/** @typedef {{ t: number, seen: number }} Drawn how light the screen is, from three lines across it */
const KINDS = /** @type {const} */ (['music', 'comics', 'books'])
const far = (/** @type {number[]} */ a, /** @type {number[]} */ b) => Math.hypot(...a.map((v, i) => v - b[i]))
/** @type {string[]} */
const bad = []
try {
  for (const medium of KINDS) await goTo(page, { medium, view: 'crate', at: 0, backdrop: values.with })
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    /** @type {any[]} */
    const seen = []
    /** @type {any[]} */
    const drawn = []
    const look = () => {
      const u = cds.backdrop.scene().children[0].material.uniforms
      seen.push({ t: performance.now(), light: cds.backdrop.lamps().find((/** @type {any} */ l) => l.light.name === 'cover').now.toArray(), much: u.uMuch.value, front: (cds.state.chosen?.album ?? cds.rows.album(Math.round(cds.state.goal)))?.title })
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
    // And what the screen shows, right after each picture: the light can be right and the room be gone.
    const gl = cds.stage.renderer.getContext()
    const { draw } = cds.stage
    const line = new Uint8Array(gl.drawingBufferWidth * 4)
    cds.stage.draw = (/** @type {any[]} */ ...what) => {
      draw(...what)
      let sum = 0
      for (const y of [0.35, 0.6, 0.8]) {
        gl.readPixels(0, Math.round(gl.drawingBufferHeight * y), gl.drawingBufferWidth, 1, gl.RGBA, gl.UNSIGNED_BYTE, line)
        for (let i = 0; i < line.length; i++) if (i % 4 < 3) sum += line[i]
      }
      drawn.push({ t: performance.now(), seen: sum / (line.length * 2.25) })
    }
    Object.assign(window, { since: () => ({ seen: seen.splice(0), drawn: drawn.splice(0) }) })
  })
  const since = () => /** @type {Promise<{ seen: Seen[], drawn: Drawn[] }>} */ (page.evaluate(() => /** @type {any} */ (window).since()))
  const settled = () => page.waitForFunction(() => /** @type {any} */ (window).cds.backdrop.settled(), { timeout: 9000 }).then(() => true, () => false)
  /** What the light did since it was last asked. @param {string} what @param {boolean} there */
  const told = async (what, there) => {
    const { seen, drawn } = await since()
    // Of the darkest picture, beside the darker of the first and the last.
    const least = drawn.length ? Math.round(100 * Math.min(...drawn.map((d) => d.seen)) / Math.min(drawn[0].seen, /** @type {Drawn} */ (drawn.at(-1)).seen)) : 100
    const [first, last] = [seen[0], /** @type {Seen} */ (seen.at(-1))]
    const way = far(first.light, last.light)
    // What it moves in a thirtieth of a second, of all it has to: a spring as soft as this one goes 7 % at the most, and a late picture some more.
    let jump = 0
    for (let i = 1; i < seen.length; i++) if (way > 0.05) jump = Math.max(jump, far(seen[i].light, seen[i - 1].light) / way / Math.max(1, (seen[i].t - seen[i - 1].t) / 33))
    const sets = seen.find((s) => far(s.light, first.light) > 0.02 * way)
    const comes = seen.find((s) => far(s.light, last.light) < 0.1 * way)
    const slow = Math.max(...seen.slice(1).map((s, i) => s.t - seen[i].t))
    const it = { what, colour: last.light.map((v) => v.toFixed(2)).join(' '), way, sets: way > 0.05 ? Math.round(/** @type {Seen} */ (sets).t - first.t) : null, comes: way > 0.05 ? Math.round(/** @type {Seen} */ (comes).t - first.t) : null, jump: Math.round(jump * 100), much: [first.much, Math.min(...seen.map((s) => s.much)), last.much].map((v) => v.toFixed(2)).join(' '), slow: Math.round(slow) }
    console.log(`${what.padEnd(34)} light ${it.colour}  sets out ${it.sets ?? '-'} ms, there ${it.comes ?? '-'} ms, most in a picture ${it.jump} %, room ${it.much}, darkest ${least} %, slowest picture ${it.slow} ms${there ? '' : '  NEVER THERE'}`)
    if (!there) bad.push(`${what}: its light never came`)
    if (least < 40) bad.push(`${what}: the room goes out, down to ${least} %`)
    if (it.jump > 14) bad.push(`${what}: jumps ${it.jump} %`)
    return it
  }
  /** @type {Record<string, number[]>} */
  const late = {}
  for (const medium of KINDS) {
    await since()
    await page.evaluate((m) => /** @type {any} */ (window).cds.showCollection(m), medium)
    await page.waitForFunction((m) => /** @type {any} */ (window).cds.collection === m, {}, medium)
    await wait(700)
    await told(`to ${medium}`, await settled())
    const many = await page.evaluate(() => /** @type {any} */ (window).cds.rows.row().length)
    late[medium] = []
    for (let at = 1; at < Math.min(many, 16); at++) {
      await since()
      await page.evaluate((at) => { const { cds } = /** @type {any} */ (window); cds.state.goal = at; cds.wake() }, at)
      await wait(500)
      const there = await settled()
      const it = await told(`${medium} ${at} ${await page.evaluate(() => { const { cds } = /** @type {any} */ (window); return cds.rows.album(cds.state.goal).title })}`, there)
      if (it.sets !== null) late[medium].push(it.sets)
      if (at !== 3) continue
      await since()
      await page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        const slot = cds.state.goal
        cds.choose(slot)
      })
      await wait(1500)
      const out = await told(`${medium}: taken out`, await settled())
      await page.keyboard.press('Escape')
      await wait(1500)
      const back = await told(`${medium}: put back`, await settled())
      for (const s of [out, back]) if (s.way > 0.05) bad.push(`${s.what}: the light changes`)
    }
  }
  const middle = (/** @type {number[]} */ all) => all.sort((a, b) => a - b)[all.length >> 1]
  for (const medium of KINDS) console.log(`${medium}: half of them set out within ${middle(late[medium])} ms, the last ${Math.max(...late[medium])} ms`)
  for (const medium of KINDS) if (middle(late[medium]) > middle(late.music) + 150) bad.push(`${medium} set out late beside the discs`)
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
assert.deepEqual(bad, [])
process.exit()
