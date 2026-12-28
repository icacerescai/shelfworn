// What is behind the shelf: black unless it is asked for by its name, and as bright for any cover.
import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { test } from 'node:test'
import { BACKDROPS, backdropFor, coloursOf, createBackdrop, lightOf, SIDE } from '../src/backdrop.js'

const cover = (/** @type {(x: number, y: number) => number[]} */ at) => Uint8ClampedArray.from({ length: SIDE * SIDE * 4 }, (_, i) => [...at((i >> 2) % SIDE, Math.floor((i >> 2) / SIDE)), 255][i % 4])
const bright = (/** @type {ArrayLike<number>} */ c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const mean = (/** @type {Float32Array} */ art) => {
  let sum = 0
  for (let i = 0; i < art.length; i += 3) sum += bright(art.subarray(i))
  return sum / (art.length / 3)
}

test('it is black unless one is asked for by its name', () => {
  for (const said of [null, undefined, '', 'on', 'Night']) assert.equal(backdropFor(said), null)
  for (const how of BACKDROPS) assert.equal(backdropFor(how), how)
})

test('a white cover is no brighter behind the shelf than a dark one', () => {
  const [white, dark] = [coloursOf(cover(() => [255, 255, 255])), coloursOf(cover(() => [90, 60, 70]))]
  assert.ok(Math.abs(mean(white.art) - mean(dark.art)) < 0.03, `${mean(white.art)} and ${mean(dark.art)}`)
  assert.ok(Math.max(...white.art) <= 1)
  const black = coloursOf(cover(() => [0, 0, 0]))
  assert.ok([...black.art, ...black.left, ...black.right].every(Number.isFinite))
})

test('each half of the cover gives its own light, and a grey one a warm light', () => {
  const { left, right } = coloursOf(cover((x) => (x < SIDE / 2 ? [220, 40, 40] : [30, 60, 210])))
  assert.ok(left[0] > left[2] * 3, `red on the left: ${left}`)
  assert.ok(right[2] > right[0] * 3, `blue on the right: ${right}`)
  const grey = coloursOf(cover(() => [128, 128, 128])).left
  assert.ok(grey[0] > grey[1] && grey[1] > grey[2], `${grey}`)
})

test('the pictures of the rooms are small', async () => {
  let all = 0
  for (const name of ['night', 'night-cover', 'records', 'comics', 'library', 'wall', 'wall-lamps']) for (const shape of ['wide', 'tall']) all += (await stat(new URL(`../public/backdrops/${name}-${shape}.webp`, import.meta.url))).size
  assert.ok(all < 80 * 1024, `${all} bytes`)
})

const plain = (/** @type {number[]} */ colour) => cover(() => colour)
const PINK = [224, 86, 143], GREEN = [20, 110, 70]

test('a cover without a colour of its own leaves the room as it is, and one with it lights it with that alone', () => {
  const few = cover((x, y) => (y === 4 && x < 20 ? [190, 40, 40] : [240, 240, 238])) // white, with a red line
  for (const [name, pixels] of Object.entries({ white: plain([255, 255, 255]), grey: plain([128, 128, 128]), black: plain([0, 0, 0]), 'nearly black': plain([11, 10, 13]), cream: plain([239, 232, 218]), 'white with a line': few })) assert.deepEqual(lightOf(pixels), [0, 0, 0], name)
  const [r, g, b] = lightOf(plain(PINK))
  assert.ok(r > b && b > g * 1.5, `pink: ${[r, g, b]}`)
  // Half pink and half green would be mud together.
  const both = lightOf(cover((x) => (x < SIDE * 0.6 ? PINK : GREEN)))
  assert.ok(both[0] > both[1] * 3, `${both}`)
})

/** The room with covers of one colour each, in a page that is not there. @param {import('node:test').TestContext} t @param {number[][]} covers */
async function roomWith(t, covers) {
  let clock = 1000
  /** @type {any} */
  const world = globalThis
  const was = { fetch: world.fetch, createImageBitmap: world.createImageBitmap, OffscreenCanvas: world.OffscreenCanvas }
  t.after(() => Object.assign(world, was))
  t.mock.method(performance, 'now', () => clock)
  world.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })
  world.createImageBitmap = async (/** @type {any} */ of) => ({ colour: of, close() {} })
  world.OffscreenCanvas = class {
    getContext() {
      /** @type {number[]} */
      let colour = []
      return { drawImage: (/** @type {any} */ p) => { colour = p.colour }, getImageData: () => ({ data: plain(colour) }) }
    }
  }
  const { BufferGeometry } = await import('three')
  const room = createBackdrop({ how: 'room', stage: { behind() {} }, full: new BufferGeometry(), wake() {} })
  const light = () => /** @type {any} */ (room.scene.children[0]).material.uniforms.uLeft.value.toArray()
  /** @param {number} n which cover is in front @param {{ travel?: number, still?: boolean, seconds?: number }} [how] @returns {Promise<number[][]>} the light in each picture */
  const stay = async (n, { travel = 0, still = false, seconds = 1 } = {}) => {
    const seen = []
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      room.look({ id: String(n), cover: async () => /** @type {any} */ (covers[n] ?? assert.fail('it has none')), kind: 'music', travel, still, width: 1600, height: 900 }, 1 / 60)
      seen.push(light())
      clock += 1000 / 60
      await new Promise((then) => setImmediate(then))
    }
    return seen
  }
  const part = () => /** @type {any} */ (room.scene.children[0]).material.uniforms.uPart.value.z
  return { room, light, stay, part, look: (/** @type {number} */ travel) => room.look({ id: '0', cover: null, kind: 'music', travel, still: false, width: 1600, height: 900 }, 1 / 60) }
}

