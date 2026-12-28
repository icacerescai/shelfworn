// What is behind the shelf: black unless it is asked for by its name, and as bright for any cover.
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { test } from 'node:test'
import sharp from 'sharp'
import { BACKGROUNDS, backgroundFrom, createBackdrop, lightOf, SIDE } from '../src/backdrop.js'
import { DAYLIGHTS, LIGHTS } from '../src/room-lights.js'

const cover = (/** @type {(x: number, y: number) => number[]} */ at) => Uint8ClampedArray.from({ length: SIDE * SIDE * 4 }, (_, i) => [...at((i >> 2) % SIDE, Math.floor((i >> 2) / SIDE)), 255][i % 4])

test('it is plain for who never chose, and for what is not known', () => {
  for (const said of [null, undefined, '', 'on', 'Room', 'room-strong']) assert.equal(backgroundFrom(said), 'plain')
  for (const { id } of BACKGROUNDS) assert.equal(backgroundFrom(id), id)
})

test('each background has its two pictures, for a window that lies and for one that stands, and they are small', async () => {
  let all = 0
  for (const it of BACKGROUNDS) for (const look of 'night' in it ? [it.night, it.day] : []) for (const shape of ['wide', 'tall']) {
    const file = new URL(`../public/backdrops/${look.picture}-${shape}.webp`, import.meta.url)
    all += (await stat(file)).size
    // One picture of each light, one under another.
    const { width, height } = await sharp(await readFile(file)).metadata()
    assert.deepEqual([width, Number(height) / look.lights.length], shape === 'wide' ? [320, 180] : [156, 340], look.picture)
  }
  assert.ok(all < 80 * 1024, `${all} bytes`)
})

test('the lamp nearest to the cover turns first, and the moon keeps its blue', () => {
  assert.deepEqual([LIGHTS[0].name, LIGHTS[0].after, DAYLIGHTS.at(-1)?.name], ['cover', 0, 'cover'])
  const moon = /** @type {import('../src/room-lights.js').Light} */ (LIGHTS.find((l) => l.name === 'window'))
  assert.equal(moon.keeps, 1)
  assert.ok(LIGHTS.every((l) => l.after <= 1.2), 'all of them have begun in little more than a second')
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
  world.createImageBitmap = async (/** @type {any} */ of) => ({ colour: of, width: 320, height: 180 * LIGHTS.length, close() {} })
  world.OffscreenCanvas = class {
    getContext() {
      /** @type {number[]} */
      let colour = []
      return { drawImage: (/** @type {any} */ p) => { colour = p.colour }, getImageData: () => ({ data: plain(colour) }) }
    }
  }
  const { BufferGeometry } = await import('three')
  /** How many times the lights were added: what a still room must not do. */
  let added = 0
  const renderer = /** @type {any} */ ({ domElement: new EventTarget(), getRenderTarget: () => null, setRenderTarget() {}, render: () => added++ })
  const room = createBackdrop({ id: 'room', stage: { behind() {}, renderer }, full: new BufferGeometry(), wake() {} })
  /** @param {string} [name] of which light */
  const light = (name = 'cover') => room.lamps().find((l) => l.light.name === name)?.now.toArray() ?? [0, 0, 0]
  let says = 'still'
  /** @param {number} n which cover is in front @param {{ travel?: number, still?: boolean, seconds?: number, plays?: boolean, of?: string }} [how] @returns {Promise<number[][]>} the light in each picture */
  const stay = async (n, { travel = 0, still = false, seconds = 1, plays = false, of = 'cover' } = {}) => {
    const seen = []
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      says = room.look({ id: String(n), cover: async () => /** @type {any} */ (covers[n] ?? assert.fail('it has none')), travel, still, plays, width: 1600, height: 900 }, 1 / 60)
      seen.push(light(of))
      clock += 1000 / 60
      await new Promise((then) => setImmediate(then))
    }
    return seen
  }
  const part = () => /** @type {any} */ (room.scene.children[0]).material.uniforms.uPart.value.z
  return { room, light, stay, part, says: () => says, added: () => added, look: (/** @type {number} */ travel) => room.look({ id: '0', cover: null, travel, still: false, width: 1600, height: 900 }, 1 / 60) }
}

