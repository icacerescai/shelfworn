// What is behind the shelf: nothing, which is the page's own colour, or one of the backgrounds of the list below. It is one triangle under
// the cases, with one look at a small picture that was blurred beforehand (tools/backdrops), so there is no blur to work out while the shelf
// moves; and it asks for pictures only while the shelf moves or its own lights change: a still shelf costs nothing, as with none.
import { DataTexture, HalfFloatType, LinearFilter, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial, SRGBColorSpace, Texture, Vector3, WebGLRenderTarget } from 'three'
import { DAYLIGHTS, LIGHTS, RANGE } from './room-lights.js'
import { CREAM, isLight, lit } from './theme.js'

/** Brings the picture of a cover, the one the shelf shows; it fails when there is none. @typedef {() => Promise<Blob | ImageBitmap>} Cover */
/**
 * One of its pictures, by night or by day: `picture`, its name in public/backdrops, with `-wide` or `-tall`, for a window that lies or stands.
 * `lights`: the picture is one of each light, one under another, which are added here; without them it is shown as it is. `range`: how
 * much brighter than what is well lit something can be, before it gives way.
 * @typedef {{ picture: string, lights?: readonly import('./room-lights.js').Light[], range?: number }} Look
 */
/** A background: another one is another line here, with its two pictures. @typedef {{ id: string, night?: Look, day?: Look }} Background */
export const BACKGROUNDS = /** @type {const} @satisfies {readonly Background[]} */ ([
  { id: 'plain' },
  { id: 'room', night: { picture: 'night-lights', lights: LIGHTS, range: RANGE }, day: { picture: 'day-lights', lights: DAYLIGHTS, range: 0.75 } }
])
/** @typedef {typeof BACKGROUNDS[number]['id']} BackgroundId */
/** What was kept says, or none: who never chose has it as it always was. @param {string | null} [kept] @returns {BackgroundId} */
export const backgroundFrom = (kept) => BACKGROUNDS.find((b) => b.id === kept)?.id ?? 'plain'

/** Pixels on each side of the cover's colours. */
export const SIDE = 32
/** Milliseconds a cover is in front before it is asked for: those that a throw goes past are not. */
const STAYS = 140
/** Milliseconds it has to stay in front before the room turns to it, and how fast each light does: in 2.5 seconds it is there. */
const RESTS = 320
const EASES = 3
/** And how fast the room goes along with the shelf. */
const SWAYS = 5
/** Seconds the small lights take to begin to breathe, and to stop. */
const CALMS = 3
/** How much of a light its breath takes, at the most. */
const BREATH = 0.35
const SHAPES = { wide: 16 / 9, tall: 184 / 400 }

