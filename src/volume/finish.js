// A study for the version after 0.5.2, off unless it is asked for with `?finish=`: what a cover is finished with, matt, cloth or
// matt with varnish on its drawing, and a comic with its own three. Without it nothing here is used.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'
import { seeded } from '../art.js'

/** `matte`, `cloth` and `spot`. @typedef {'matte' | 'cloth' | 'spot'} Finish */
export const FINISHES = /** @type {const} */ (['matte', 'cloth', 'spot'])
/** @param {unknown} said @returns {Finish | null} */
export const finishFrom = (said) => FINISHES.find((f) => f === said) ?? null

/**
 * What each is made of. `tooth`: how deep its grain is; `weave`: how much of it is thread; `sheen`: the broad light that comes as
 * it is turned; `coat`: how much of it is under a clear glossy layer; `drawn`: the same, only where something is drawn; `wavy`: how much thin card gives.
 * @typedef {{ tooth: number, weave: number, sheen: number, coat: number, drawn: number, wavy: number }} Made
 */
/** @type {Record<Finish, Record<import('./metrics.js').Kind, Made>>} */
const MADE = {
  matte: { // laminated matt; a comic is of coated card, with a soft sheen
    book: { tooth: 0.10, weave: 0, sheen: 1, coat: 0, drawn: 0, wavy: 0.3 },
    manga: { tooth: 0.06, weave: 0, sheen: 1.3, coat: 0, drawn: 0, wavy: 0.4 },
    comic: { tooth: 0.02, weave: 0, sheen: 2, coat: 0.34, drawn: 0, wavy: 1 }
  },
  cloth: { // boards in cloth; a manga in a jacket of laid paper, and a comic of bare card
    book: { tooth: 0.05, weave: 1, sheen: 0.7, coat: 0, drawn: 0, wavy: 0 },
    manga: { tooth: 0.2, weave: 0, sheen: 0.35, coat: 0, drawn: 0, wavy: 0.3 },
    comic: { tooth: 0.22, weave: 0, sheen: 0.35, coat: 0, drawn: 0, wavy: 0.8 }
  },
  spot: { // matt, with varnish on what is drawn; a comic is glossy all over
    book: { tooth: 0.10, weave: 0, sheen: 0.8, coat: 0, drawn: 1, wavy: 0.2 },
    manga: { tooth: 0.06, weave: 0, sheen: 1, coat: 0, drawn: 1, wavy: 0.3 },
    comic: { tooth: 0, weave: 0, sheen: 1, coat: 0.95, drawn: 0, wavy: 1 }
  }
}
/** @param {Finish} finish @param {import('./metrics.js').Kind} kind */
export const madeOf = (finish, kind) => MADE[finish][kind]

/** @type {DataTexture | null} */
let surface = null
/**
 * One small picture for every surface there is: how the grain leans, sideways and up, how high it is, and how high the threads of
 * a cloth are. 256 by 256, six centimetres of it.
 */
export function surfaceOf() {
  if (surface) return surface
  const n = 256
  const chance = seeded('surface')
  /** Smooth noise that repeats, of so many bumps across. @param {number} across */
  const bumps = (across) => {
    const high = Array.from({ length: across * across }, chance)
    return (/** @type {number} */ x, /** @type {number} */ y) => {
      const [u, v] = [(x / n) * across, (y / n) * across]
      const [i, j] = [Math.floor(u), Math.floor(v)]
      const [s, t] = [u - i, v - j].map((k) => k * k * (3 - 2 * k))
      const at = (/** @type {number} */ a, /** @type {number} */ b) => high[(b % across) * across + (a % across)]
      return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t
    }
  }
  // Grain of several sizes: with only the smallest, a cover seen whole would be as smooth as with none.
  const grains = /** @type {const} */ ([[32, 0.10], [64, 0.24], [128, 0.40], [256, 0.26]]).map(([across, much]) => ({ at: bumps(across), much }))
  const heights = new Float32Array(n * n)
  for (let i = 0; i < n * n; i++) heights[i] = grains.reduce((sum, { at, much }) => sum + at(i % n, Math.floor(i / n)) * much, 0)
  // Sixty-four threads each way: over and under, and none as thick as the one beside it.
  const threads = 64
  const [warp, weft] = [0, 1].map(() => Array.from({ length: threads }, () => 0.72 + chance() * 0.28))
  const slub = bumps(24)
  const woven = new Float32Array(n * n)
  let sum = 0
  for (let i = 0; i < n * n; i++) {
    const [x, y] = [i % n, Math.floor(i / n)]
    const [u, v] = [(x / n) * threads, (y / n) * threads]
    const [a, b] = [Math.floor(u), Math.floor(v)]
    const round = (/** @type {number} */ k) => Math.sqrt(Math.max(0, 1 - (2 * (k - Math.floor(k)) - 1) ** 2))
    const over = (a + b) % 2 === 0
    const up = round(u) * warp[a] * (over ? 1 : 0.62)
    const along = round(v) * weft[b] * (over ? 0.62 : 1)
    woven[i] = Math.max(up, along) * (0.84 + 0.32 * slub(x, y))
    sum += woven[i]
  }
  const mean = sum / (n * n)
  const data = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    const [x, y] = [i % n, Math.floor(i / n)]
    const slope = [heights[y * n + ((x + 1) % n)] - heights[i], heights[((y + 1) % n) * n + x] - heights[i]]
    data.set([128 + slope[0] * 900, 128 + slope[1] * 900, 128 + (heights[i] - 0.5) * 420, 128 + (woven[i] - mean) * 190].map((v) => Math.max(0, Math.min(255, Math.round(v)))), i * 4)
  }
  surface = new DataTexture(data, n, n)
  Object.assign(surface, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true })
  return surface
}

