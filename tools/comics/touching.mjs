// node tools/comics/touching.mjs [pc|phone] [along|out]: on the Shelf nothing goes into anything else, whatever it is and however thin: standing
// still, going along, going down a row, and while one is taken out and put back; with one, two and three rows, all kinds together and
// each by itself. The clock of the page is moved by hand and nothing is drawn, so it is as quick on a slow machine. One hidden
// Chrome at a time, without the graphics card.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import sharp from 'sharp'
import { makeShelves } from '../made-shelves.mjs'
import { zipOf } from '../reader/zip.mjs'
import { openApp, settled } from './app.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-touching-'))
/** Deeper than this is one thing inside another, in centimetres. */
const LEAST = 0.03
/** Volumes of as many pages as there are kinds of spine: a few sheets with staples, thin with a back, and thick. */
const PAGES = { Comics: [4, 16, 20, 24, 32, 36, 48, 56, 64, 90, 140, 320], Manga: [8, 40, 60, 70, 110, 190, 200, 240] }
const W = 300
const sheet = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#f6f2e8' } }).jpeg().toBuffer()
for (const [kind, counts] of Object.entries(PAGES)) for (const [s, series] of ['Tin Harbour', 'Night Rounds'].entries()) for (const [n, pages] of counts.entries()) {
  const cover = await sharp({ create: { width: W, height: Math.round(W * (1.4 + 0.06 * (n % 4))), channels: 3, background: `hsl(${(n * 47 + s * 90) % 360}, 45%, 40%)` } }).jpeg().toBuffer()
  const info = `<?xml version="1.0"?><ComicInfo><Series>${kind} ${series}</Series><Number>${n + 1}</Number><Manga>${kind === 'Manga' ? 'YesAndRightToLeft' : 'No'}</Manga></ComicInfo>`
  await mkdir(join(root, kind, series), { recursive: true })
  await writeFile(join(root, kind, series, `${kind} ${series} ${n + 1}.cbz`), zipOf([...Array.from({ length: pages }, (_, i) => /** @type {[string, Buffer]} */ ([`${String(i).padStart(4, '0')}.jpg`, i ? sheet : cover])), ['ComicInfo.xml', Buffer.from(info)]]))
}
const folders = [root, join(await makeShelves(), 'Books')]
const COUNT = 2 * (PAGES.Comics.length + PAGES.Manga.length) + 8

