// What says that the things of the shelf stand on something, with nothing there: where each touches what it stands on it is dark,
// and what it stands on, which is not seen, gives back a little of its colour. One that rises leaves both behind. All of them are
// drawn at once, under the things.
import { BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, GreaterDepth, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, Scene, ShaderMaterial, Vector2, Vector3 } from 'three'
import { seeded } from './art.js'
import { isLight } from './theme.js'

/** Where one stands: the middle of its foot at the front, how thick it is, how far over its place it is, its own colour as light, and how much of it there is. @typedef {{ x: number, y: number, z: number, thick: number, lift: number, colour: [number, number, number], much: number }} Foot */

const MOST = 512
/** How far it reaches to the viewer on what it stands on, and down in what it gives back, in centimetres. What it gives back is as much of the picture from near as from far: it is that long where the picture is `FULL` high. */
const [OUT, DOWN] = [9, 4.2]
const FULL = 52
/** The ways of saying it: how much light there is on what they stand on, how dark they leave it, and how much of their colour it gives back. */
export const WAYS = /** @type {const} */ ({ shade: [1, 1, 0], glow: [0.35, 0.8, 1], none: [0, 0, 0] })

const VERTEX = `
attribute vec4 aAt;    // the middle of its foot, and how thick it is
attribute vec4 aLook;  // its colour, and how much of it there is
attribute float aLift;
uniform float uSize;
varying vec2 vOn;      // across, and away from where it touches
varying vec4 vLook;
varying vec3 vHow;     // half of how thick, how far it is up, whether this is what it gives back
void main() {
  float back = position.z;
  float spread = aAt.w * 0.5 + mix(2.2, 0.25, back) + aLift;
  float away = position.y;
  vOn = vec2(position.x * spread, away * mix(${OUT.toFixed(1)}, ${DOWN.toFixed(1)}, back));
  vLook = aLook;
  vHow = vec3(aAt.w * 0.5, aLift, back);
  vec3 at = aAt.xyz + vec3(vOn.x, 0.0, 0.0);
  // On what it stands on, to the viewer; or straight down, as in a table that shines a little.
  at += back > 0.5 ? vec3(0.0, -vOn.y * uSize - aLift, 0.0) : vec3(0.0, 0.0, vOn.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}`
const FRAGMENT = `
uniform vec3 uWay;
uniform vec3 uLamp;
uniform float uDay;
uniform float uSize;
varying vec2 vOn;
varying vec4 vLook;
varying vec3 vHow;
// What is as wide as the thing, its edges soft: beside each other two of them add up to one that is as wide as both.
float under(float soft) { return 0.5 * (tanh((vOn.x + vHow.x) / soft) - tanh((vOn.x - vHow.x) / soft)); }
void main() {
  float lift = vHow.y;
  if (vHow.z > 0.5) {
    float gives = exp(-vOn.y / 1.25) * (1.0 - smoothstep(${(DOWN * 0.6).toFixed(2)}, ${DOWN.toFixed(1)}, vOn.y)) * exp(-lift / uSize) * uWay.z * vLook.a * under(0.09);
    gl_FragColor = vec4(vLook.rgb * gives * mix(0.3, 0.34, uDay), gives * 0.34 * uDay);
    return;
  }
  // Close where it touches; as it goes up, wider and lighter.
  float dark = under(0.3 + lift * 0.9) * exp(-vOn.y / (0.8 + lift * 1.1)) * exp(-lift * 0.75) * 2.6;
  float wide = under(1.3 + lift * 0.4) * exp(-vOn.y / 3.4) * 0.5;
  float shade = 1.0 - exp(-(dark + wide) * uWay.y * vLook.a);
  float lamp = under(1.6) * exp(-vOn.y / 3.6) * (1.0 - smoothstep(${(OUT * 0.6).toFixed(1)}, ${OUT.toFixed(1)}, vOn.y)) * uWay.x * vLook.a * (1.0 - uDay);
  gl_FragColor = vec4(uLamp * lamp * (1.0 - shade), mix(0.0, shade * 0.62, uDay));
}`

export function createFooting() {
  const plate = new InstancedBufferGeometry()
  // Two of them: what lies on what they stand on, and what stands head down under it.
  const corners = [0, 1].flatMap((back) => [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]].flatMap(([x, y]) => [x, y, back]))
  plate.setAttribute('position', new BufferAttribute(new Float32Array(corners), 3))
  const [at, look, lift] = [4, 4, 1].map((n) => new InstancedBufferAttribute(new Float32Array(MOST * n), n))
  plate.setAttribute('aAt', at).setAttribute('aLook', look).setAttribute('aLift', lift)
  const ink = new ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uWay: { value: new Vector3() }, uLamp: { value: new Vector3(0.05, 0.048, 0.045) }, uDay: { value: 0 }, uSize: { value: 1 } },
    side: DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor
  })
  const scene = new Scene().add(Object.assign(new Mesh(plate, ink), { frustumCulled: false }))
  /** @type {keyof typeof WAYS} */
  let way = 'glow'
  return {
    /** @param {keyof typeof WAYS} next */
    is: (next) => void (way = next),
    /** @param {Foot[]} feet @param {number} high how much is seen from the foot of the picture to its top, in centimetres @returns {Scene | null} what is to be drawn under them, or nothing */
    under(feet, high) {
      const n = Math.min(MOST, feet.length)
      if (!n || way === 'none') return null
      for (let i = 0; i < n; i++) {
        const { x, y, z, thick, lift: up, colour, much } = feet[i]
        at.setXYZW(i, x, y, z, thick)
        look.setXYZW(i, ...colour, much)
        lift.setX(i, up)
      }
      for (const a of [at, look, lift]) a.needsUpdate = true
      plate.instanceCount = n
      ink.uniforms.uWay.value.set(...WAYS[way])
      ink.uniforms.uSize.value = high / FULL
      ink.uniforms.uDay.value = isLight() ? 1 : 0
      return scene
    }
  }
}

