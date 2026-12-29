// The letters and years stand on their cases: at the case's own slope in every view, with zoom or
// without; never mirrored nor head down on the way between any two views; and a click on one goes to its group.
//
//   node tools/guides.mjs [--gpu] [--sharp 0.15]
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, sharp: { type: 'string', default: '0.15' } } })
const collection = pretendCollection(60)
for (const [i, album] of collection.albums.entries()) album.artist = `${String.fromCharCode(65 + Math.floor(i / 3))} ${album.artist}`
const { page, close } = await openPage({ width: 1302, height: 882, gpu: Boolean(values.gpu), query: `sharp=${values.sharp}`, collection })

/** Every letter in sight: its slope and its case's, in degrees, whether it is the right way round, and its middle. */
const look = () => page.evaluate(async () => {
  const { Quaternion, Vector3 } = await import('three')
  const { cds } = /** @type {any} */ (window)
  const [w, h] = [innerWidth, innerHeight]
  const tan = Math.tan((cds.lens() * Math.PI) / 360)
  return [...cds.guides.shown.values()].filter((g) => g.e.classList.contains('on')).map((g) => {
    const pose = cds.placed()[cds.slots().indexOf(g.slot)]
    const seen = (/** @type {number[]} */ p) => {
      const v = new Vector3(...p).applyQuaternion(new Quaternion().copy(pose.quaternion)).add(pose.position)
      return [(v.x / -v.z / tan) * (h / 2), (-v.y / -v.z / tan) * (h / 2)]
    }
    const slope = (/** @type {number[]} */ a, /** @type {number[]} */ b) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI
    const spine = cds.state.view === 'shelf'
    const edge = spine ? slope(seen([-7.1, 6.25, -0.6]), seen([-7.1, 6.25, 0.6])) : slope(seen([-7, 6.25, 0.63]), seen([7, 6.25, 0.63]))
    const m = new DOMMatrix(getComputedStyle(g.e).transform)
    const at = (/** @type {number} */ x, /** @type {number} */ y) => {
      const p = m.transformPoint({ x: x * g.e.offsetWidth, y: y * g.e.offsetHeight })
      return [p.x / p.w, p.y / p.w]
    }
    const [a, b, c, middle] = [at(0, 0.75), at(1, 0.75), at(0, 0), at(0.5, 0.5)]
    const [right, up] = [[b[0] - a[0], b[1] - a[1]], [c[0] - a[0], c[1] - a[1]]]
    const inside = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)].every(([x, y]) => x >= 0 && y >= 0 && x <= w && y <= h)
    return { says: g.e.textContent, slot: g.slot, slope: slope(a, b), edge, reads: right[0] > 0 && up[1] < 0 && right[0] * up[1] - right[1] * up[0] < 0, inside, middle }
  })
})
const still = (/** @type {object} */ change) => page.evaluate((change) => /** @type {any} */ (window).cds.still(change), change)
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)

try {
  await page.evaluate(() => (/** @type {any} */ (window).cds.guides.on = true))
  await still({ view: 'shelf', since: 99, scroll: 30, goal: 30 })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.ready(), { timeout: 60000 })
  const views = await page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))
  for (const view of views) {
    let [count, clicks] = [0, 0]
    for (const [scroll, z] of [[30, 1], [31.4, 1], [33, 1], [30, 1.5]]) {
      await still({ view, since: 99, scroll, goal: scroll })
      // Zoom neither turns nor bends anything: the slope is the same.
      await page.evaluate((z) => (Object.assign(/** @type {any} */ (window).cds.zoom, { z, toZ: z }), /** @type {any} */ (window).cds.still({})), z)
      const all = await look()
      count += all.length
      for (const g of all) {
        assert.ok(g.reads && g.inside, `${view}: ${JSON.stringify(g)}`)
        // In Wave the last ones hang from the side, which is the edge in sight; and the ones flipped past in Crate stand by theirs.
        if (view !== 'wave') assert.ok(Math.abs(g.slope - g.edge) < 6, `${view}: ${JSON.stringify(g)}`)
      }
      for (const g of all.slice(0, 2)) {
        await page.mouse.click(g.middle[0], g.middle[1])
        const goal = await page.evaluate(() => /** @type {any} */ (window).cds.state.goal)
        assert.equal(goal, g.slot, `${view}: a click on ${g.says}`)
        clicks++
        await still({ scroll, goal: scroll })
      }
    }
    assert.ok(count > 1 && clicks > 1, `${view}: ${count} letters`)
    step(`${view}: ${count} letters as their cases, and ${clicks} clicks`)
  }

  // A letter asks at many points what is there, in each picture: with every case asking the page for its size again, that was
  // half of all the page did on a telephone.
  const { asked, cases } = await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const canvas = cds.stage.renderer.domElement
    const wide = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth'))
    let asked = 0
    Object.defineProperty(canvas, 'clientWidth', { configurable: true, get() { asked++; return wide.get?.call(canvas) } })
    cds.stage.pick(cds.placed(), innerWidth / 2, innerHeight / 2)
    delete canvas.clientWidth
    return { asked, cases: cds.placed().length }
  })
  assert.ok(cases > 3, `${cases} cases`)
  assert.equal(asked, 1, `what is at one point, among ${cases} cases, asks the page for its size ${asked} times`)
  step(`what is at a point asks the page for its size once, with ${cases} cases`)

  let met = 0
  for (const from of views) {
    for (const to of views) {
      if (from === to) continue
      await still({ view: from, since: 99, scroll: 31, goal: 31 })
      await page.evaluate((to) => /** @type {HTMLElement} */ (document.querySelector(`[data-view=${to}]`)).click(), to)
      for (let n = 0; n < 8; n++) {
        await page.evaluate(() => /** @type {any} */ (window).cds.advance(0.05))
        for (const g of await look()) {
          met++
          assert.ok(g.reads && g.inside, `${from} to ${to}, ${n}: ${JSON.stringify(g)}`)
        }
      }
    }
  }
  assert.ok(met > 100, `${met} letters on the way`)
  step(`between every two views: ${met} letters on the way, none mirrored nor head down`)
} finally {
  await close()
}
process.exit()
