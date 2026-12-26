// What a volume is made of: coated card for its cover, glossy or soft, uncoated paper for its pages, and steel for the
// staples. They are lit by the room the CDs' cases stand in, so both catch the same lights as they move.
//
// Each has two ways. FINE is for what is looked at from near, and for a PC: the crease, the waves of the card and its grain
// bend the light. Without it, for a telephone's shelf, the same lights are read once and there is nothing smaller than a pixel.
import { DataTexture, DoubleSide, FrontSide, LinearFilter, LinearMipmapLinearFilter, NormalBlending, RepeatWrapping, ShaderMaterial } from 'three'
import { seeded } from '../art.js'

const VERTEX = /* glsl */ `
attribute float aBend;   // from the spine, 0, to the free edge, 1
uniform float uFlex;     // how much the cover bows as it swings
uniform float uFlatten;  // how flat a comic's curve lies once open
uniform float uOpenSign;
varying vec3 vNormalWorld;
varying vec3 vAcross;    // away from the spine, along the cover
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vLocal;
varying float vBend;
void main() {
  vUv = uv;
  vBend = aBend;
  vec3 pos = position;
  vec3 nor = normal;
  if (uFlatten > 0.001) pos.z = mix(pos.z, sign(pos.z) * min(abs(pos.z), 0.14), uFlatten * 0.85);
  if (abs(uFlex) > 0.0005 && aBend > 0.001) {
    pos.z -= sin(aBend * 3.14159265) * uFlex * 1.15;
    nor = normalize(nor + vec3(uOpenSign * cos(aBend * 3.14159265) * 3.14159265 * uFlex * 0.085, 0.0, 0.0));
  }
  vLocal = pos;
  vec4 world = modelMatrix * vec4(pos, 1.0);
  vWorld = world.xyz;
  mat3 turns = mat3(modelMatrix);
  // On the shelf what is thin is drawn thicker: what it faces does not change as much as its shape.
  vNormalWorld = normalize(turns * (nor / vec3(dot(turns[0], turns[0]), dot(turns[1], turns[1]), dot(turns[2], turns[2]))));
  vAcross = normalize(turns * vec3(uOpenSign < 0.0 ? 1.0 : -1.0, 0.0, 0.0));
  gl_Position = projectionMatrix * viewMatrix * world;
}`

const COMMON = /* glsl */ `
precision highp float;
uniform samplerCube uRoom;
varying vec3 vNormalWorld;
varying vec3 vAcross;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vLocal;
varying float vBend;
// The room's panels and its lamps, as in ROOM, seen in something so rough.
vec2 lights(vec3 d, float wide) { return textureLod(uRoom, d, log2(wide * 100.0 + 1.0)).rg; }
float room(vec3 d, float wide) { return lights(d, wide).r; }
// What reaches a sheet from the room, whichever way it faces: more from above and in front, and never nothing.
float falls(vec3 n) {
  return 0.40 + 0.60 * max(dot(n, vec3(-0.335, 0.492, 0.803)), 0.0) + 0.20 * max(dot(n, vec3(0.590, -0.203, 0.781)), 0.0);
}`

/** @type {DataTexture | null} */
let fibres = null
/** How the grain of the card leans, sideways and up: one for all. */
export function grain() {
  if (fibres) return fibres
  const n = 128
  const chance = seeded('grain')
  const data = new Uint8Array(n * n * 4)
  const high = Array.from({ length: n * n }, chance)
  const at = (/** @type {number} */ x, /** @type {number} */ y) => high[((y + n) % n) * n + ((x + n) % n)]
  // Each point as those around it, or it would be sand and not paper.
  const soft = high.map((_, i) => [-1, 0, 1].reduce((sum, y) => sum + [-1, 0, 1].reduce((s, x) => s + at((i % n) + x, Math.floor(i / n) + y), 0), 0) / 9)
  for (let i = 0; i < n * n; i++) {
    const [x, y] = [i % n, Math.floor(i / n)]
    const [right, up] = [soft[y * n + ((x + 1) % n)], soft[((y + 1) % n) * n + x]]
    data.set([128 + (right - soft[i]) * 420, 128 + (up - soft[i]) * 420, 255 * soft[i], 255].map((v) => Math.max(0, Math.min(255, Math.round(v)))), i * 4)
  }
  fibres = new DataTexture(data, n, n)
  Object.assign(fibres, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, needsUpdate: true })
  return fibres
}