test('the room does not blink while the shelf runs, and turns slowly to where it stops', async (t) => {
  const covers = Array.from({ length: 8 }, (_, i) => (i % 2 ? PINK : GREEN))
  const { room, light, stay } = await roomWith(t, covers)
  for (let n = 0; n < covers.length; n++) await stay(n, { seconds: 0.6 }) // each is known by now
  await stay(0, { seconds: 5 })
  assert.ok(room.settled())
  const green = light()
  assert.ok(green[1] > green[0])
  for (let turn = 0; turn < 5; turn++) for (let n = 0; n < covers.length; n++) for (const now of await stay(n, { travel: 6, seconds: 0.1 })) assert.deepEqual(now, green)
  const way = await stay(1, { seconds: 5 })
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
    moving = look(travel) !== 'still'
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
  await stay(0, { seconds: 5 })
  assert.ok(light()[0] > 0.3)
  await stay(1, { seconds: 5 })
  assert.ok(room.settled())
  assert.deepEqual(light(), [0, 0, 0])
  await stay(0, { seconds: 5 })
  assert.ok(light()[0] > 0.3)
})

test('who asked for less motion sees the light change at once', async (t) => {
  const { stay } = await roomWith(t, [GREEN, PINK])
  await stay(0, { still: true })
  const way = await stay(1, { still: true })
  assert.equal(new Set(way.map(String)).size, 2)
})

test('the colour goes from lamp to lamp, the nearest first, and none is left behind', async (t) => {
  const { stay, light } = await roomWith(t, [GREEN, PINK])
  await stay(0, { seconds: 5 })
  /** When each light is half way to what it will be, in pictures. @type {Record<string, number>} */
  const half = {}
  /** @type {Record<string, number[]>} */
  const from = Object.fromEntries(LIGHTS.map(({ name }) => [name, light(name)]))
  /** @type {Record<string, number[]>[]} */
  const seen = []
  for (let i = 0; i < 240; i++) {
    await stay(1, { seconds: 1 / 60 })
    seen.push(Object.fromEntries(LIGHTS.map(({ name }) => [name, light(name)])))
  }
  const far = (/** @type {number[]} */ a, /** @type {number[]} */ b) => Math.hypot(...a.map((v, i) => v - b[i]))
  for (const { name } of LIGHTS) {
    const to = /** @type {Record<string, number[]>} */ (seen.at(-1))[name]
    half[name] = seen.findIndex((now) => far(now[name], from[name]) > far(to, from[name]) / 2)
  }
  const order = [...LIGHTS].sort((a, b) => a.after - b.after).map(({ name }) => half[name])
  assert.deepEqual(order, [...order].sort((a, b) => a - b), JSON.stringify(half))
  assert.ok(half.lamp - half.cover > 30 && half.town < 200, JSON.stringify(half))
  const moon = light('window')
  assert.ok(moon[2] > moon[0] * 2, `the moon is blue: ${moon}`)
})

test('the small lights breathe only while something sounds, slowly, and then the room rests', async (t) => {
  const { stay, room, says, added } = await roomWith(t, [PINK])
  await stay(0, { seconds: 5 })
  assert.equal(says(), 'still')
  const before = added()
  await stay(0, { seconds: 2 })
  assert.equal(added(), before, 'a still room adds nothing')
  const breaths = () => /** @type {any} */ (room.adding()).uniforms.uHow.value.map((/** @type {any} */ v) => v.z)
  let was = breaths()
  const lowest = [...was], highest = [...was]
  for (let i = 0; i < 60 * 25; i++) {
    await stay(0, { seconds: 1 / 60, plays: true })
    breaths().forEach((/** @type {number} */ v, /** @type {number} */ k) => {
      assert.ok(Math.abs(v - was[k]) <= 0.006 * v + 1e-9, 'no flash')
      lowest[k] = Math.min(lowest[k], v)
      highest[k] = Math.max(highest[k], v)
    })
    was = breaths()
  }
  assert.equal(says(), 'breathes')
  LIGHTS.forEach(({ name, breathes }, k) => assert.equal(highest[k] / lowest[k] > 1.4, Boolean(breathes), name))
  await stay(0, { seconds: 5 })
  assert.equal(says(), 'still')
  await stay(0, { seconds: 1, plays: true, still: true })
  assert.equal(says(), 'still', 'who asked for less motion has none')
})
