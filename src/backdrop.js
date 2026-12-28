// What is behind the shelf, instead of black: a trial, to choose one. Nothing in the menu turns it on: `?backdrop=art`, `night`,
// `place`, `glow` or `room` (and `room-soft`, `room-strong`) does, or the same word kept as `backdrop`. It is one triangle under the cases, with one look at a small picture
// that was blurred beforehand (tools/backdrops), so there is no blur to work out while the shelf moves; and it asks for pictures only
// while the shelf moves or its own colours change: a still shelf costs nothing, as with black.
import { CREAM, lit } from './theme.js'
import { DataTexture, LinearFilter, Mesh, NoBlending, Scene, ShaderMaterial, SRGBColorSpace, Texture, Vector2, Vector3 } from 'three'

/** Brings the picture of a cover, the one the shelf shows; it fails when there is none. @typedef {() => Promise<Blob | ImageBitmap>} Cover */
/** @typedef {'art' | 'night' | 'place' | 'glow' | 'room-soft' | 'room' | 'room-strong' | 'day'} Backdrop */
export const BACKDROPS = /** @type {const} */ (['art', 'night', 'place', 'glow', 'room-soft', 'room', 'room-strong', 'day'])
/** The light of the cover in the room of `night`, beside the room's own. */
const LIT = { 'room-soft': 0.3, room: 0.6, 'room-strong': 1.05 }
/** Milliseconds a cover has to stay in front before the room turns to it, and how fast it does: in 2.5 seconds it is there. */
const RESTS = 320
const EASES = 3
/** And how fast it goes along with the shelf. */
const SWAYS = 5
/** @param {string | null} [asked] @returns {Backdrop | null} */
export const backdropFor = (asked) => BACKDROPS.find((b) => b === asked) ?? null

/** Pixels on each side of the cover's colours. */
export const SIDE = 32
/** Seconds that one takes to become another. */
const TURNS = 1.3
/** Milliseconds a cover is in front before it is asked for: those that a throw goes past are not. */
const STAYS = 140
const SHAPES = { wide: 16 / 9, tall: 184 / 400 }

const toLight = (/** @type {number} */ v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toPage = (/** @type {number} */ v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
const bright = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** A yellow that goes dark turns olive to the eye: on its way to amber it stays warm. @param {number} r @param {number} g @param {number} b @returns {number} its green */
const amber = (r, g, b) => g * (1 - 0.34 * Math.max(0, Math.min(r, g) - b) / Math.max(r, g, b, 1e-4))

/**
 * The colours of a cover, as a lamp behind it would throw them: spread, and as bright for a white cover as for a black one.
 * @param {ArrayLike<number>} pixels SIDE by SIDE, four numbers each @returns {{ art: Float32Array, left: [number, number, number], right: [number, number, number] }}
 */
export function coloursOf(pixels) {
  const n = SIDE * SIDE
  let now = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) now[i * 3 + c] = toLight(pixels[i * 4 + c] / 255)
  /** What each half says, its strong colours before its greys and blacks. @param {number} from @param {number} to @returns {[number, number, number]} */
  const half = (from, to) => {
    const sum = [0, 0, 0]
    let all = 1e-6
    for (let y = 0; y < SIDE; y++) for (let x = from; x < to; x++) {
      const [r, g, b] = now.subarray((y * SIDE + x) * 3)
      const most = Math.max(r, g, b)
      const w = 0.004 + ((most - Math.min(r, g, b)) * (0.25 + most)) ** 1.6
      sum[0] += r * w; sum[1] += g * w; sum[2] += b * w
      all += w
    }
    const [r, was, b] = sum.map((v) => v / all)
    const g = amber(r, was, b)
    // A grey cover gives a warm light, as paper under a lamp; none is pure colour, which would be neon.
    const l = Math.max(1e-4, bright(r, g, b))
    const grey = 1 - Math.min(1, (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b, 1e-4) / 0.35)
    const warm = [1.25, 0.96, 0.66]
    // Blue is dark to the eye: with as much light as a yellow it would shout.
    const lift = Math.min(1 / l, 1.9 / Math.max(r, g, b, 1e-4))
    return /** @type {[number, number, number]} */ ([r, g, b].map((v, c) => Math.max(0.05, (l + (v - l) * 1.05) * lift) * (1 - grey) + warm[c] * grey))
  }
  const [left, right] = [half(0, SIDE >> 1), half(SIDE >> 1, SIDE)]
  const spread = SIDE / 9.5
  const reach = Math.ceil(spread * 2.6)
  const share = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * spread * spread)))
  const whole = share.reduce((a, b) => a + b)
  for (const [across, down] of [[1, 0], [0, 1]]) {
    const next = new Float32Array(n * 3)
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) for (let k = -reach; k <= reach; k++) {
      const from = (Math.max(0, Math.min(SIDE - 1, y + k * down)) * SIDE + Math.max(0, Math.min(SIDE - 1, x + k * across))) * 3
      const to = (y * SIDE + x) * 3
      for (let c = 0; c < 3; c++) next[to + c] += (now[from + c] * share[k + reach]) / whole
    }
    now = next
  }
  let mean = 0
  for (let i = 0; i < n; i++) mean += bright(now[i * 3], now[i * 3 + 1], now[i * 3 + 2]) / n
  const lift = 0.3 / Math.max(0.03, mean)
  for (let i = 0; i < n; i++) {
    const at = i * 3
    const l = bright(now[at], now[at + 1], now[at + 2])
    for (let c = 0; c < 3; c++) {
      const v = Math.max(0, l + (now[at + c] - l) * 1.3) * lift
      now[at + c] = v / (1 + v * 0.55) // what is brightest gives way first
    }
    now[at + 1] = amber(now[at], now[at + 1], now[at + 2])
  }
  return { art: now, left, right }
}