/**
 * Coated card. `gloss`: from soft matt, 0, to a glossy comic, 1; `creased`: how deep the fold beside the spine is, 0 without one.
 * @param {{
 *   room: import('three').Texture, map: import('three').Texture, gloss: number, size?: [number, number], creased?: number,
 *   sheen?: number, openSign?: number, doubleSided?: boolean, fine?: boolean, grain?: import('three').Texture | null, rounded?: boolean, wearMap?: import('three').Texture | null
 * }} how `size`: its width and height in centimetres; `rounded`: it is a spine, which is darker where it turns away
 */
export function createCoverMaterial({ room, map, gloss, size = [1, 1], creased = 0, sheen = 1, openSign = -1, doubleSided = false, fine = true, grain = null, rounded = false, wearMap = null }) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMMON + /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uGrain;
uniform sampler2D uVolumeWearMap;
uniform float uVolumeWear;
uniform vec2 uSize;
uniform float uGloss;
uniform float uSheen;
uniform float uCreased;
uniform float uFlatness;
uniform float uFocus;
void main() {
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 ink = texture2D(uMap, vUv).rgb;
  if (uVolumeWear > 0.0) {
    vec4 mark = texture2D(uVolumeWearMap, vUv);
    ink = mix(ink, mark.rgb, mark.a * uVolumeWear);
  }
  float from = vBend * uSize.x;                                   // centimetres from the spine
  float lit = 0.94;                                               // white card is not as white as the light on it
#ifdef FINE
  // The fold that lets the cover open: a score with a side that looks at the light and one that does not.
  float d = (from - 0.58) / 0.085;
  float fold = exp(-d * d) * uCreased;
  n += vAcross * d * fold * 0.62;
  lit -= 0.20 * fold;
  // By it the card swells a little, and nowhere is it as flat as glass: what it mirrors bends.
  vec2 w = vLocal.xy;
  float still = 1.0 - uFlatness;
  n += vAcross * (0.030 * exp(-from * 0.9) * uCreased + 0.010 * sin(w.y * 0.31 + w.x * 0.17 + 1.3) + 0.006 * sin(w.y * 0.83 - w.x * 0.52)) * still;
  n.y += (0.008 * sin(w.x * 0.45 + w.y * 0.21) + 0.005 * sin(w.x * 1.07 - w.y * 0.37 + 2.0)) * still;
  vec2 fibre = texture2D(uGrain, w * 0.42).rg - 0.5;
  n += vec3(fibre * mix(0.085, 0.012, uGloss), 0.0);
  n = normalize(n);
  // The card is cut: along its edges its white core is seen.
  vec2 rim = min(vUv, 1.0 - vUv) * uSize;
#else
  if (uCreased > 0.0) lit -= 0.16 * smoothstep(0.14, 0.0, abs(from - 0.58));
#endif
#ifdef ROUNDED
  float side = abs(vUv.x - 0.5) * 2.0;
  lit -= 0.24 * side * side * side;
#endif
  float facing = clamp(dot(n, v), 0.0, 1.0);
  vec3 r = reflect(-v, n);
  float slant = pow(1.0 - facing, 4.0);
  float wide = mix(0.30, 0.035, uGloss);
  vec2 seen = lights(r, wide);
  float light = (seen.r * mix(0.075, 0.17, uGloss) + seen.g * mix(0.03, 0.12, uGloss)) * (1.0 + 3.0 * slant);
#ifdef FINE
  light += room(r, wide + 0.22) * mix(0.060, 0.045, uGloss) * (1.0 + 2.5 * slant); // the varnish lets some of it spread
  // Two tall windows behind whoever holds it, one at each side: turned a little, their edge slides over the card. Seen straight on there is none.
  float round = atan(r.x, max(r.z, 0.0001)) + 0.8 * r.y;
  float pane = (abs(round) - 0.72) / mix(0.20, 0.052, uGloss);
  float beside = (abs(round) - 0.86) / mix(0.20, 0.028, uGloss);
  light += (exp(-pane * pane * pane * pane) + 0.6 * exp(-beside * beside * beside * beside)) * step(0.0, r.z) * mix(0.085, 0.175, uGloss);
#endif
  light *= uSheen * (1.0 - 0.85 * uFlatness);
  light = 0.42 * (1.0 - exp(-light / 0.42)); // however bright, what is printed is seen through it
  vec3 col = ink * falls(n) * lit * (1.0 + 0.4 * uFocus) * (1.0 - 0.35 * light) + vec3(1.0, 0.985, 0.955) * light;
#ifdef FINE
  col = mix(col, vec3(0.80, 0.77, 0.71) * falls(n), 0.42 * (1.0 - smoothstep(0.012, 0.045, min(rim.x, rim.y))) * step(0.0001, uCreased));
#endif
  gl_FragColor = vec4(col, 1.0);
}`,
    defines: { ...(fine ? { FINE: 1 } : {}), ...(rounded ? { ROUNDED: 1 } : {}) },
    uniforms: {
      uVolumeWearMap: { value: wearMap }, uVolumeWear: { value: 0 }, uRoom: { value: room }, uMap: { value: map }, uGrain: { value: grain }, uSize: { value: size }, uGloss: { value: gloss }, uSheen: { value: sheen }, uCreased: { value: creased },
      uFlex: { value: 0 }, uFlatten: { value: 0 }, uFlatness: { value: 0 }, uFocus: { value: 0 }, uOpenSign: { value: openSign }
    },
    side: doubleSided ? DoubleSide : FrontSide
  })
}

/**
 * Uncoated paper: the block of the pages, seen by its edges, and the pages and inner covers seen flat. It does not shine.
 * @param {{ room: import('three').Texture, map: import('three').Texture, gutterSide?: number, openSign?: number, block?: [number, number, number] | null, fine?: boolean }} how
 *   `gutterSide`: at which side of the picture the spine is, -1, 1, or 0 for none; `block`: half the width, height and thickness of the pages
 */
export function createPaperMaterial({ room, map, gutterSide = 0, openSign = -1, block = null, fine = true }) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMMON + /* glsl */ `
uniform sampler2D uMap;
uniform float uGutterSide;
uniform float uFlatness;
uniform vec3 uBlock;
void main() {
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 col = texture2D(uMap, vUv).rgb;
#ifdef BLOCK
  // The covers stand out over the pages: beside them, and down by the spine, the light does not reach.
  float under = uBlock.z - abs(vLocal.z);
  float lit = 1.0 - 0.62 * exp(-under * 13.0) - 0.16 * exp(-under * 3.2);
#ifdef FINE
  // No two sheets end at the same place, so each catches the light its own way.
  float sheet = col.g - 0.78;
  n = normalize(n + vec3(0.0, 0.0, 1.0) * sheet * 0.9);
#endif
  col *= lit * (falls(n) * 0.92 + 0.10);
#else
  float gutter = 1.0;
  if (abs(uGutterSide) > 0.5) gutter = 1.0 - 0.34 * exp(-(uGutterSide < 0.0 ? vUv.x : 1.0 - vUv.x) * 16.0) * (1.0 - 0.6 * uFlatness);
  col *= mix(falls(n), 1.0, uFlatness * 0.7) * gutter;
#endif
  gl_FragColor = vec4(col, 1.0);
}`,
    defines: { ...(fine ? { FINE: 1 } : {}), ...(block ? { BLOCK: 1 } : {}) },
    uniforms: {
      uRoom: { value: room }, uMap: { value: map }, uGutterSide: { value: gutterSide }, uFlatness: { value: 0 }, uBlock: { value: block ?? [1, 1, 1] },
      uFlex: { value: 0 }, uFlatten: { value: 0 }, uOpenSign: { value: openSign }
    },
    side: FrontSide
  })
}

/** The wire of a comic's two staples. @param {import('three').Texture} room */
export function createStapleMaterial(room) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMMON + /* glsl */ `
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 r = reflect(-v, n);
  gl_FragColor = vec4(vec3(0.20, 0.205, 0.215) * falls(n) + vec3(0.93, 0.96, 1.0) * (room(r, 0.09) * 0.22 + room(r, 0.4) * 0.12), 1.0);
}`,
    uniforms: { uRoom: { value: room }, uFlex: { value: 0 }, uFlatten: { value: 0 }, uOpenSign: { value: -1 } },
    side: FrontSide
  })
}

/** The shadow a volume leaves on what is right behind it: dark by its edge, and nothing a little farther. One for all: it has nothing of its own. */
export function createShadowMaterial() {
  return new ShaderMaterial({
    vertexShader: /* glsl */ `
attribute float dark;
varying float vDark;
void main() { vDark = dark; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
varying float vDark;
void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.62 * vDark * vDark); }`,
    side: DoubleSide, transparent: true, blending: NormalBlending, depthWrite: false
  })
}
