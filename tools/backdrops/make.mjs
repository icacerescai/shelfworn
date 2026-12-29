// node tools/backdrops/make.mjs [--only night-lights,day-lights] [--rays 100] [--part 0.5] [--again] [--to public/backdrops]: draws the room that can stand
// behind the shelf, out of focus and small, each of its lights alone, once and for all: the app only adds them. Everything in them comes from rooms.mjs.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { DAYLIGHTS, LIGHTS, RANGE } from '../../src/room-lights.js'
import { night } from './rooms.mjs'
import { render } from './trace.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, rays: { type: 'string', default: '100' }, to: { type: 'string', default: fileURLToPath(new URL('../../public/backdrops', import.meta.url)) }, shape: { type: 'string' }, quality: { type: 'string', default: '97' }, part: { type: 'string', default: '1' }, again: { type: 'boolean' } } })
/** `--part 0.5`: half as large each way, for a look. */
const part = Number(values.part)
const SHAPES = Object.fromEntries(Object.entries({ wide: [320, 180], tall: [156, 340] }).map(([shape, [w, h]]) => [shape, { width: Math.round(w * part), height: Math.round(h * part) }]))
const KEPT = fileURLToPath(new URL('../../stages/backdrops-light', import.meta.url))
await mkdir(values.to, { recursive: true })
await mkdir(KEPT, { recursive: true })

/** The light of a picture, softened: what is left of the chance in it goes. @param {Float32Array} from @param {number} width @param {number} height @param {number} spread */
function soften(from, width, height, spread) {
  const reach = Math.ceil(spread * 3)
  const share = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * spread * spread)))
  const whole = share.reduce((a, b) => a + b)
  let now = from
  for (const [step, along, most] of [[1, 'x', width], [width, 'y', height]]) {
    const next = new Float32Array(now.length)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let k = -reach; k <= reach; k++) {
        const at = along === 'x' ? x : y
        const to = Math.max(0, Math.min(Number(most) - 1, at + k))
        sum += now[((y * width + x) + (to - at) * Number(step)) * 3 + c] * share[k + reach]
      }
      next[(y * width + x) * 3 + c] = sum / whole
    }
    now = next
  }
  return now
}
/** How much of its own colour what the cover lights keeps: brown books would make a pink light red, and a blue one grey. */
const OWN = 0.35
const paler = (/** @type {Float32Array} */ light) => light.map((v, i) => {
  const at = i - (i % 3)
  const grey = 0.2126 * light[at] + 0.7152 * light[at + 1] + 0.0722 * light[at + 2]
  return grey + (v - grey) * OWN
})
/** The halo of the lamps, as in the eye and in a lens: what is much brighter than the rest leaves some of itself around. @param {Float32Array} light @param {number} width @param {number} height */
function halo(light, width, height) {
  const lit = Float32Array.from(light).sort()[Math.floor(light.length * 0.93)]
  const strong = light.map((v) => Math.min(Math.max(0, v - lit * 2), lit * 14))
  const [near, far] = [soften(strong, width, height, height * 0.035), soften(strong, width, height, height * 0.12)]
  return light.map((v, i) => v + near[i] * 0.3 + far[i] * 0.55)
}
/**
 * Each light of a room by itself, as they are together: the halo of the lamps is given back to who made it,
 * and all are written against what is well lit in the whole, so that what is added on the page is the room.
 * @param {readonly import('../../src/room-lights.js').Light[]} lights @param {Float32Array} light one picture after another @param {number} width @param {number} height @param {number} usual how much of the room is darker than what is well lit: the lamps are over that
 */
function apart(lights, light, width, height, usual) {
  const n = width * height * 3
  const each = lights.map((_, i) => soften(light.slice(i * n, (i + 1) * n), width, height, 1.7 * part))
  const whole = new Float32Array(n)
  each.forEach((one, i) => { for (let k = 0; k < n; k++) if (lights[i].name !== 'cover') whole[k] += one[k] * lights[i].drawn[k % 3] })
  const shone = halo(whole, width, height)
  const top = Float32Array.from({ length: n / 3 }, (_, i) => Math.max(shone[i * 3], shone[i * 3 + 1], shone[i * 3 + 2])).sort()
  const lit = top[Math.floor((n / 3) * usual)]
  const most = Float32Array.from(whole).sort()[Math.floor(n * 0.93)]
  const out = lights.map(({ name, unit }, i) => {
    const one = each[i]
    if (name === 'cover') {
      const pale = paler(one)
      const best = Float32Array.from(pale).sort()[Math.floor(n * 0.98)]
      return pale.map((v) => (v / best) / unit)
    }
    const strong = one.map((v, k) => (whole[k] > 0 ? (v / whole[k]) * Math.min(Math.max(0, whole[k] - most * 2), most * 14) : 0))
    const [near, far] = [soften(strong, width, height, height * 0.035), soften(strong, width, height, height * 0.12)]
    return one.map((v, k) => (v + near[k] * 0.3 + far[k] * 0.55) / lit / unit)
  })
  return out
}
/** A light up to many times what is well lit, in eight bits, whole and not colour by colour: src/backdrop.js undoes it. @param {Float32Array} light */
const folded = (light) => Uint8Array.from(light, (v, i) => {
  const at = i - (i % 3)
  const k = Math.max(light[at], light[at + 1], light[at + 2])
  const c = (v * (1 - Math.exp(-k / RANGE))) / Math.max(k, 1e-6)
  return Math.round(255 * Math.min(1, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
})

/** The light of a room, worked out or, with `--again`, as it was the last time: only how it is written changes. @param {string} name @param {() => import('./trace.mjs').Room} room @param {{ width: number, height: number, rays: number }} how */
async function lightOf(name, room, how) {
  const file = join(KEPT, `${name}-${how.width}.f32`)
  if (values.again) {
    const { buffer, byteOffset, byteLength } = await readFile(file)
    return new Float32Array(buffer.slice(byteOffset, byteOffset + byteLength))
  }
  const light = await render(room(), how)
  await writeFile(file, new Uint8Array(light.buffer))
  return light
}

for (const [shape, { width, height }] of Object.entries(SHAPES)) {
  if (values.shape && values.shape !== shape) continue
  const how = { width, height, rays: Number(values.rays) }
  for (const [name, lights, byDay, usual] of /** @type {const} */ ([['night-lights', LIGHTS, false, 0.93], ['day-lights', DAYLIGHTS, true, 0.6]])) {
    if (values.only && !values.only.split(',').includes(name)) continue
    const began = performance.now()
    const all = apart(lights, await lightOf(`${name}-${shape}`, () => night(shape === 'tall', byDay), how), width, height, usual)
    all.forEach((one, i) => {
      const top = Float32Array.from({ length: one.length / 3 }, (_, k) => Math.max(one[k * 3], one[k * 3 + 1], one[k * 3 + 2])).sort()
      console.log(`  ${lights[i].name.padEnd(7)} half ${top[top.length >> 1].toFixed(3)}  well lit ${top[Math.floor(top.length * 0.93)].toFixed(3)}  brightest ${(/** @type {number} */ (top.at(-1))).toFixed(2)}`)
    })
    const pixels = Buffer.concat(all.map(folded))
    const file = await sharp(pixels, { raw: { width, height: height * all.length, channels: 3 } }).webp({ quality: Number(values.quality), smartSubsample: true, effort: 6 }).toBuffer()
    await writeFile(join(values.to, `${name}-${shape}.webp`), file)
    console.log(`${name}-${shape}.webp  ${(file.length / 1024).toFixed(1)} KB, ${((performance.now() - began) / 1000).toFixed(0)} s`)
  }
}
