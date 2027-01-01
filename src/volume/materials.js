// What a volume is made of: matt board for the cover of a book, bare paper for that of a comic, uncoated paper for its pages,
// and steel for the staples. All but the steel are lit as in a bright room with no lamp in it: soft, the same all over, and
// only as much darker where they turn away as it takes to tell their shape. So each colour is the one its picture has.
//
// Each has two ways. FINE is for what is looked at from near, and for a PC: the grain is seen, and the wave of thin card.
// Without it, for a telephone's shelf, there is nothing smaller than a pixel.
import { DataTexture, DoubleSide, FrontSide, LinearFilter, LinearMipmapLinearFilter, NormalBlending, RepeatWrapping, ShaderMaterial, Vector2, Vector4 } from 'three'
import { seeded } from '../art.js'
import { isLight, lit, NIGHT, onTheme, SEAM } from '../theme.js'
import { FOLD } from './geometry.js'
import { BOW } from './soft.js'

/** 1 by night and 0 by day. One for all the covers. */
const night = { value: isLight() ? 0 : 1 }
onTheme((light) => { night.value = light ? 0 : 1 })
const rgb = (/** @type {string} */ css) => `vec3(${lit(css).map((v) => v.toFixed(4)).join(', ')})`

const VERTEX = /* glsl */ `
attribute float aBend;   // from the spine, 0, to the free edge, 1; from 2 on, the card's cut edge, and from 4 on, its inner side
attribute vec3 aPad;     // outward local boundary direction for analytical edge AA when MSAA is off
uniform float uFlex;     // how much the cover bows as it swings
uniform float uFlatten;  // how flat a comic's curve lies once open
uniform float uOpenSign;
uniform vec2 uSize;      // face width and height in centimetres
uniform vec2 uScreen;    // framebuffer pixels
uniform float uSoftPad;  // outward edge expansion in pixels (0 when hardware MSAA is active)
uniform float uAlone;    // whether a cover is seen without its spine, and ends at its hinge
uniform vec4 uPress;     // on the shelf a comic's sheets are flat between the others: how much of their bow goes, where the spine is, and one over the width, away from it, and over the height
uniform vec2 uSquare;    // and how much its fold is as thick as the rest, for its name; from the middle of the volume, how far in front this piece begins
#ifdef BLOCK
uniform vec3 uBlock;     // half extents of the page block in centimetres
#endif
varying vec3 vNormalWorld;
varying vec3 vAcross;    // away from the spine, along the cover
varying vec3 vUp;        // along the cover height
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vLocal;
varying float vBend;
#ifdef SOFT
${BOW}
#endif
void main() {
  vUv = uv;
  vBend = aBend;
  float bend = aBend < 1.5 ? aBend : aBend < 3.5 ? aBend - 2.0 : aBend - 4.0;
  vec3 pos = position;
  vec3 nor = normal;
  if (uPress.x != 0.0) {
    // The bow that curveWave of geometry.js gave it, and the pinch of its sheetHalf.
    float u = clamp((pos.x - uPress.y) * uPress.z, 0.0, 1.0);
    float v = pos.y * uPress.w * 3.14159265;
    pos.z -= uPress.x * (sin(u * 3.14159265) * (0.78 + 0.22 * cos(v)) + u * u * sin(v) * 0.25);
    float pinch = (${FOLD.toFixed(2)} + ${(1 - FOLD).toFixed(2)} * sqrt(min(1.0, u / 0.07))) * (1.0 - 0.10 * u);
    pos.z = (pos.z + uSquare.y) * mix(1.0, 1.0 / pinch, uSquare.x) - uSquare.y;
  }
  if (uFlatten > 0.001) pos.z = mix(pos.z, sign(pos.z) * min(abs(pos.z), 0.14), uFlatten * 0.85);
  if (abs(uFlex) > 0.0005 && bend > 0.001) {
    pos.z -= sin(bend * 3.14159265) * uFlex * 1.15;
    nor = normalize(nor + vec3(uOpenSign * cos(bend * 3.14159265) * 3.14159265 * uFlex * 0.085, 0.0, 0.0));
  }
  vLocal = pos;
#ifdef SOFT
  if (abs(uBow.x) > 0.0005) bow(pos, nor, -uOpenSign);
#endif
  // When MSAA is off, expand boundary edges outward by ~0.85 px in local space and shift vUv at the
  // exact same slope so fwidth(vUv) yields exact signed pixel distance to the true geometric edge.
  if (uSoftPad > 0.001 && dot(aPad, aPad) > 0.001) {
    mat4 mvp = projectionMatrix * viewMatrix * modelMatrix;
    vec4 c0 = mvp * vec4(pos, 1.0);
    vec2 ndc0 = c0.xy / c0.w;
#ifdef BLOCK
    if (abs(aPad.x) > 0.5) {
      vec4 c1 = mvp * vec4(pos + vec3(aPad.x, 0.0, 0.0), 1.0);
      float px = length((c1.xy / c1.w - ndc0) * uScreen * 0.5);
      float span = max(uBlock.x * 2.0, 0.001);
      float cm = min(span * 0.08, uSoftPad / max(px, 0.001));
      pos.x += aPad.x * cm;
      vUv.y += (uv.y < 0.5 ? -1.0 : 1.0) * cm / span;
    }
    if (abs(aPad.y) > 0.5) {
      vec4 c1 = mvp * vec4(pos + vec3(0.0, aPad.y, 0.0), 1.0);
      float px = length((c1.xy / c1.w - ndc0) * uScreen * 0.5);
      float span = max(uBlock.y * 2.0, 0.001);
      float cm = min(span * 0.08, uSoftPad / max(px, 0.001));
      pos.y += aPad.y * cm;
      vUv.y += (uv.y < 0.5 ? -1.0 : 1.0) * cm / span;
    }
    if (abs(aPad.z) > 0.5) {
      vec4 c1 = mvp * vec4(pos + vec3(0.0, 0.0, aPad.z), 1.0);
      float px = length((c1.xy / c1.w - ndc0) * uScreen * 0.5);
      float span = max(uBlock.z * 2.0, 0.001);
      float cm = min(span * 2.0, uSoftPad / max(px, 0.001));
      pos.z += aPad.z * cm;
      vUv.x += (uv.x < 0.5 ? -1.0 : 1.0) * cm / span;
    }
#else
    if (abs(aPad.x) > 0.5 && (bend > 0.5 || uAlone > 0.5)) {
      vec4 c1 = mvp * vec4(pos + vec3(aPad.x, 0.0, 0.0), 1.0);
      float px = length((c1.xy / c1.w - ndc0) * uScreen * 0.5);
      float cm = min(uSize.x * 0.08, uSoftPad / max(px, 0.001));
      pos.x += aPad.x * cm;
      vUv.x += (uv.x < 0.5 ? -1.0 : 1.0) * cm / max(uSize.x, 0.001);
    }
    if (abs(aPad.z) > 0.5) {
      vec4 c1 = mvp * vec4(pos + vec3(0.0, 0.0, aPad.z), 1.0);
      float px = length((c1.xy / c1.w - ndc0) * uScreen * 0.5);
      float cm = min(uSize.x * 0.16, uSoftPad / max(px, 0.001));
      pos.z += aPad.z * cm;
      vUv.x += (uv.x < 0.5 ? -1.0 : 1.0) * cm / max(uSize.x, 0.001);
    }
    if (abs(aPad.y) > 0.5) {
      vec4 c1 = mvp * vec4(pos + vec3(0.0, aPad.y, 0.0), 1.0);
      float px = length((c1.xy / c1.w - ndc0) * uScreen * 0.5);
      float cm = min(uSize.y * 0.08, uSoftPad / max(px, 0.001));
      pos.y += aPad.y * cm;
      vUv.y += (uv.y < 0.5 ? -1.0 : 1.0) * cm / max(uSize.y, 0.001);
    }
#endif
  }
  vec4 world = modelMatrix * vec4(pos, 1.0);
  vWorld = world.xyz;
  mat3 turns = mat3(modelMatrix);
  // On the shelf what is thin is drawn thicker: what it faces does not change as much as its shape.
  vNormalWorld = normalize(turns * (nor / vec3(dot(turns[0], turns[0]), dot(turns[1], turns[1]), dot(turns[2], turns[2]))));
  vAcross = normalize(turns * vec3(uOpenSign < 0.0 ? 1.0 : -1.0, 0.0, 0.0));
  vUp = normalize(turns * vec3(0.0, 1.0, 0.0));
  gl_Position = projectionMatrix * viewMatrix * world;
}`