/** In the page: what looks for one thing inside another. */
function look() {
  const { cds } = /** @type {any} */ (window)
  const [DISC, DISCS] = [[7.1, 6.2, 0.625], [7.1, 6.2, 1.08]]
  /** What is shut, as a box: its middle, its three ways and half of what it takes along each. */
  const boxes = () => cds.placed().flatMap((/** @type {any} */ p, /** @type {number} */ i) => {
    const { x, y, z, w } = p.quaternion
    const ways = [
      [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)]
    ]
    const k = p.scale ? [p.scale.x, p.scale.y, p.scale.z] : [1, 1, 1]
    if (p.open > 0.001 || (p.book?.out && cds.comics.state().out?.cover > 0.001)) return []
    const half = p.book ? [p.book.box.max.x, p.book.box.max.y, p.book.box.max.z] : p.double ? DISCS : DISC
    const at = ['x', 'y', 'z'].map((axis, n) => p.position[axis] + ways[0][n] * (p.pivot ?? 0))
    const out = p.book?.out ? cds.comics.state().out : null
    if (out?.id === p.album && Math.abs(out.bend) > 0.01) {
      // It bends as it is taken, and its box is of all that it could reach: here it is in slices, each where it is. The rise is that of soft.js.
      const [wide, side, thick] = [2 * half[0] * k[0], out.side, cds.comics.bound(p.album)?.thickness * k[2]]
      const rise = (/** @type {number} */ s) => out.bend * wide * s * s * (1.5 - s + 0.25 * s * s)
      return Array.from({ length: 6 }, (_, i) => {
        const [near, far] = [rise(i / 6), rise((i + 1) / 6)]
        const [x, z] = [side * wide * (0.5 - (i + 0.5) / 6), (near + far) / 2]
        return { at: at.map((v, n) => v + ways[0][n] * x + ways[2][n] * z), ways, half: [wide / 12, half[1] * k[1], thick / 2 + Math.abs(far - near) / 2], who: `${p.album} (${cds.slots()[i]})`, same: p.album, thick, out: true }
      })
    }
    return [{ at, ways, same: p.album, half: half.map((/** @type {number} */ h, /** @type {number} */ n) => h * k[n]), who: `${p.album} (${cds.slots()[i]})`, thick: (p.book ? (cds.comics.bound(p.album)?.thickness ?? NaN) : 2 * half[2]) * k[2], out: Boolean(p.book?.out || p.out !== undefined) }]
  })
  const dot = (/** @type {number[]} */ a, /** @type {number[]} */ b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const cross = (/** @type {number[]} */ a, /** @type {number[]} */ b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  /** How deep one is in the other, or 0. @param {any} a @param {any} b */
  function depth(a, b) {
    const apart = a.at.map((/** @type {number} */ v, /** @type {number} */ n) => b.at[n] - v)
    let least = Infinity
    for (const axis of [...a.ways, ...b.ways, ...a.ways.flatMap((/** @type {number[]} */ u) => b.ways.map((/** @type {number[]} */ v) => cross(u, v)))]) {
      const long = Math.hypot(...axis)
      if (long < 1e-3) continue
      const reach = (/** @type {any} */ o) => o.ways.reduce((/** @type {number} */ sum, /** @type {number[]} */ way, /** @type {number} */ n) => sum + Math.abs(dot(way, axis)) * o.half[n], 0)
      const into = (reach(a) + reach(b) - Math.abs(dot(apart, axis))) / long
      if (into <= 0) return 0
      least = Math.min(least, into)
    }
    return least
  }
  const worst = { into: 0, who: '', when: '', pictures: 0 }
  /** @param {string} when */
  function see(when) {
    cds.arrange()
    // Once all is dark behind the one that is out, the others are not drawn (src/stage.js): nothing is seen to go into them.
    const all = boxes().filter((/** @type {any} */ b) => b.out || !(cds.comics?.away() > 0.996))
    worst.pictures++
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]]
      if (a.same === b.same || Math.abs(a.at[0] - b.at[0]) > 40 || Math.abs(a.at[1] - b.at[1]) > 40) continue
      const into = depth(a, b)
      if (into > worst.into) Object.assign(worst, { into, who: `${a.who} and ${b.who}`, when })
    }
    return all
  }
  const step = () => cds.step(1 / 60)
  /** Goes to a place and looks at each picture of the way. @param {number} slot @param {string} when */
  function goes(slot, when) {
    cds.state.goal = slot
    for (let i = 0; i < 400 && (Math.abs(cds.state.scroll - slot) > 1e-4 || i < 2); i++) {
      step()
      if (i % 3 === 0) see(when)
    }
    see(`${when}, still`)
  }
  Object.assign(window, { touching: { worst, see, step, goes } })
}