/**
 * The light that a cover throws on the room of `room`: the strongest of its colours, alone, for all of them together would be mud;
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
  const lift = Math.min(1 / l, 1.9 / Math.max(r, g, b, 1e-4)) // as in coloursOf
  const k = Math.max(0, Math.min(1, (whole / n - 0.012) / 0.05))
  const much = k * k * (3 - 2 * k)
  return /** @type {[number, number, number]} */ ([r, g, b].map((v) => (l + (v - l) * 0.9) * lift * much))
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`
const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uPicture;
uniform vec4 uPart;     // the piece of it that fills the window, and how far it is moved
uniform float uMuch;
uniform float uOver;    // how much of what was there it covers
uniform float uSides;   // how dark it is at the sides: on a telephone what is seen of it is there
#if defined(GLOW) || defined(ROOM)
uniform vec3 uLeft;
uniform vec3 uRight;
#endif
uniform sampler2D uNext;
uniform float uTurn;
void main() {
  vec2 at = (vUv - 0.5) * uPart.xy + 0.5 + uPart.zw;
  vec3 c = texture2D(uPicture, at).rgb;
#ifdef TWO
  c = mix(c, texture2D(uNext, at).rgb, uTurn);
#endif
#ifdef GLOW
  // What the cover lights, in the colours of its two halves, and the lamps that are always on.
  c = c * mix(uLeft, uRight, smoothstep(0.22, 0.78, vUv.x)) + texture2D(uNext, at).rgb * uTurn;
#endif
#ifdef ROOM
  // The room by its own lamps, which nothing changes, and over it what the cover lights.
  c += texture2D(uNext, at).rgb * uLeft;
#endif
#ifdef DAY
  // The same room by day, faint in the air of the page, and gone where the controls are.
  float there = 0.6 * smoothstep(0.02, 0.34, vUv.y) * (1.0 - 0.35 * smoothstep(0.8, 1.0, vUv.y));
  gl_FragColor = vec4(mix(vec3(${lit(CREAM).map((v) => v.toFixed(5)).join(', ')}), mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.12, 0.98, 0.76), c, 0.6) * 1.06, there * uMuch), uOver);
  return;
#endif
  // It goes to black at the edges, and is quieter where the controls are.
  vec2 q = vUv * 2.0 - 1.0;
  float edge = (1.0 - uSides * q.x * q.x * q.x * q.x) * (1.0 - 0.55 * q.y * q.y * q.y * q.y);
  float foot = mix(0.45, 1.0, smoothstep(0.0, 0.3, vUv.y));
  gl_FragColor = vec4(c * (uMuch * edge * foot), uOver);
}`