/** What the cover's own program is given for it. */
export const FINISH_HEAD = /* glsl */ `
uniform vec4 uMade;      // tooth, weave, sheen, coat
uniform vec4 uMade2;     // drawn, wavy, whether it is of boards, whether it is stapled
// The last pass rolls what is brighter than three quarters off, so nothing goes past white. Printed colour is given what that
// takes, up to a white that still has room for a light on it.
vec3 kept(vec3 c) {
  c = min(c, vec3(0.93));
  return mix(c, 0.75 - log(max(1.0 - (c - 0.75) * 4.0, 0.05)) / 2.2, step(0.75, c));
}
// Where something is drawn on the ground of the cover: what is not as its upper corners are.
float drawnAt(vec3 ink, vec3 around) { return smoothstep(0.07, 0.17, dot(abs(sqrt(ink) - sqrt(around)), vec3(0.4))); }
`
/** From the colour of its ink to what is seen of the cover. */
export const FINISH_BODY = /* glsl */ `
  float tooth = uMade.x, weave = uMade.y, board = uMade2.z;
#ifdef ROUNDED
  vec2 cm = vLocal.zy;
#else
  vec2 cm = vLocal.xy;
#endif
  float coat = uMade.w;
  float thread = 0.0, relief = 0.0;
#ifdef DRAWN
  // The varnish goes on the drawing: it is told from the ground by the picture itself, so no other is needed.
  float blur = log2(float(textureSize(uMap, 0).x)) - 4.0;
  vec3 around = mix(textureLod(uMap, vec2(0.06, 0.95), blur).rgb, textureLod(uMap, vec2(0.94, 0.95), blur).rgb, uvTex.x);
  float varnish = drawnAt(ink, around);
  coat = max(coat, varnish * uMade2.x);
  tooth *= 1.0 - 0.85 * varnish; // it fills the grain
#ifdef FINE
  // It stands out from the page, as thick as a hair.
  relief = (varnish - drawnAt(texture2D(uMap, clamp(uvTex + vec2(-0.045, 0.038) / uSize, 0.0, 1.0)).rgb, around)) * 0.7;
#endif
#endif
#ifdef FINE
  vec4 skin = texture2D(uGrain, cm / 6.0);
  n += (vAcross * (skin.r - 0.5) + vUp * (skin.g - 0.5)) * tooth * 2.0;
  // Thin card is never flat: it is what makes a light run along a comic.
  n += (vAcross * (0.020 * sin(cm.y * 0.31 + cm.x * 0.17 + 1.3) + 0.012 * sin(cm.y * 0.83 - cm.x * 0.52)) + vUp * (0.016 * sin(cm.x * 0.45 + cm.y * 0.21))) * still * uMade2.y;
#ifdef WOVEN
  thread = skin.a - 0.5;
  // The side of each thread that looks at the lamp, up and to the left.
  float fine_ = 1.0 - smoothstep(0.035, 0.085, max(fwidth(cm.x), fwidth(cm.y)));
  relief = (skin.a - texture2D(uGrain, (cm + vec2(-0.036, 0.030)) / 6.0).a) * fine_;
  thread *= 0.4 + 0.6 * fine_;
#endif
#endif
#ifndef ROUNDED
  if (uCreased > 0.0) {
    // Boards turn on a wide groove in the cloth; card, on a scored line.
    float at = mix(0.56, 0.80, board), half_ = max(mix(0.085, 0.24, board), fwidth(from) * 1.2);
    float t = (from - at) / half_;
    float groove = exp(-t * t) * uCreased;
    n -= vUp * dot(n, vUp) * exp(-t * t * 0.05) * uCreased * 0.8;
    n += vAcross * t * groove * mix(0.75, 0.62, board);
    lit *= 1.0 - mix(0.30, 0.20, board) * groove;
  } else {
    // A stapled one is folded: beside the fold it rounds off, and at each staple the wire pulls it in.
    n -= vAcross * 0.34 * exp(-from * 3.4) * still;
#ifdef FINE
    vec2 wire = vec2(from * 1.6, abs(abs(cm.y) - uSize.y * 0.255) - 0.55);
    wire.y = max(wire.y, 0.0);
    float pull = exp(-dot(wire, wire) * 5.0) * still;
    n += vec3(vAcross * 0.30 - vUp * sign(cm.y) * 0.10) * pull;
    lit *= 1.0 - 0.13 * pull;
#endif
  }
#endif
  n = normalize(n);
#ifdef ROUNDED
  float side = abs(uvTex.x - 0.5) * 2.0;
  lit *= 1.0 - 0.16 * side * side * side;
  vec3 off = vUp * (uvTex.y - 0.5) * uSize.y;
#else
  vec3 off = vAcross * (bend - 0.5) * uSize.x + vUp * (uvTex.y - 0.5) * uSize.y;
#endif
  vec3 toLamp = vec3(-20.0, 15.0, 34.0) - off;
  vec3 L = normalize(toLamp), L2 = normalize(vec3(26.0, 9.0, 30.0) - off);
  // One is the light on a cover that is looked at from the front: there the ink is as it was printed. A little of the lamp's nearness is left.
  float near = clamp(42.5 / length(toLamp), 0.92, 1.08);
  float light = (0.25 + 0.66 * max(dot(n, L), 0.0) * near + 0.20 * max(dot(n, L2), 0.0)) * 1.085 * lit;
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float glance = pow(1.0 - facing, 3.0);
  // Threads have more light on top and less between, and as much as before in all.
  vec3 shown = ink * light * (1.0 + weave * (thread * 0.50 + relief * 0.62)) * (1.0 + (1.0 - weave) * relief * 0.5);
  // The broad light of a matt cover comes as it is turned to the lamp, and hardly lies on it from the front.
  vec3 H = normalize(L + v), H2 = normalize(L2 + v);
  float ndh = max(dot(n, H), 0.0), ndh2 = max(dot(n, H2), 0.0);
  float broad = max(pow(ndh, 16.0) - 0.40, 0.0) * 0.080 + max(pow(ndh2, 16.0) - 0.40, 0.0) * 0.034;
  vec3 shine = vec3(1.0, 0.985, 0.955) * (broad + glance * 0.045) * uMade.z;
  // Fibre that stands on end catches what comes from the side, in the colour it is dyed.
  shown += (ink * 0.35 + 0.012) * glance * weave;
  if (coat > 0.003) {
    vec3 r = reflect(-v, normalize(mix(n, normalize(vNormalWorld) * (gl_FrontFacing ? 1.0 : -1.0), 0.5)));
    vec2 seen = lights(r, mix(0.22, 0.05, coat));
    float fresnel = 0.045 + 0.955 * pow(1.0 - facing, 4.0);
    float crisp = pow(ndh, 90.0) * 0.36 + pow(ndh2, 90.0) * 0.16;
    float glass = (seen.r * 0.12 + seen.g * 0.08) * (0.35 + 2.4 * fresnel) + crisp * 0.6;
#ifndef ROUNDED
    // The long window of the room, that runs along what is glossy as it is turned: narrow on varnish, and soft on satin card.
    float across = abs(atan(r.x, max(r.z, 0.0001)) + 0.72 * r.y + (bend - 0.5) * 0.34 + (uvTex.y - 0.5) * 0.24) - 0.64;
    across /= mix(0.24, 0.10, coat);
    glass += exp(-across * across) * smoothstep(0.0, 0.14, r.z) * mix(0.20, 0.17, coat);
#endif
    shine += vec3(1.0, 0.985, 0.955) * 0.40 * (1.0 - exp(-glass / 0.40)) * coat;
  }
  float quiet = 1.0 - 0.85 * uFlatness;
  shine *= quiet;
#ifndef ROUNDED
  if (still > 0.01) {
    // Its edge: cloth goes round a board, and card shows a hair of its paper where it was cut.
    vec2 pxCm = max(fwidth(vUv) * uSize, vec2(0.01));
    float dFore = (1.0 - bend) * uSize.x, dTB = min(uvTex.y, 1.0 - uvTex.y) * uSize.y;
    float wide_ = max(mix(0.045, 0.16, board), min(pxCm.x, pxCm.y) * 1.1);
    float edge = (1.0 - smoothstep(wide_ * 0.15, wide_ * 1.3, min(dFore, dTB))) * still;
    vec3 outward = dFore < dTB ? vAcross : vUp * (uvTex.y > 0.5 ? 1.0 : -1.0);
    float turned = 0.30 + 0.95 * max(dot(normalize(n * 0.6 + outward * 0.8), L), 0.0);
    shown = mix(shown, mix(mix(ink, vec3(0.84, 0.81, 0.75), 0.22), ink, board) * turned, edge * mix(0.5, 0.75, board));
  }
#endif
  vec3 col = kept(shown * (1.0 + 0.4 * uFocus)) + shine;
`