const COMMON = /* glsl */ `
precision highp float;
varying vec3 vNormalWorld;
varying vec3 vAcross;
varying vec3 vUp;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vLocal;
varying float vBend;
// How much of the room's light a sheet has: all of it when it is looked at, and less as it turns to the side, down or away.
float falls(vec3 n) { return mix(0.56, 1.0, smoothstep(-0.25, 0.78, dot(n, vec3(-0.12, 0.29, 0.95)))); }
// The last pass (FINISH in shaders.js) rolls off what is brighter than three quarters: white would be grey. This is that,
// the other way round, so that a colour comes out as it went in.
vec3 kept(vec3 c) {
  c = min(c, vec3(0.985));
  return mix(c, 0.75 - log(1.0 - (max(c, vec3(0.75)) - 0.75) * 4.0) / 2.2, step(0.75, c));
}`
/** What is of steel sees the room the CDs' cases stand in: its panels and its lamps, as in ROOM, in something so rough. */
const SEEN = /* glsl */ `
uniform samplerCube uRoom;
float room(vec3 d, float wide) { return textureLod(uRoom, d, log2(wide * 100.0 + 1.0)).r; }
`

/** Its side, in points, and in centimetres of what it lies on: as many as here, or its grain would be of another size. */
const GRAIN = { side: 256, wide: 6 }
/** @type {DataTexture | null} */
let surface = null
/** The grain of all paper and board: how it leans, sideways and up, and how high it is. One for all. */
export function grain() {
  if (surface) return surface
  const n = GRAIN.side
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
  // Of several sizes: with only the smallest, a cover seen whole would be as smooth as with none.
  const sizes = /** @type {const} */ ([[32, 0.10], [64, 0.24], [128, 0.40], [256, 0.26]]).map(([across, much]) => ({ at: bumps(across), much }))
  const high = Float32Array.from({ length: n * n }, (_, i) => sizes.reduce((sum, { at, much }) => sum + at(i % n, Math.floor(i / n)) * much, 0))
  const data = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    const [x, y] = [i % n, Math.floor(i / n)]
    const [right, up] = [high[y * n + ((x + 1) % n)], high[((y + 1) % n) * n + x]]
    data.set([128 + (right - high[i]) * 900, 128 + (up - high[i]) * 900, 128 + (high[i] - 0.5) * 200, 255].map((v) => Math.max(0, Math.min(255, Math.round(v)))), i * 4)
  }
  surface = new DataTexture(data, n, n)
  Object.assign(surface, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true })
  return surface
}