/** How much of its light each one gives. Chosen looking at white covers and at black ones. */
const MUCH = { art: 0.16, night: 0.4, place: 0.42, glow: 0.46, 'room-soft': 0.4, room: 0.4, 'room-strong': 0.4, day: 1 }

/** The small lamps of `glow`, beside the light of the cover. */
const LAMPS = 0.8

/**
 * @param {{ how: Backdrop, stage: { behind: (scene: Scene | null, instead?: { scene: Scene, much: { value: number } } | null) => void }, full: import('three').BufferGeometry, wake: () => void }} on `full`: a triangle over all the picture; `wake`: asks for pictures while `look` says that something changes
 */
export function createBackdrop({ how, stage, full, wake }) {
  const start = new Uint8Array(SIDE * SIDE * 4).fill(255)
  for (let i = 0; i < start.length; i++) if (i % 4 < 3) start[i] = 0
  const art = new DataTexture(start, SIDE, SIDE)
  art.colorSpace = SRGBColorSpace
  art.minFilter = art.magFilter = LinearFilter
  art.needsUpdate = true
  const uniforms = {
    uPicture: { value: /** @type {Texture} */ (art) }, uNext: { value: /** @type {Texture} */ (art) }, uTurn: { value: 0 },
    uPart: { value: /** @type {any} */ ({ x: 1, y: 1, z: 0, w: 0 }) }, uMuch: { value: 0 }, uOver: { value: 1 }, uSides: { value: 0.62 },
    uLeft: { value: new Vector3() }, uRight: { value: new Vector3() }
  }
  const drawn = /** @type {const} */ ({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms, defines: how === 'day' ? { DAY: 1 } : how === 'glow' ? { GLOW: 1 } : how in LIT ? { ROOM: 1 } : how === 'place' ? { TWO: 1 } : {}, depthTest: false, depthWrite: false })
  const material = new ShaderMaterial({ ...drawn, blending: NoBlending })
  const mesh = new Mesh(full, material)
  mesh.frustumCulled = false
  const scene = new Scene().add(mesh)
  // Over the shelf, when a comic is alone in the hand: the shelf goes into the room, and not into black.
  const much = { value: 1 }
  const veil = new ShaderMaterial({ ...drawn, uniforms: { ...uniforms, uOver: much }, transparent: true })
  const instead = { scene: new Scene().add(Object.assign(new Mesh(full, veil), { frustumCulled: false })), much }

  /** @type {Map<string, Promise<Texture>>} */
  const rooms = new Map()
  const roomOf = (/** @type {string} */ name) => {
    const was = rooms.get(name)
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
    rooms.set(name, made)
    return made
  }

  /** @typedef {ReturnType<typeof coloursOf>} Colours */
  /** @type {Map<string, Colours>} */
  const known = new Map()
  const none = { art: new Float32Array(SIDE * SIDE * 3), left: [0, 0, 0], right: [0, 0, 0] }
  let [from, to] = /** @type {[Colours, Colours]} */ ([none, none])
  let turn = 1
  let front = ''
  let since = 0
  let asked = ''
  let bare = '' // the one in front, when its cover cannot be had
  let shape = /** @type {'wide' | 'tall'} */ ('wide')
  let place = ''
  let placed = ''
  let shown = 0
  let aim = 0
  let sway = 0
  let there = how === 'art'
  const size = new Vector2()
  /** The light of the covers that were read, the one the room goes to, and how fast it goes: it neither starts nor stops at once. @type {Map<string, Vector3>} */
  const lights = new Map()
  const unlit = new Vector3()
  let light = unlit
  let [lighting, awaits] = [false, false]
  const speed = new Vector3()
  const strong = LIT[/** @type {keyof typeof LIT} */ (how)] ?? 0
  /** @param {number} dt @param {boolean} still @returns {boolean} whether it is on its way */
  function stepLight(dt, still) {
    const now = uniforms.uLeft.value
    const away = now.clone().sub(light)
    if (still || (away.length() < 0.012 && speed.length() < 0.03)) {
      now.copy(light)
      speed.set(0, 0, 0)
      return false
    }
    // A spring that does not swing, worked out for the whole step.
    const push = speed.clone().addScaledVector(away, EASES)
    const left = Math.exp(-EASES * dt)
    now.copy(light).addScaledVector(away.addScaledVector(push, dt), left)
    speed.addScaledVector(push, -EASES * dt).multiplyScalar(left)
    return true
  }

  /** What is between the two, on the card: a few thousand numbers, while they change. */
  function mixed() {
    const t = turn * turn * (3 - 2 * turn)
    if (how === 'glow') {
      uniforms.uLeft.value.set(...from.left).lerp(new Vector3(...to.left), t)
      uniforms.uRight.value.set(...from.right).lerp(new Vector3(...to.right), t)
      return
    }
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const [at, into] = [(y * SIDE + x) * 3, ((SIDE - 1 - y) * SIDE + x) * 4]
      for (let c = 0; c < 3; c++) start[into + c] = Math.min(255, Math.round(255 * toPage(from.art[at + c] + (to.art[at + c] - from.art[at + c]) * t)))
    }
    art.needsUpdate = true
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
      const { data } = g.getImageData(0, 0, SIDE, SIDE)
      if (strong) lights.set(id, new Vector3(...lightOf(data)).multiplyScalar(strong))
      else known.set(id, coloursOf(data))
      for (const kept of [lights, known]) if (kept.size > 60) kept.delete(/** @type {string} */ (kept.keys().next().value))
      wake()
    } catch {
      // The colours of the one before are not its own: the room goes back to its lamps.
      if (asked === id) bare = id
      wake()
    }
  }
  async function go(/** @type {string} */ name) {
    place = name
    try {
      const texture = await roomOf(`${name}-${shape}`)
      if (place !== name) return
      if (strong) {
        const lit = await roomOf(`${name}-cover-${shape}`)
        if (place !== name) return
        uniforms.uPicture.value = texture
        uniforms.uNext.value = lit
      } else if (how === 'glow') {
        const lamps = await roomOf(`${name}-lamps-${shape}`)
        if (place !== name) return
        uniforms.uPicture.value = texture
        uniforms.uNext.value = lamps
        uniforms.uTurn.value = LAMPS
      } else if (!there || how !== 'place') uniforms.uPicture.value = uniforms.uNext.value = texture
      else {
        uniforms.uPicture.value = uniforms.uTurn.value > 0.5 ? uniforms.uNext.value : uniforms.uPicture.value
        uniforms.uNext.value = texture
        uniforms.uTurn.value = 0
      }
      placed = name
      there = true
      wake()
    } catch (error) {
      console.error(error) // it stays black
    }
  }

  stage.behind(scene, instead)
  return {
    how,
    /** For the tools, which time it. */
    scene,
    /**
     * Before each picture. @param {{ id: string, cover: Cover | null, kind: 'music' | 'comics' | 'books', travel: number, still: boolean, width: number, height: number, dark?: boolean, near?: boolean }} now `near`: one is taken out, with its songs to be read: the room goes down; `travel`: how far the shelf has to go yet, in places; `still`: the person asked for less motion
     * @param {number} dt @returns {boolean} whether something changes yet
     */
    look({ id, cover, kind, travel, still, width, height, dark = false, near = false }, dt) {
      const upright = width < height ? 'tall' : 'wide'
      if (upright !== shape) {
        shape = upright
        place = ''
      }
      const wanted = how === 'day' ? 'day' : how === 'night' || strong ? 'night' : how === 'glow' ? 'wall' : how === 'place' ? { music: 'records', comics: 'comics', books: 'library' }[kind] : ''
      if (wanted && wanted !== place) void go(wanted)
      let waits = false
      if (strong) {
        if (id !== front) [front, since] = [id, performance.now()]
        const stood = performance.now() - since
        const has = cover ? lights.get(id) ?? (bare === id ? unlit : undefined) : unlit
        if (!has && asked !== id) {
          if (stood > STAYS) void bring(id, /** @type {Cover} */ (cover))
          else waits = true
        }
        // While the shelf runs, the covers it goes past do not light the room: it would blink.
        if (has && has !== light) {
          if (still || (stood > RESTS && Math.abs(travel) < 0.5)) light = has
          else waits = true
        }
        lighting = stepLight(dt, still)
        awaits = !has || waits
      }
      if (how === 'art' || how === 'glow') {
        if (id !== front) [front, since] = [id, performance.now()]
        const has = known.get(front)
        if (has && has !== to) {
          // From what is seen now, wherever it was.
          if (turn < 1) {
            const t = turn * turn * (3 - 2 * turn)
            const between = (/** @type {ArrayLike<number>} */ a, /** @type {ArrayLike<number>} */ b) => Array.from(a, (v, i) => v + (b[i] - v) * t)
            from = { art: Float32Array.from(between(from.art, to.art)), left: /** @type {any} */ (between(from.left, to.left)), right: /** @type {any} */ (between(from.right, to.right)) }
          } else from = to
          to = has
          turn = 0
        } else if (!has && cover && asked !== front) {
          if (performance.now() - since > STAYS) void bring(front, cover)
          else waits = true
        }
        if (turn < 1) {
          turn = still ? 1 : Math.min(1, turn + dt / TURNS)
          mixed()
        }
      }
      if (how === 'place' && uniforms.uNext.value !== uniforms.uPicture.value) uniforms.uTurn.value = still ? 1 : Math.min(1, uniforms.uTurn.value + dt / TURNS)
      const goal = !there || dark ? 0 : near ? 0.5 : 1
      aim = goal
      shown = still ? goal : goal > shown ? Math.min(goal, shown + dt / 0.6) : Math.max(goal, shown - dt / 0.3)
      uniforms.uMuch.value = MUCH[how] * shown * (shape === 'tall' && how !== 'art' ? 1.35 : 1)
      uniforms.uSides.value = shape === 'tall' ? 0.15 : 0.62
      // The piece of the picture that fills the window, a little less than all: it goes a little with the shelf, and comes back.
      size.set(width, height)
      const window = width / Math.max(1, height)
      const own = how === 'art' ? window : SHAPES[shape]
      // Towards it, and not at once: a key pressed is a shelf that has a place more to go from one picture to the next.
      const leans = still ? 0 : 0.018 * Math.tanh(travel / 3)
      sway += (leans - sway) * (still ? 1 : 1 - Math.exp(-SWAYS * dt))
      if (Math.abs(leans - sway) < 1e-4) sway = leans
      const part = 0.95
      Object.assign(uniforms.uPart.value, { x: part * Math.min(1, window / own), y: part * Math.min(1, own / window), z: sway, w: 0 })
      return waits || lighting || sway !== leans || turn < 1 || shown !== goal || (how === 'place' && uniforms.uNext.value !== uniforms.uPicture.value && uniforms.uTurn.value < 1)
    },
    /** For the tools: whether what it shows is what it has to show. */
    settled: () => !lighting && !awaits && shown > 0 && shown === aim && turn === 1 && (how === 'art' || placed === place) && (how === 'art' || how === 'glow' ? to !== none : true) && (how !== 'place' || uniforms.uNext.value === uniforms.uPicture.value || uniforms.uTurn.value === 1),
    dispose() {
      stage.behind(null)
      material.dispose()
      veil.dispose()
      art.dispose()
      for (const room of rooms.values()) void room.then((t) => t.dispose(), () => {})
    }
  }
}
/** @typedef {ReturnType<typeof createBackdrop>} Shown */
