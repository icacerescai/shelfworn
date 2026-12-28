// node tools/backdrops/make.mjs [--only night,records] [--rays 100] [--part 0.5] [--again] [--to public/backdrops]: draws the rooms that can stand
// behind the shelf, out of focus and small, once and for all: the app only shows them. Everything in them comes from rooms.mjs.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { comics, library, night, records, wall } from './rooms.mjs'
import { render } from './trace.mjs'

const { values } = parseArgs({ options: { only: { type: 'string' }, rays: { type: 'string', default: '100' }, to: { type: 'string', default: fileURLToPath(new URL('../../public/backdrops', import.meta.url)) }, shape: { type: 'string' }, quality: { type: 'string', default: '97' }, part: { type: 'string', default: '1' }, again: { type: 'boolean' } } })
/** `--part 0.5`: half as large each way, for a look. */
const part = Number(values.part)
const SHAPES = Object.fromEntries(Object.entries({ wide: [320, 180], tall: [156, 340] }).map(([shape, [w, h]]) => [shape, { width: Math.round(w * part), height: Math.round(h * part) }]))
const ROOMS = { night, records, comics, library, day: (/** @type {boolean} */ tall) => night(tall, 'day') }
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
/** How many times brighter than what is well lit a lamp can be. */
const RANGE = 5
/** The halo of the lamps, as in the eye and in a lens: what is much brighter than the rest leaves some of itself around. @param {Float32Array} light @param {number} width @param {number} height */
function halo(light, width, height) {
  const lit = Float32Array.from(light).sort()[Math.floor(light.length * 0.93)]
  const strong = light.map((v) => Math.min(Math.max(0, v - lit * 2), lit * 14))
  const [near, far] = [soften(strong, width, height, height * 0.035), soften(strong, width, height, height * 0.12)]
  return light.map((v, i) => v + near[i] * 0.3 + far[i] * 0.55)
}
/**
 * As bright as eight bits can say it: the page makes it dark again, and its steps go with it. A lamp gives way as a whole and not
 * colour by colour, or it would come out white, and grey once it is dark.
 * @param {Float32Array} light @param {number} [usual] how much of it is darker than what is well lit: the lamps are over that
 * @param {number} [range] as RANGE: by day all is lit, and there is little over it
 */
function written(light, usual = 0.93, range = RANGE) {
  const strong = Float32Array.from({ length: light.length / 3 }, (_, i) => Math.max(light[i * 3], light[i * 3 + 1], light[i * 3 + 2]))
  const lit = Float32Array.from(strong).sort()[Math.floor(strong.length * usual)]
  return Buffer.from(Uint8Array.from(light, (v, i) => {
    const k = strong[(i / 3) | 0] / lit
    const c = ((v / lit) * (1 - Math.exp(-k / range))) / Math.max(k, 1e-6)
    return Math.round(255 * Math.min(1, c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055))
  }))
}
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
  const keep = async (/** @type {string} */ name, /** @type {Buffer} */ pixels, /** @type {number} */ began) => {
    const file = await sharp(pixels, { raw: { width, height, channels: 3 } }).webp({ quality: Number(values.quality), smartSubsample: true, effort: 6 }).toBuffer()
    await writeFile(join(values.to, `${name}-${shape}.webp`), file)
    console.log(`${name}-${shape}.webp  ${(file.length / 1024).toFixed(1)} KB, ${((performance.now() - began) / 1000).toFixed(0)} s`)
  }
  for (const [name, room] of Object.entries(ROOMS)) {
    if (values.only && !values.only.split(',').includes(name)) continue
    const began = performance.now()
    await keep(name, written(halo(soften(await lightOf(`${name}-${shape}`, () => room(shape === 'tall'), how), width, height, 1.7 * part), width, height), ...(name === 'day' ? [0.6, 0.75] : [])), began)
  }
  if (!values.only || values.only.split(',').includes('night-cover')) {
    // The same room by the light of the cover alone: no halo, for no lamp is seen in it.
    const began = performance.now()
    await keep('night-cover', written(paler(soften(await lightOf(`night-cover-${shape}`, () => night(shape === 'tall', 'cover'), how), width, height, 1.7 * part)), 0.98), began)
  }
  if (values.only && !values.only.split(',').includes('wall')) continue
  for (const by of /** @type {const} */ (['cover', 'lamps'])) {
    const began = performance.now()
    const light = soften(await lightOf(`wall-${by}-${shape}`, () => wall(shape === 'tall', by), how), width, height, 1.7 * part)
    await keep(by === 'cover' ? 'wall' : 'wall-lamps', written(by === 'cover' ? light : halo(light, width, height), 0.98), began)
  }
}