/** How a cover is finished. `tooth`: how deep its grain is; `wavy`: how far from flat its card is, as thin card always is. @typedef {{ tooth: number, wavy: number }} Finish */
/** A book is matt, a manga's jacket finer, and a comic of bare paper. Nothing shines. @type {Record<import('./metrics.js').Kind, Finish>} */
export const FINISHES = { book: { tooth: 0.10, wavy: 0.3 }, manga: { tooth: 0.07, wavy: 0.4 }, comic: { tooth: 0.17, wavy: 1 } }

/**
 * A cover, matt or of bare paper. `creased`: how deep the fold beside a glued spine is, 0 without one.
 * @param {{
 *   map: import('three').Texture, finish?: Finish, size?: [number, number], creased?: number, board?: boolean, openSign?: number, doubleSided?: boolean, fine?: boolean,
 *   grain?: import('three').Texture | null, rounded?: boolean, thick?: number, wearMap?: import('three').Texture | null, screen?: import('three').Vector2
 * }} how `size`: its width and height in centimetres; `board`: it is of boards, and what is printed goes round them; `rounded`: it is a spine, which is darker where it turns away; `thick`: the card, seen where it is cut
 */
export function createCoverMaterial({ map, finish = FINISHES.book, size = [1, 1], creased = 0, board = false, openSign = -1, doubleSided = false, fine = true, grain = null, rounded = false, thick = 0.036, wearMap = null, screen = new Vector2(1, 1) }) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMMON + /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uGrain;
uniform sampler2D uVolumeWearMap;
uniform float uVolumeWear;
uniform vec2 uSize;
uniform vec2 uFinish;    // how deep its grain is, and how wavy its card
uniform float uBoard;
uniform float uCreased;
uniform float uCard;     // how thick the card is, in centimetres
uniform float uAlone;
uniform float uAway;     // whether this side of the volume is turned away: of it only the cut edge is seen, behind the pages
uniform float uFlatness;
uniform float uFocus;
uniform vec4 uPlain;     // the colour it has until its cover comes, and how much of that
uniform float uLit;      // how much more light it takes than the others
#ifdef ROUNDED
uniform float uKeen;     // on the shelf its words are there to be read: how far from the smaller copies of them
#endif
uniform float uSoftPad;
uniform float uNight;
// By night the page is ash, and a cover of its colour would have no end: there its edge takes some light, and more the more it is like the page.
vec3 parted(vec3 c, vec3 ink, float rim) {
  return mix(c, ${rgb(SEAM)}, uNight * 0.8 * rim * (1.0 - smoothstep(0.03, 0.13, distance(ink, ${rgb(NIGHT)}))));
}
void main() {
  vec2 uvTex = clamp(vUv, 0.0, 1.0);
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
#ifdef ROUNDED
  vec3 ink = mix(texture2D(uMap, uvTex, uKeen).rgb, uPlain.rgb, uPlain.a);
#else
  vec3 ink = mix(texture2D(uMap, uvTex).rgb, uPlain.rgb, uPlain.a);
#endif
  if (uVolumeWear > 0.0) {
    vec4 mark = texture2D(uVolumeWearMap, uvTex);
    ink = mix(ink, mark.rgb, mark.a * uVolumeWear);
  }
  if (vBend > 1.5) {
    // The card itself, where it was cut: a little lighter than the pages, and hardly any of its ink. Its inner side is in their shade.
    bool within = vBend > 3.5;
    float pixels = uCard / max(length(fwidth(vLocal.xz)), 1e-5);
    // Thinner than a pixel it would turn to dots: it is as the pages beside it, and behind them, with nothing to average it, their soft outline is enough.
    if (uSoftPad > 0.001 && uAway > 0.5 && pixels < 1.3) discard;
    // What is printed goes round a board, and there is no paper to be seen.
    vec3 core = uBoard > 0.5 && !within ? ink : mix(ink, mix(vec3(0.66, 0.60, 0.49), vec3(0.93, 0.91, 0.86), within ? 1.0 : smoothstep(0.3, 1.2, pixels)), 0.92);
    // There the pages are in the shade of the card: as light as elsewhere, it would be a dotted line between both.
    if (uSoftPad > 0.001 && !within) core *= mix(0.45, 1.0, smoothstep(1.0, 2.0, pixels));
    gl_FragColor = vec4(core * (within ? 0.46 : 0.94) * falls(n), 1.0);
    return;
  }
  float bend = clamp(vBend, 0.0, 1.0);
  float from = bend * uSize.x;                                    // centimetres from the spine
  float still = 1.0 - uFlatness;
  float lit = falls(n);
  // What is too small to be turned to the light by its shape leans: its side that looks up and to the left is a little lighter.
  vec3 lean = vec3(0.0);
#ifdef ROUNDED
  vec2 cm = vLocal.zy;
  float side = abs(uvTex.x - 0.5) * 2.0;
  lit *= 1.0 - 0.12 * side * side * side;
#else
  vec2 cm = vLocal.xy;
  if (uCreased > 0.0) {
    // Boards turn on a wide groove, and card on a scored line.
    float wide = max(mix(0.085, 0.24, uBoard), fwidth(from) * 1.2);
    float t = (from - mix(0.56, 0.80, uBoard)) / wide;
    float groove = exp(-t * t) * uCreased;
    lean += vAcross * t * groove * 0.45;
    lit *= 1.0 - mix(0.26, 0.17, uBoard) * groove;
  } else {
    // A stapled one is folded: beside the fold it rounds off.
    lean -= vAcross * 0.16 * exp(-from * 3.4) * still;
#ifdef FINE
    // At each staple the wire pulls it in.
    vec2 wire = vec2(from * 1.6, max(abs(abs(cm.y) - uSize.y * 0.255) - 0.55, 0.0));
    float pull = exp(-dot(wire, wire) * 5.0) * still;
    lean += (vAcross * 0.22 - vUp * sign(cm.y) * 0.08) * pull;
    lit *= 1.0 - 0.12 * pull;
#endif
  }
#endif
#ifdef FINE
  // It is for what is looked at from near: where a pixel is as wide as its grains, they would come and go as the shelf moves.
  float near = 1.0 - smoothstep(0.035, 0.085, max(length(dFdx(cm)), length(dFdy(cm))));
  // And where there is none of it, it is not looked up. Its slopes are given, for inside a choice the card cannot tell them.
  vec2 grains = cm / ${GRAIN.wide.toFixed(1)}, across = dFdx(grains), down = dFdy(grains);
  vec2 tooth = vec2(0.0);
  if (near > 0.0) tooth = (textureGrad(uGrain, grains, across, down).rg - 0.5) * near;
  lean += (vAcross * tooth.x + vUp * tooth.y) * uFinish.x * 2.0;
#ifndef ROUNDED
  lean += (vAcross * (0.020 * sin(cm.y * 0.31 + cm.x * 0.17 + 1.3) + 0.012 * sin(cm.y * 0.83 - cm.x * 0.52)) + vUp * 0.016 * sin(cm.x * 0.45 + cm.y * 0.21)) * still * uFinish.y;
#endif
#endif
  vec3 shown = ink * lit * (1.0 + dot(lean, vec3(-0.45, 0.50, 0.74)));
  float alpha = 1.0;
  if (uSoftPad > 0.001) {
    vec2 edge = min(vUv, 1.0 - vUv);
    vec2 px = max(fwidth(vUv), vec2(1e-5));
#ifdef ROUNDED
    // The card goes on round the spine to both covers: only its head and its tail are an end.
    float facing = clamp(dot(n, normalize(cameraPosition - vWorld)), 0.0, 1.0);
    alpha = clamp(edge.y / px.y + 0.5, 0.0, 1.0);
    alpha = min(alpha, smoothstep(0.0, max(fwidth(facing) * 1.3, 0.08), facing));
#else
    alpha = clamp(min(bend > 0.5 || uAlone > 0.5 ? edge.x / px.x : 1.0, edge.y / px.y) + 0.5, 0.0, 1.0);
#endif
    if (alpha <= 0.004) discard;
  }
#ifndef ROUNDED
  if (still > 0.01) {
    // Its edge: it goes round a board, and card shows a hair of its paper where it was cut.
    vec2 pxCm = max(fwidth(vUv) * uSize, vec2(0.01));
    float dFore = (1.0 - bend) * uSize.x, dTB = min(uvTex.y, 1.0 - uvTex.y) * uSize.y;
    float wide = max(mix(0.045, 0.14, uBoard), min(pxCm.x, pxCm.y) * 1.1);
    float rim = (1.0 - smoothstep(wide * 0.15, wide * 1.3, min(dFore, dTB))) * still;
    vec3 outward = dFore < dTB ? vAcross : vUp * (uvTex.y > 0.5 ? 1.0 : -1.0);
    shown = mix(shown, mix(mix(ink, vec3(0.93, 0.91, 0.86), 0.16), ink, uBoard) * falls(normalize(n * 0.5 + outward)), rim * mix(0.5, 0.75, uBoard));
    // A stapled one ends at its fold too: what it has there for a spine is thinner than a pixel.
    float fold = uCreased > 0.0 ? 0.0 : (1.0 - smoothstep(wide * 0.15, wide * 1.3, from)) * still;
    shown = parted(shown, ink, max(rim, fold));
  }
#else
  // A spine ends at its head, at its tail, and where it turns away.
  float facing = dot(n, normalize(cameraPosition - vWorld));
  float tip = min(uvTex.y, 1.0 - uvTex.y) * uSize.y, thin = max(fwidth(vUv.y) * uSize.y, 0.01) * 1.1;
  float ends = max(1.0 - smoothstep(0.1, 0.4, facing), 1.0 - smoothstep(1.0, 3.0, 1.0 / max(fwidth(vUv.x), 1e-5)));
  shown = parted(shown, ink, max(1.0 - smoothstep(thin * 0.15, thin * 1.3, tip), ends));
#endif
  shown = kept(shown * (1.0 + uLit));
  if (uFocus > 0.0) {
    // The keys are on it: a line of light along its edge, as on a case's plastic, and a hair of shade that parts it from a white cover.
    vec2 px = max(fwidth(vUv), vec2(1e-5));
    vec2 ends = min(uvTex, 1.0 - uvTex) / px;
#ifdef ROUNDED
    float inside = ends.y;
    float wide = max(1.5, 0.09 / (px.y * uSize.y)); // across, a thin one is drawn thicker than it is
#else
    float inside = min(ends.x, ends.y);
    float wide = max(1.5, 0.09 / min(px.x * uSize.x, px.y * uSize.y));
#endif
    float much = min(uFocus, 1.0) * still;
    shown *= 1.0 - 0.75 * much * (1.0 - smoothstep(wide * 2.0 - 0.5, wide * 2.0 + 0.5, inside));
    shown = mix(shown, vec3(0.98, 1.0, 1.0) * 0.42, much * (1.0 - smoothstep(wide - 0.5, wide + 0.5, inside)));
  }
  gl_FragColor = vec4(shown, alpha);
}`,
    defines: { ...(fine ? { FINE: 1 } : {}), ...(rounded ? { ROUNDED: 1 } : {}) },
    uniforms: {
      uVolumeWearMap: { value: wearMap }, uVolumeWear: { value: 0 }, uMap: { value: map }, uGrain: { value: grain }, uSize: { value: size }, uFinish: { value: [finish.tooth, finish.wavy] }, uBoard: { value: board ? 1 : 0 }, uCreased: { value: creased }, uCard: { value: thick }, uAlone: { value: 0 }, uAway: { value: 0 }, uNight: night,
      uFlex: { value: 0 }, uFlatten: { value: 0 }, uFlatness: { value: 0 }, uFocus: { value: 0 }, uLit: { value: 0 }, uKeen: { value: 0 }, uPlain: { value: new Vector4(0, 0, 0, 0) }, uOpenSign: { value: openSign },
      uScreen: { value: screen }, uSoftPad: { value: 0 }, uPress: { value: new Vector4(0, 0, 0, 0) }, uSquare: { value: new Vector2(0, 0) }
    },
    side: doubleSided ? DoubleSide : FrontSide, transparent: true, blending: NormalBlending, depthWrite: true
  })
}

/**
 * Uncoated paper: the block of the pages, seen by its edges, and the pages and inner covers seen flat. It does not shine.
 * @param {{ map: import('three').Texture, gutterSide?: number, openSign?: number, block?: [number, number, number] | null, fine?: boolean, screen?: import('three').Vector2 }} how
 *   `gutterSide`: at which side of the picture the spine is, -1, 1, or 0 for none; `block`: half the width, height and thickness of the pages
 */
export function createPaperMaterial({ map, gutterSide = 0, openSign = -1, block = null, fine = true, screen = new Vector2(1, 1) }) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMMON + /* glsl */ `
uniform sampler2D uMap;
uniform float uGutterSide;
uniform float uFlatness;
uniform vec3 uBlock;
uniform float uSoftPad;
#ifdef SOFT
uniform sampler2D uGrain;
#endif
void main() {
  vec2 uvTex = clamp(vUv, 0.0, 1.0);
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 col = texture2D(uMap, uvTex).rgb;
  float alpha = 1.0;
#ifdef BLOCK
  // The covers stand out over the pages: beside them, and down by the spine, the light does not reach.
  // Thin stapled leaflets have barely any overhang so their cut sheet edges stay crisp and light instead of turning dark.
  float under = max(0.0, uBlock.z - abs(vLocal.z));
  float overhang = smoothstep(0.015, 0.22, uBlock.z);
  float lit = 1.0 - overhang * (0.68 * exp(-under * 13.0) + 0.18 * exp(-under * 3.0)) - (1.0 - overhang) * 0.22 * exp(-under / max(uBlock.z * 0.35, 0.004));
#ifdef FINE
  // No two sheets end at the same place, so each catches the light its own way.
  float sheet = (col.g - 0.72) * 2.6;
  n = normalize(n + vec3(0.0, 0.0, 1.0) * sheet);
#endif
  // As just cut: with less of the yellow of old paper.
  col = mix(vec3(dot(col, vec3(0.333))), col, 0.72) * 1.08 * lit * falls(n);
  if (uSoftPad > 0.001) {
    vec2 px = max(fwidth(vUv), vec2(1e-5));
    float dBack = (1.0 - vUv.x) / px.x;
    float dSide = min(vUv.y, 1.0 - vUv.y) / px.y;
    // Sub-pixel paper slivers cannot exceed their true pixel coverage without beading along tilted shelf edges.
    float thickness = smoothstep(0.45, 1.65, 1.0 / px.x);
    alpha = clamp(min(dBack, dSide) + 0.5, 0.0, 1.0) * thickness;
    if (alpha <= 0.004) discard;
  }
#else
  float gutter = 1.0;
  if (abs(uGutterSide) > 0.5) gutter = 1.0 - 0.34 * exp(-(uGutterSide < 0.0 ? uvTex.x : 1.0 - uvTex.x) * 16.0) * (1.0 - 0.6 * uFlatness);
#ifdef SOFT
  // Its grain goes as the page comes to lie flat, where the reader has it.
  float goes = 1.0 - uFlatness;
  col *= (1.0 + goes * (texture2D(uGrain, vLocal.xy / ${GRAIN.wide.toFixed(1)}).b - 0.5) * 0.3);
  gutter *= 1.0 - 0.3 * goes * exp(-(uGutterSide < 0.0 ? uvTex.x : 1.0 - uvTex.x) * 7.0);
#endif
  col *= mix(falls(n), 1.0, uFlatness) * gutter;
#endif
  gl_FragColor = vec4(kept(col), alpha);
}`,
    defines: { ...(fine ? { FINE: 1 } : {}), ...(block ? { BLOCK: 1 } : {}) },
    uniforms: {
      uMap: { value: map }, uGutterSide: { value: gutterSide }, uFlatness: { value: 0 }, uBlock: { value: block ?? [1, 1, 1] },
      uFlex: { value: 0 }, uFlatten: { value: 0 }, uOpenSign: { value: openSign },
      uSize: { value: [1, 1] }, uScreen: { value: screen }, uSoftPad: { value: 0 }, uAlone: { value: 0 }, uPress: { value: new Vector4(0, 0, 0, 0) }, uSquare: { value: new Vector2(0, 0) }
    },
    side: FrontSide, ...(block ? { transparent: true, blending: NormalBlending, depthWrite: true } : {})
  })
}

/** The wire of a comic's two staples. @param {import('three').Texture} room */
export function createStapleMaterial(room) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMMON + SEEN + /* glsl */ `
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 r = reflect(-v, n);
  gl_FragColor = vec4(vec3(0.20, 0.205, 0.215) * falls(n) + vec3(0.93, 0.96, 1.0) * (room(r, 0.09) * 0.24 + room(r, 0.4) * 0.12), 1.0);
}`,
    uniforms: { uRoom: { value: room }, uFlex: { value: 0 }, uFlatten: { value: 0 }, uOpenSign: { value: -1 }, uSize: { value: [1, 1] }, uScreen: { value: new Vector2(1, 1) }, uSoftPad: { value: 0 }, uAlone: { value: 0 }, uPress: { value: new Vector4(0, 0, 0, 0) }, uSquare: { value: new Vector2(0, 0) } },
    side: FrontSide
  })
}

/** The shadow a volume leaves on what is right behind it: deep right behind its edge, and soft out to nothing. One for all: it has nothing of its own. */
export function createShadowMaterial() {
  return new ShaderMaterial({
    vertexShader: /* glsl */ `
attribute float dark;
varying float vDark;
void main() { vDark = dark; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
varying float vDark;
void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 0.78 * pow(clamp(vDark, 0.0, 1.0), 1.50)); }`,
    side: DoubleSide, transparent: true, blending: NormalBlending, depthWrite: false
  })
}