/** How far the shade of the one in front goes round it, in centimetres. */
const ROUND = 5
/**
 * The shade that the one in front leaves on what it has come out of. It falls on things only: where there is nothing behind,
 * nothing is darker. It is drawn once they are, and before the one that leaves it.
 */
export function createCast() {
  const plate = new BufferGeometry()
  plate.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3))
  const uniforms = { uAt: { value: new Vector3() }, uHalf: { value: new Vector2() }, uMuch: { value: 0 } }
  const ink = new ShaderMaterial({
    vertexShader: `
uniform vec3 uAt;
uniform vec2 uHalf;
varying vec2 vOn;
void main() {
  vOn = position.xy * (uHalf + ${ROUND.toFixed(1)});
  gl_Position = projectionMatrix * viewMatrix * vec4(uAt + vec3(vOn, 0.0), 1.0);
  gl_Position.z = gl_Position.w * 0.999999; // behind all there is, and before where there is nothing: see depthFunc
}`,
    fragmentShader: `
uniform vec2 uHalf;
uniform float uMuch;
varying vec2 vOn;
void main() {
  // The light comes from above: there is more of it under than over.
  vec2 out_ = max(abs(vOn + vec2(0.0, 0.5)) - uHalf, 0.0);
  float d = length(out_);
  gl_FragColor = vec4(0.0, 0.0, 0.0, uMuch * (0.62 * exp(-d / 0.55) + 0.42 * exp(-d / 1.9)) * (1.0 - smoothstep(${(ROUND * 0.55).toFixed(2)}, ${(ROUND - 0.5).toFixed(1)}, d)));
}`,
    uniforms, side: DoubleSide, transparent: true, depthFunc: GreaterDepth, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor
  })
  const scene = new Scene().add(Object.assign(new Mesh(plate, ink), { frustumCulled: false }))
  const [near, other] = [new Vector3(), new Vector3()]
  return {
    /** @param {import('three').Matrix4} matrix where it stands @param {import('three').Box3} box what it takes, in its own centimetres @param {number} much from 0 to 1 */
    of(matrix, { min, max }, much) {
      // Its spine is the end of it that is nearest to the eye.
      const z = (min.z + max.z) / 2
      near.set(min.x, 0, z).applyMatrix4(matrix)
      other.set(max.x, 0, z).applyMatrix4(matrix)
      uniforms.uAt.value.copy(near.z > other.z ? near : other)
      const e = matrix.elements
      uniforms.uHalf.value.set(((max.z - min.z) / 2) * Math.hypot(e[8], e[9], e[10]), max.y * Math.hypot(e[4], e[5], e[6]))
      uniforms.uMuch.value = much
      return scene
    }
  }
}

/** A quiet colour for what has not been seen yet, as light: the same for all of one name. @param {string} name @returns {[number, number, number]} */
export function quietOf(name) {
  const hue = seeded(name)()
  return /** @type {[number, number, number]} */ ([0, 1, 2].map((k) => 0.045 + 0.028 * Math.cos(2 * Math.PI * (hue + k / 3))))
}

/** The middle colour of a picture, as light. @param {{ data?: ArrayLike<number> | null, width: number, height: number } | null | undefined} picture @returns {[number, number, number]} */
export function meanOf(picture) {
  if (!picture?.width || (!picture.data && ('data' in picture || typeof document === 'undefined'))) return [0.2, 0.2, 0.2]
  let data = picture.data
  if (!data) {
    const g = /** @type {CanvasRenderingContext2D} */ (Object.assign(document.createElement('canvas'), { width: 4, height: 8 }).getContext('2d', { willReadFrequently: true }))
    g.drawImage(/** @type {any} */ (picture), 0, 0, 4, 8)
    data = g.getImageData(0, 0, 4, 8).data
  }
  const [sum, step] = [[0, 0, 0], 4 * Math.max(1, Math.floor(data.length / 4 / 400))]
  let n = 0
  for (let i = 0; i + 2 < data.length; i += step, n++) for (let c = 0; c < 3; c++) sum[c] += (data[i + c] / 255) ** 2.2
  return /** @type {[number, number, number]} */ (sum.map((v) => v / n))
}