let bad = 0
/** @param {string} what @param {{ into: number, who: string, when: string, pictures: number }} worst */
function said(what, { into, who, when, pictures }) {
  if (into > LEAST) bad++
  console.log(into > LEAST ? `  BAD ${what}: ${into.toFixed(2)} cm of one inside another, ${when}: ${who}` : `  ok  ${what} (${pictures} pictures, ${into.toFixed(3)} cm)`)
}
const asked = process.argv.slice(2)
const [places, parts] = [['pc', 'phone'], ['along', 'out']].map((all) => { const some = all.filter((one) => asked.includes(one)); return some.length ? some : all })
for (const place of places) {
  const app = await openApp({ discs: 60, folders, ...(place === 'phone' ? { mobile: true, width: 393, height: 851 } : { width: 1366, height: 768 }) })
  const { page } = app
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then nothing goes by the others: it is there at once
  try {
    await page.waitForFunction((n) => { const { cds } = /** @type {any} */ (window); return cds?.begun && cds.comics?.items.length >= n }, { timeout: 60000 }, COUNT)
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.tutorial.dismiss?.(); cds.show('shelf') })
    await page.evaluate(look)
    for (const kind of parts.includes('along') ? ['all', 'music', 'comics', 'books'] : []) {
      await page.evaluate((kind) => { const { cds } = /** @type {any} */ (window); cds.freeze(false); if (cds.collection !== kind) cds.showCollection(kind) }, kind)
      await page.waitForFunction((kind) => { const { cds } = /** @type {any} */ (window); return cds.collection === kind && !cds.state.then && cds.state.since > 1.5 }, { timeout: 20000 }, kind)
      await settled(app)
      for (const rows of [1, 2, 3]) {
        const worst = await page.evaluate((rows) => {
          const { cds, touching } = /** @type {any} */ (window)
          cds.freeze(true)
          Object.assign(touching.worst, { into: 0, who: '', when: '', pictures: 0 })
          cds.askShelfRows(rows)
          const n = cds.rows.row().length
          for (const slot of [0, 1, 4, Math.round(n * 0.4), Math.round(n * 0.7), n]) touching.goes(slot, `on the way to ${slot}`)
          touching.goes(cds.shelfRows.down(cds.state.goal, 1), 'a row down')
          touching.goes(cds.shelfRows.down(cds.state.goal, -1), 'a row up')
          return touching.worst
        }, rows)
        said(`${place}: ${kind}, ${rows} rows, going along and still`, worst)
      }
    }
    // One of each is taken out, with its neighbours at its sides, and put back.
    await page.evaluate(() => { const { cds } = /** @type {any} */ (window); cds.freeze(false); cds.showCollection('all') })
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.collection === 'all' && !cds.state.then && cds.state.since > 1.5 }, { timeout: 20000 })
    await settled(app)
    for (const rows of parts.includes('out') ? [1, 2, 3] : []) {
      const slots = await page.evaluate((rows) => {
        const { cds, touching } = /** @type {any} */ (window)
        cds.freeze(true)
        cds.askShelfRows(rows)
        /** @type {Record<string, number>} */
        const of = {}
        const all = cds.rows.row()
        for (let i = 2; i < all.length; i++) {
          const { volume: v } = all[i]
          of[!v ? 'disc' : v.mode === 'text' ? 'book' : v.pages < 60 ? 'thin comic' : v.pages < 100 ? 'comic' : 'thick comic'] ??= i
        }
        touching.step()
        return of
      }, rows)
      for (const [what, slot] of Object.entries(slots)) {
        const took = await page.evaluate(async (slot) => {
          const { cds, touching } = /** @type {any} */ (window)
          const { state, comics } = cds
          Object.assign(touching.worst, { into: 0, who: '', when: '', pictures: 0 })
          state.scroll = state.goal = slot
          touching.see('before')
          const volume = cds.rows.row()[slot].volume
          const wait = () => new Promise((then) => setTimeout(then, 4))
          if (volume) comics.take(comics.items.find((/** @type {any} */ i) => i.id === cds.rows.row()[slot].id) ?? cds.rows.row()[slot], slot)
          else cds.choose(slot)
          let [out, thick, jump] = [0, 0, 0]
          const going = (/** @type {string} */ when) => {
            touching.step()
            const it = touching.see(when).find((/** @type {any} */ b) => b.out)
            // How thick it is goes to what it really is little by little, and not at once.
            if (it) { if (out && it.thick && thick) jump = Math.max(jump, Math.abs(it.thick - thick)); [out, thick] = [out + 1, it.thick] }
          }
          for (let i = 0; i < 260 && !(volume ? comics.state().out?.phase === 'held' : state.near >= 1); i++) { going('coming out'); if (i % 4 === 0) await wait() }
          const held = volume ? comics.state().out?.phase === 'held' : state.near >= 1
          if (volume) comics.back()
          else cds.putBack?.() ?? cds.stepBack()
          for (let i = 0; i < 400 && (volume ? comics.state().out || comics.state().going : state.chosen || state.back.length); i++) { going('going back'); if (i % 4 === 0) await wait() }
          return { ...touching.worst, held, out, jump }
        }, slot)
        said(`${place}: ${rows} rows, a ${what} is taken out and put back`, took)
        if (!took.held || took.out < 20) { bad++; console.log(`  BAD ${place}: ${rows} rows, the ${what} did not come to the hand: ${JSON.stringify(took)}`) }
        if (took.jump > 0.12) { bad++; console.log(`  BAD ${place}: ${rows} rows, the ${what} is ${took.jump.toFixed(2)} cm thicker or thinner from one picture to the next`) }
      }
    }
    const wrong = app.wrong.filter((said) => !said.startsWith('Failed to load resource')) // the books have no cover
    if (wrong.length) { bad++; console.log(`  BAD ${place}: ${wrong.join('; ')}`) }
  } finally {
    await app.close()
  }
}
await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
console.log(bad ? `${bad} bad` : 'all well')
process.exit(bad ? 1 : 0)
