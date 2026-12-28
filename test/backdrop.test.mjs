// What is behind the shelf: black unless it is asked for by its name, and as bright for any cover.
import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { test } from 'node:test'
import { BACKDROPS, backdropFor, coloursOf, SIDE } from '../src/backdrop.js'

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
  for (const name of ['night', 'records', 'comics', 'library', 'wall', 'wall-lamps']) for (const shape of ['wide', 'tall']) all += (await stat(new URL(`../public/backdrops/${name}-${shape}.webp`, import.meta.url))).size
  assert.ok(all < 80 * 1024, `${all} bytes`)
})