const toLight = (/** @type {number} */ v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const bright = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** A yellow that goes dark turns olive to the eye: on its way to amber it stays warm. @param {number} r @param {number} g @param {number} b @returns {number} its green */
const amber = (r, g, b) => g * (1 - 0.34 * Math.max(0, Math.min(r, g) - b) / Math.max(r, g, b, 1e-4))

/**
 * The light that a cover throws on the room: the strongest of its colours, alone, for all of them together would be mud;
 * and how much of it there is, down to nothing for a cover that is grey, white or black: the room is then as if nobody were there.
 * @param {ArrayLike<number>} pixels SIDE by SIDE, four numbers each @returns {[number, number, number]}
 */
export function lightOf(pixels) {
  const HUES = 24
  const n = SIDE * SIDE
  const hues = new Float32Array(n)
  const strong = new Float32Array(n)
  const all = new Float32Array(HUES)
  for (let i = 0; i < n; i++) {
    const [r, g, b] = [pixels[i * 4] / 255, pixels[i * 4 + 1] / 255, pixels[i * 4 + 2] / 255]
    const most = Math.max(r, g, b)
    const colour = most - Math.min(r, g, b)
    if (colour < 0.004) continue
    hues[i] = ((most === r ? (g - b) / colour + 6 : most === g ? (b - r) / colour + 2 : (r - g) / colour + 4) % 6) * (HUES / 6)
    strong[i] = (colour * colour) / most // cream is hardly a colour, and neither is what is almost black
    all[Math.floor(hues[i]) % HUES] += strong[i]
  }
  const near = (/** @type {number} */ h) => [-2, -1, 0, 1, 2].reduce((sum, k) => sum + all[(h + k + HUES) % HUES] * (3 - Math.abs(k)), 0)
  let best = 0
  for (let h = 1; h < HUES; h++) if (near(h) > near(best)) best = h
  const sum = [0, 0, 0]
  let [whole, squares] = [0, 1e-9]
  for (let i = 0; i < n; i++) {
    const away = Math.abs(((hues[i] - best - 0.5 + HUES * 1.5) % HUES) - HUES / 2)
    if (away > 3) continue
    // Its brightest patches say which colour it is, and a large dull ground does not.
    for (let c = 0; c < 3; c++) sum[c] += toLight(pixels[i * 4 + c] / 255) * strong[i] * strong[i]
    squares += strong[i] * strong[i]
    whole += strong[i]
  }
  const [r, was, b] = sum.map((v) => v / squares)
  const g = amber(r, was, b)
  const l = Math.max(1e-4, bright(r, g, b))
  const lift = Math.min(1 / l, 1.9 / Math.max(r, g, b, 1e-4)) // blue is dark to the eye: with as much light as a yellow it would shout
  const k = Math.max(0, Math.min(1, (whole / n - 0.012) / 0.05))
  const much = k * k * (3 - 2 * k)
  return /** @type {[number, number, number]} */ ([r, g, b].map((v) => (l + (v - l) * 0.9) * lift * much))
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`
/** The lights, each with its colour, added: only when one changes, and as small as they are kept. @param {number} many @param {number} range */
const TOGETHER = (many, range) => /* glsl */ `
uniform sampler2D uLights;  // one over another, the first at the top
uniform vec3 uTint[${many}];
uniform vec3 uHow[${many}]; // how much of its own colour what it lights keeps, how bright its picture is written, and how much of it its breath leaves
uniform float uHigh;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 all = vec3(0.0);
  vec2 breath = vec2(1e-5);
  for (int i = 0; i < ${many}; i++) {
    vec3 c = texelFetch(uLights, ivec2(at.x, at.y + (${many - 1} - i) * int(uHigh)), 0).rgb;
    // As tools/backdrops/make.mjs folded it to fit: a lamp is many times brighter than what it lights.
    float most = max(c.r, max(c.g, c.b));
    c *= most > 0.0 ? -${RANGE.toFixed(2)} * log(1.0 - min(most, 0.994)) / most * uHow[i].y : 0.0;
    c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uHow[i].x) * uTint[i];
    all += c;
    breath += max(c.r, max(c.g, c.b)) * vec2(uHow[i].z, 1.0);
  }
  // What is brightest gives way as a whole and not colour by colour, or it would come out white.
  float k = max(all.r, max(all.g, all.b));
  // And its breath is of what is seen: a lamp is so bright that a third less of it would be the same white.
  gl_FragColor = vec4(all * (breath.x / breath.y) * (1.0 - exp(-k / ${range.toFixed(2)})) / max(k, 1e-5), 1.0);
}`
const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uPicture;
uniform vec4 uPart;     // the piece of it that fills the window, and how far it is moved
uniform float uMuch;
uniform float uOver;    // how much of what was there it covers
uniform float uSides;   // how dark it is at the sides: on a telephone what is seen of it is there
void main() {
  vec3 c = texture2D(uPicture, (vUv - 0.5) * uPart.xy + 0.5 + uPart.zw).rgb;
#ifdef LIGHT
  // By day it is faint in the air of the page, and gone where the controls are.
  float there = 0.6 * smoothstep(0.02, 0.34, vUv.y) * (1.0 - 0.35 * smoothstep(0.8, 1.0, vUv.y));
  gl_FragColor = vec4(mix(vec3(${lit(CREAM).map((v) => v.toFixed(5)).join(', ')}), mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.12, 0.98, 0.76), c, 0.6) * 1.06, there * uMuch), uOver);
#else
  // It goes to black at the edges, and is quieter where the controls are.
  vec2 q = vUv * 2.0 - 1.0;
  float edge = (1.0 - uSides * q.x * q.x * q.x * q.x) * (1.0 - 0.55 * q.y * q.y * q.y * q.y);
  float foot = mix(0.45, 1.0, smoothstep(0.0, 0.3, vUv.y));
  gl_FragColor = vec4(c * (uMuch * edge * foot), uOver);
#endif
}`

/** How much of its light the room gives by night. Chosen looking at white covers and at black ones. */
const MUCH = 0.4

/**
 * @param {{ id: BackgroundId, stage: { behind: (scene: Scene | null, instead?: { scene: Scene, much: { value: number } } | null) => void, renderer: import('three').WebGLRenderer }, full: import('three').BufferGeometry, wake: () => void }} on `full`: a triangle over all the picture; `wake`: asks for pictures while `look` says that something changes
 */
