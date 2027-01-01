// A case of two: its first tray turns like a page when the other CD begins to sound (it does not pop), and when a hand touches it, with
// the music as it was; each CD has its own list; the corners of the case close it, whichever is in view. And the paper of its spine is as wide
// as the spine.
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
  // GitHub's machines ask for less motion: then the tray is there at once, as the lid is, and no case is on its way.
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.freeze(false); c.skin.set('classic'); return c.choose(2) })
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 60000 })
  await page.evaluate(async () => { const c = /** @type {any} */ (window).cds; const t = c.state.chosen.list.tracks; await c.player.play(c.state.chosen.album.id, t[0].id) })
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => /** @type {any} */ (window).cds.placed()[0]?.leaf === 0.21, { timeout: 15000 }) // at rest, 38 degrees
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.leafSeen = []
    const tick = () => { w.leafSeen.push(w.cds.placed()[0]?.leaf ?? -1); w.leafTimer = requestAnimationFrame(tick) }
    tick()
  })
  // The first track of the second CD begins to sound.
  await page.evaluate(async () => { const c = /** @type {any} */ (window).cds; const t = c.state.chosen.list.tracks; await c.player.play(c.state.chosen.album.id, t[10].id) })
  // The song has to begin before the tray turns, and on a slow machine that takes as long as it takes: the end of the way is waited for.
  await page.waitForFunction(() => /** @type {any} */ (window).leafSeen.at(-1) === 1, { timeout: 15000 }).catch(() => {}) // the assert says where it stayed
  const seen = await page.evaluate(() => { cancelAnimationFrame(/** @type {any} */ (window).leafTimer); return /** @type {number[]} */ (/** @type {any} */ (window).leafSeen) })
  const steps = seen.slice(1).map((v, i) => Math.abs(v - seen[i]))
  assert.equal(seen.at(-1), 1, 'it ends on the lid, where the second CD shows')
  // The way is 0.79 now, and was 0.17: it is measured against the whole of it, as before.
  assert.ok(Math.max(...steps) < 0.79 * 0.7, `no pop (the whole way is 0.79): the biggest step between pictures is ${Math.max(...steps).toFixed(3)}`)
  assert.ok(seen.some((v) => v > 0.35 && v < 0.85), 'and it passes through the places between')

  // --- By hand -------------------------------------------------------------------------------------
  const cds = (/** @type {(a?: any) => any} */ act, /** @type {any} */ a = undefined) => page.evaluate(act, a)
  const now = () => cds(() => { const { cds: c } = /** @type {any} */ (window); const { tray, open, list } = c.state.chosen; return { cd: tray.cd, at: tray.at, open, page: list.page, song: list.tracks.findIndex((/** @type {any} */ s) => s.id === c.now.trackId), says: document.querySelector('#bar-name')?.textContent } })
  const rests = (/** @type {number} */ cd, /** @type {string} */ why) => page.waitForFunction((n) => { const c = /** @type {any} */ (window).cds.state.chosen; return c.open === 1 && c.tray.cd === n && c.tray.at === [0.21, 1][n] }, { timeout: 15000 }, cd).catch(async () => assert.fail(`${why}: ${JSON.stringify(await now())}`))
  /** A point of the page that is a part of the case: its corners, the tray at the spine, or the first song in view. @param {string} what */
  const point = (what) => cds((what) => {
    const { cds: c } = /** @type {any} */ (window), p = c.placed()[0], list = c.state.chosen.list
    const every = (/** @type {(x: number, y: number) => boolean} */ is) => {
      const found = []
      for (let y = 4; y < innerHeight; y += 6) for (let x = 4; x < innerWidth; x += 6) if (is(x, y)) found.push({ x, y })
      return found
    }
    const byX = (/** @type {{ x: number, y: number }[]} */ all) => all.sort((a, b) => a.x - b.x)
    const plastic = (/** @type {number} */ x, /** @type {number} */ y) => c.stage.plasticUnder(p, x, y, 8)
    if (what === 'corners') { const all = byX(every((x, y) => plastic(x, y) === 'corner')); return [all[0], all.at(-1)] }
    const listed = every((x, y) => c.stage.onList(p, x, y) !== null)
    if (what === 'spine') { return { x: (byX(listed).at(-1)?.x ?? 0) + 18, y: innerHeight * 0.42 } }
    return listed.find(({ x, y }) => {
      const at = c.stage.onList(p, x, y), down = at.y + list.slide.at
      if (list.page === 1 && at.y < 0.6) return false // over the name of the CD there is nothing to be seen
      return list.layout.rows.some((/** @type {any} */ r) => down > r.y + 0.1 && down < r.y + r.height - 0.1 && at.x > r.x + 1 && at.x < r.x + 2)
    })
  }, what)
  const click = (/** @type {{ x: number, y: number }} */ { x, y }) => page.mouse.click(x, y)
  await cds(async () => { const c = /** @type {any} */ (window).cds; const t = c.state.chosen.list.tracks; await c.player.play(c.state.chosen.album.id, t[3].id) })
  await rests(0, 'a song of the first CD brings it back')

  // There and back, and the song goes on.
  const spine = await point('spine')
  await page.mouse.move(spine.x, spine.y)
  assert.ok(await cds(() => document.querySelector('#stage')?.classList.contains('turns')), 'the mouse says that the tray turns')
  await page.waitForFunction(() => { const { at } = /** @type {any} */ (window).cds.state.chosen.tray; return at > 0.215 && at < 0.24 }, { timeout: 5000 })
  await click(spine)
  await rests(1, 'the edge in the middle turns it to the second CD')
  let is = await now()
  assert.deepEqual([is.song, is.page], [3, 1], 'the song goes on, and the list is that of the second CD')
  assert.match(is.says, /CD 1/, 'and the bar says which of the two sounds')
  await cds(async () => { const c = /** @type {any} */ (window).cds; await c.player.skip(1) })
  await page.waitForFunction(() => { const { cds: c } = /** @type {any} */ (window); return c.now.trackId === c.state.chosen.list.tracks[4].id }, { timeout: 8000 })
  await wait(400)
  assert.equal((await now()).cd, 1, 'the next song of the first CD does not take the second from who looks at it')
  await click(await point('spine'))
  await rests(0, 'and it turns it back')
  assert.doesNotMatch((await now()).says, /CD 1/)

  // Each CD has its own list.
  await click(await point('song'))
  await page.waitForFunction(() => { const { cds: c } = /** @type {any} */ (window); return c.now.trackId === c.state.chosen.list.tracks[0].id }, { timeout: 8000 }).catch(async () => assert.fail(`the first song on the lid is that of the first CD: ${JSON.stringify(await now())}`))
  await page.keyboard.press('2')
  await rests(1, 'the key of the second CD turns it')
  await click(await point('song'))
  await page.waitForFunction(() => { const { cds: c } = /** @type {any} */ (window); return c.now.trackId === c.state.chosen.list.tracks[10].id }, { timeout: 8000 }).catch(async () => assert.fail(`the first song on the tray is that of the second CD: ${JSON.stringify(await now())}`))
  assert.equal((await now()).cd, 1)
  await page.keyboard.press('1')
  await rests(0, 'and the key of the first brings it back, with the second sounding')
  await page.keyboard.press('3')
  assert.equal((await now()).cd, 0, 'the keys of the other views do nothing here')

  // Twice and three times as fast as can be: it is never left half way.
  for (const [times, cd] of [[2, 0], [3, 1], [3, 0]]) {
    const at = await point('spine')
    for (let n = 0; n < times; n++) await click(at)
    await rests(cd, `touched ${times} times it comes to its place`)
  }

  // The corners of the case close it, whichever CD is in view; with the second, the tray comes back before the lid comes down.
  for (const [cd, side] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
    await page.keyboard.press(cd ? '2' : '1')
    await rests(cd, 'by its key')
    const corner = (await point('corners'))[side]
    await cds(() => { const w = /** @type {any} */ (window); w.shuts = []; const tick = () => { const { open, tray } = w.cds.state.chosen; w.shuts.push([open, tray.at]); w.shutTimer = requestAnimationFrame(tick) }; tick() })
    await click(corner)
    await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen.open === 0, { timeout: 15000 }).catch(async () => assert.fail(`the corner ${side} closes it with CD ${cd + 1} in view: ${JSON.stringify(await now())}`))
    const shuts = /** @type {[number, number][]} */ (await cds(() => { cancelAnimationFrame(/** @type {any} */ (window).shutTimer); return /** @type {any} */ (window).shuts }))
    assert.ok(shuts.every(([open, at]) => open === 1 || at < 0.9), 'the lid does not come down with the tray on it')
    await page.mouse.click(683, 330)
    await rests(1, 'a click opens it, at the CD that sounds')
  }

  // The first CD ends by itself, and the second follows.
  await cds(async () => { const c = /** @type {any} */ (window).cds; const t = c.state.chosen.list.tracks; await c.player.play(c.state.chosen.album.id, t[9].id); await c.player.seek(298.5) })
  await rests(0, 'its last song')
  await page.waitForFunction(() => { const { cds: c } = /** @type {any} */ (window); return c.now.playing && c.now.trackId === c.state.chosen.list.tracks[10].id }, { timeout: 15000 })
  await rests(1, 'the first CD ended, and the tray turned to the second')
  assert.equal((await now()).page, 1)
  console.log('by hand: there and back, twice at once, the corners, and the end of the first CD')

  // Two cases that pass one another: the one that goes back is not seen by then, or it would cut the one in front.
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