test('the room does not blink while the shelf runs, and turns slowly to where it stops', async (t) => {
  const covers = Array.from({ length: 8 }, (_, i) => (i % 2 ? PINK : GREEN))
  const { room, light, stay } = await roomWith(t, covers)
  for (let n = 0; n < covers.length; n++) await stay(n, { seconds: 0.6 }) // each is known by now
  await stay(0, { seconds: 4 })
  assert.ok(room.settled())
  const green = light()
  assert.ok(green[1] > green[0])
  for (let turn = 0; turn < 5; turn++) for (let n = 0; n < covers.length; n++) for (const now of await stay(n, { travel: 6, seconds: 0.1 })) assert.deepEqual(now, green)
  const way = await stay(1, { seconds: 4 })
  assert.ok(room.settled())
  const pink = light()
  const whole = Math.hypot(...pink.map((/** @type {number} */ v, /** @type {number} */ c) => v - green[c]))
  const steps = way.slice(1).map((now, i) => Math.hypot(...now.map((v, c) => v - way[i][c])) / whole)
  assert.ok(Math.max(...steps) < 0.03, `the largest step: ${Math.max(...steps)}`)
  const half = way.findIndex((now) => now[0] > (green[0] + pink[0]) / 2) / 60
  assert.ok(half > 0.6 && half < 1.4, `half way after ${half} s`)
})

test('the room goes along with the shelf without a hop, however far the shelf is sent at once, and comes back to rest', async (t) => {
  const { part, look } = await roomWith(t, [])
  let [travel, most, moving] = [0, 0, true]
  for (let i = 0; i < 600; i++) {
    if (i === 30) travel = 14
    const was = part()
    moving = look(travel)
    most = Math.max(most, Math.abs(part() - was) * 1600)
    travel *= Math.exp(-9 / 60)
    if (travel < 0.001) travel = 0
  }
  assert.ok(most > 0.3 && most < 4, `${most} pixels in a picture`)
  assert.equal(part(), 0)
  assert.equal(moving, false, 'and asks for no more pictures')
})

test('one whose cover cannot be had leaves the room to its own lamps, and not to the colour of the one before', async (t) => {
  const { room, light, stay } = await roomWith(t, [PINK])
  await stay(0, { seconds: 4 })
  assert.ok(light()[0] > 0.3)
  await stay(1, { seconds: 4 })
  assert.ok(room.settled())
  assert.deepEqual(light(), [0, 0, 0])
  await stay(0, { seconds: 4 })
  assert.ok(light()[0] > 0.3)
})

test('who asked for less motion sees the light change at once', async (t) => {
  const { stay } = await roomWith(t, [GREEN, PINK])
  await stay(0, { still: true })
  const way = await stay(1, { still: true })
  assert.equal(new Set(way.map(String)).size, 2)
})