export function createBackdrop({ id: called, stage, full, wake }) {
  const { renderer } = stage
  const entry = /** @type {Background} */ (BACKGROUNDS.find((b) => b.id === called))
  const nothing = new DataTexture(new Uint8Array(4), 1, 1)
  const uniforms = {
    uPicture: { value: /** @type {Texture} */ (nothing) }, uPart: { value: /** @type {any} */ ({ x: 1, y: 1, z: 0, w: 0 }) }, uMuch: { value: 0 }, uOver: { value: 1 }, uSides: { value: 0.62 }
  }
  const drawn = { vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, depthTest: false, depthWrite: false }
  const material = new ShaderMaterial({ ...drawn, blending: NoBlending })
  const over = (/** @type {ShaderMaterial} */ m) => new Scene().add(Object.assign(new Mesh(full, m), { frustumCulled: false }))
  const scene = over(material)
  // Over the shelf, when a comic is alone in the hand: the shelf goes into the room, and not into black.
  const much = { value: 1 }
  const veil = new ShaderMaterial({ ...drawn, uniforms: { ...uniforms, uOver: much }, transparent: true })
  const instead = { scene: over(veil), much }
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  /** @type {Map<string, Promise<Texture>>} */
  const kept = new Map()
  const pictureOf = (/** @type {string} */ name) => {
    const was = kept.get(name)
    if (was) return was
    const made = (async () => {
      const answer = await fetch(`/backdrops/${name}.webp`)
      if (!answer.ok) throw new Error(`${name}: ${answer.status}`)
      const picture = await createImageBitmap(new Blob([await answer.arrayBuffer()], { type: 'image/webp' }), { imageOrientation: 'flipY', colorSpaceConversion: 'none' })
      const texture = new Texture(/** @type {any} */ (picture))
      texture.flipY = false
      texture.colorSpace = SRGBColorSpace
      texture.generateMipmaps = false
      texture.minFilter = texture.magFilter = LinearFilter
      texture.needsUpdate = true
      return texture
    })()
    kept.set(name, made)
    return made
  }

  /**
   * The lights of a look, and what they are now. `goal`: the colour it goes to, `next`: the one it turns to when its moment comes.
   * @typedef {{ light: import('./room-lights.js').Light, now: Vector3, speed: Vector3, goal: Vector3, next: { at: number, colour: Vector3, own: number } | null, own: number, ownGoal: number }} Lamp
   */
  /** @param {readonly import('./room-lights.js').Light[]} lights @param {number} range */
  function togetherOf(lights, range) {
    const lamps = lights.map((light) => /** @type {Lamp} */ ({ light, now: restOf(light), speed: new Vector3(), goal: restOf(light), next: null, own: 1, ownGoal: 1 }))
    const mixing = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: TOGETHER(lights.length, range), depthTest: false, depthWrite: false, blending: NoBlending,
      uniforms: { uLights: { value: /** @type {Texture} */ (nothing) }, uHigh: { value: 1 }, uTint: { value: lights.map(() => new Vector3()) }, uHow: { value: lights.map(({ unit }) => new Vector3(1, unit, 1)) } }
    })
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false })
    return { lamps, mixing, target, scene: over(mixing), stale: true }
  }
  /** @typedef {ReturnType<typeof togetherOf>} Together */
  /** @type {Map<Look, Together>} */
  const togethers = new Map()
  const restOf = (/** @type {import('./room-lights.js').Light} */ { rest }) => new Vector3(...rest)
  // What was on the card went with it: what is added is added again.
  const again = () => { for (const one of togethers.values()) one.stale = true }
  renderer.domElement.addEventListener('webglcontextrestored', again)

  let front = ''
  let since = 0
  let asked = ''
  let bare = '' // the one in front, when its cover cannot be had
  let place = ''
  let placed = ''
  let shown = 0
  let aim = 0
  let sway = 0
  /** @type {Look | undefined} */
  let seen
  /** @type {boolean | null} */
  let byDay = null
  /** The light of the covers that were read, and the one the room goes to. @type {Map<string, Vector3>} */
  const lights = new Map()
  const unlit = new Vector3()
  let light = unlit
  let [lighting, awaits] = [false, false]
  /** How much the small lights breathe. */
  let breath = 0

  /** What each light goes to, for the colour of a cover: it goes from one to the next, the nearest first. @param {Together} to @param {number} at when it begins, or -1: all at once */
  function turnTo(to, at) {
    const much = Math.min(1, Math.max(light.x, light.y, light.z) / 0.6) // a cover with little colour changes little
    for (const lamp of to.lamps) {
      const { up, keeps = 0, after } = lamp.light
      const colour = restOf(lamp.light).lerp(light.clone().multiplyScalar(up).addScaledVector(restOf(lamp.light), keeps), much)
      // Brown books would make a blue light grey: under the light of the cover they lose some of their own colour.
      const next = { at: at < 0 ? 0 : at + after * 1000, colour, own: 1 - 0.65 * much * (1 - keeps) }
      if (at < 0) {
        lamp.goal.copy(colour)
        lamp.ownGoal = next.own
        lamp.next = null
      } else lamp.next = next
    }
  }
  /** @param {Together} of @param {number} dt @param {boolean} still @param {boolean} breathes @returns {boolean} whether a light is on its way */
  function stepLights(of, dt, still, breathes) {
    const now = performance.now()
    let going = false
    for (const lamp of of.lamps) {
      if (lamp.next && (still || now >= lamp.next.at)) {
        lamp.goal.copy(lamp.next.colour)
        lamp.ownGoal = lamp.next.own
        lamp.next = null
      }
      going ||= lamp.next !== null
      const away = lamp.now.clone().sub(lamp.goal)
      if (away.lengthSq() === 0 && lamp.speed.lengthSq() === 0) continue
      of.stale = true
      const least = Math.max(1, lamp.goal.length()) // of a bright one, what is not seen is more
      if (still || (away.length() < 0.012 * least && lamp.speed.length() < 0.03 * least)) {
        lamp.now.copy(lamp.goal)
        lamp.speed.set(0, 0, 0)
        lamp.own = lamp.ownGoal
        continue
      }
      going = true
      // A spring that does not swing, worked out for the whole step: it neither starts nor stops at once.
      const push = lamp.speed.clone().addScaledVector(away, EASES)
      const left = Math.exp(-EASES * dt)
      lamp.now.copy(lamp.goal).addScaledVector(away.addScaledVector(push, dt), left)
      lamp.speed.addScaledVector(push, -EASES * dt).multiplyScalar(left)
      lamp.own += (lamp.ownGoal - lamp.own) * (1 - left)
    }
    const wanted = breathes && !still ? 1 : 0
    if (breath || wanted) {
      breath = still ? wanted : wanted ? Math.min(1, breath + dt / CALMS) : Math.max(0, breath - dt / CALMS)
      of.stale = true
    }
    return going || (breath > 0 && !wanted)
  }
  /** Adds the lights. @param {Together} of */
  function add(of) {
    const deep = breath * breath * (3 - 2 * breath) * BREATH
    of.lamps.forEach(({ now, own, light: { unit, breathes } }, i) => {
      // Each at its own pace, of seven seconds and more, so that they never go together.
      const slow = breathes ? 1 - deep * (0.5 + 0.5 * Math.sin((performance.now() / 1000 * 2 * Math.PI) / breathes + i * 2.4)) : 1
      of.mixing.uniforms.uTint.value[i].copy(now)
      of.mixing.uniforms.uHow.value[i].set(own, unit, slow)
    })
    const was = renderer.getRenderTarget()
    renderer.setRenderTarget(of.target)
    renderer.render(of.scene, camera)
    renderer.setRenderTarget(was)
    of.stale = false
  }

  /** @param {string} id @param {Cover} cover */
  async function bring(id, cover) {
    asked = id
    bare = ''
    try {
      const whole = await cover()
      const picture = await createImageBitmap(whole, { resizeWidth: SIDE, resizeHeight: SIDE, resizeQuality: 'high' })
      if ('close' in whole) whole.close()
      const g = /** @type {OffscreenCanvasRenderingContext2D} */ (new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true }))
      g.drawImage(picture, 0, 0)
      picture.close()
      lights.set(id, new Vector3(...lightOf(g.getImageData(0, 0, SIDE, SIDE).data)))
      if (lights.size > 60) lights.delete(/** @type {string} */ (lights.keys().next().value))
    } catch {
      // The colours of the one before are not its own: the room goes back to its lamps.
      if (asked === id) bare = id
    }
    wake()
  }
  /** @param {Look} look @param {string} name */
  async function go(look, name) {
    place = name
    try {
      const texture = await pictureOf(name)
      if (place !== name) return
      const { width, height } = /** @type {{ width: number, height: number }} */ (texture.image)
      if (look.lights) {
        const to = togethers.get(look) ?? togetherOf(look.lights, look.range ?? RANGE)
        togethers.set(look, to)
        to.mixing.uniforms.uLights.value = texture
        to.mixing.uniforms.uHigh.value = height / look.lights.length
        to.target.setSize(width, height / look.lights.length)
        to.stale = true
        turnTo(to, -1)
        for (const lamp of to.lamps) Object.assign(lamp, { own: lamp.ownGoal, now: lamp.goal.clone() })
        uniforms.uPicture.value = to.target.texture
      } else uniforms.uPicture.value = texture
      seen = look
      placed = name
    } catch (error) {
      console.error(error) // it stays plain
    }
    wake()
  }

  if (entry.night || entry.day) stage.behind(scene, instead)
  return {
    id: called,
    /** For the tools, which time it. */
    scene,
    /** For the checks: what adds the lights, and to have them added again. */
    adding: () => {
      const of = seen && togethers.get(seen)
      return of && { uniforms: of.mixing.uniforms, again: () => add(of) }
    },
    /** For the tools: the lights, to have each alone. */
    lamps: () => (seen && togethers.get(seen)?.lamps) || [],
    /**
     * Before each picture. @param {{ id: string, cover: Cover | null, travel: number, still: boolean, width: number, height: number, dark?: boolean, near?: boolean, plays?: boolean }} now `near`: one is taken out, with its songs to be read: the room goes down; `travel`: how far the shelf has to go yet, in places; `still`: the person asked for less motion; `plays`: something sounds
     * @param {number} dt @returns {'still' | 'breathes' | 'changes'} whether something changes yet, or only the small lights with the music
     */
    look({ id, cover, travel, still, width, height, dark = false, near = false, plays = false }, dt) {
      const shape = width < height ? 'tall' : 'wide'
      if (byDay !== isLight()) {
        byDay = isLight()
        for (const m of [material, veil]) {
          m.defines = byDay ? { LIGHT: 1 } : {}
          m.needsUpdate = true
        }
      }
      const look = byDay ? entry.day : entry.night
      if (!look) return 'still'
      const wanted = `${look.picture}-${shape}`
      if (wanted !== place) void go(look, wanted)
      const there = placed === wanted
      const of = there ? togethers.get(look) : undefined
      let waits = false
      if (look.lights) {
        if (id !== front) [front, since] = [id, performance.now()]
        const stood = performance.now() - since
        const has = cover ? lights.get(id) ?? (bare === id ? unlit : undefined) : unlit
        if (!has && asked !== id) {
          if (stood > STAYS) void bring(id, /** @type {Cover} */ (cover))
          else waits = true
        }
        // While the shelf runs, the covers it goes past do not light the room: it would blink.
        if (has && has !== light) {
          if (still || (stood > RESTS && Math.abs(travel) < 0.5)) {
            light = has
            if (of) turnTo(of, still ? -1 : performance.now())
          } else waits = true
        }
        lighting = of ? stepLights(of, dt, still, plays) : false
        awaits = !has || waits
        if (of?.stale) add(of)
      }
      const goal = !there || dark ? 0 : near ? 0.5 : 1
      aim = goal
      if (!there) shown = 0
      shown = still ? goal : goal > shown ? Math.min(goal, shown + dt / 0.6) : Math.max(goal, shown - dt / 0.3)
      uniforms.uMuch.value = (byDay ? 1 : MUCH) * shown * (shape === 'tall' ? 1.35 : 1)
      uniforms.uSides.value = shape === 'tall' ? 0.15 : 0.62
      // The piece of the picture that fills the window, a little less than all: it goes a little with the shelf, and comes back.
      const window = width / Math.max(1, height)
      const own = SHAPES[shape]
      // Towards it, and not at once: a key pressed is a shelf that has a place more to go from one picture to the next.
      const leans = still ? 0 : 0.018 * Math.tanh(travel / 3)
      sway += (leans - sway) * (still ? 1 : 1 - Math.exp(-SWAYS * dt))
      if (Math.abs(leans - sway) < 1e-4) sway = leans
      const part = 0.95
      Object.assign(uniforms.uPart.value, { x: part * Math.min(1, window / own), y: part * Math.min(1, own / window), z: sway, w: 0 })
      return waits || lighting || sway !== leans || shown !== goal ? 'changes' : breath > 0 ? 'breathes' : 'still'
    },
    /** For the tools: whether what it shows is what it has to show. */
    settled: () => !lighting && !awaits && shown > 0 && shown === aim && placed === place,
    dispose() {
      stage.behind(null)
      renderer.domElement.removeEventListener('webglcontextrestored', again)
      material.dispose()
      veil.dispose()
      nothing.dispose()
      for (const { mixing, target } of togethers.values()) {
        mixing.dispose()
        target.dispose()
      }
      for (const picture of kept.values()) void picture.then((t) => t.dispose(), () => {})
    }
  }
}
/** @typedef {ReturnType<typeof createBackdrop>} Shown */
