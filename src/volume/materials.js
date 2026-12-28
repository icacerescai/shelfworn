// What a volume is made of: coated card for its cover, glossy or soft, uncoated paper for its pages, and steel for the
// staples. They are lit by the room the CDs' cases stand in, so both catch the same lights as they move.
//
// Each has two ways. FINE is for what is looked at from near, and for a PC: the crease, the waves of the card and its grain
// bend the light. Without it, for a telephone's shelf, the same lights are read once and there is nothing smaller than a pixel.
import { DataTexture, DoubleSide, FrontSide, LinearFilter, LinearMipmapLinearFilter, NormalBlending, RepeatWrapping, ShaderMaterial, Vector2, Vector4 } from 'three'
import { seeded } from '../art.js'
import { FINISH_BODY, FINISH_HEAD } from './finish.js'
import { BOW } from './soft.js'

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
uniform samplerCube uRoom;
varying vec3 vNormalWorld;
varying vec3 vAcross;
varying vec3 vUp;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vLocal;
varying float vBend;
// The room's panels and its lamps, as in ROOM, seen in something so rough.
vec2 lights(vec3 d, float wide) { return textureLod(uRoom, d, log2(wide * 100.0 + 1.0)).rg; }
float room(vec3 d, float wide) { return lights(d, wide).r; }
// What reaches a sheet from the room, whichever way it faces: stronger upper-left key, soft right fill, gentle ambient.
float falls(vec3 n) {
  return 0.21 + 0.69 * max(dot(n, normalize(vec3(-0.38, 0.50, 0.78))), 0.0) + 0.11 * max(dot(n, normalize(vec3(0.60, -0.14, 0.79))), 0.0);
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
 * Coated card. `gloss`: from soft matt, 0, to a glossy comic, 1; `creased`: how deep the glued-binding fold beside the spine is, 0 without one; `rim`: cut card rim along outer edges.
 * @param {{
 *   room: import('three').Texture, map: import('three').Texture, gloss: number, size?: [number, number], creased?: number, rim?: number,
 *   made?: import('./finish.js').Made | null, board?: boolean, sheen?: number, openSign?: number, doubleSided?: boolean, fine?: boolean, grain?: import('three').Texture | null, rounded?: boolean, thick?: number, wearMap?: import('three').Texture | null, screen?: import('three').Vector2
 * }} how `size`: its width and height in centimetres; `rounded`: it is a spine, which is darker where it turns away; `thick`: the card, seen where it is cut
 */
export function createCoverMaterial({ room, map, gloss, size = [1, 1], creased = 0, rim = creased > 0 ? 1 : 0, sheen = 1, openSign = -1, doubleSided = false, fine = true, grain = null, rounded = false, thick = 0.036, wearMap = null, screen = new Vector2(1, 1), made = null, board = false }) {
  return new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: COMMON + (made ? FINISH_HEAD : '') + /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uGrain;
uniform sampler2D uVolumeWearMap;
uniform float uVolumeWear;
uniform vec2 uSize;
uniform float uGloss;
uniform float uSheen;
uniform float uCreased;
uniform float uRim;
uniform float uCard;     // how thick the card is, in centimetres
uniform float uAlone;
uniform float uAway;     // whether this side of the volume is turned away: of it only the cut edge is seen, behind the pages
uniform float uFlatness;
uniform float uFocus;
uniform float uSoftPad;
void main() {
  vec2 uvTex = clamp(vUv, 0.0, 1.0);
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 ink = texture2D(uMap, uvTex).rgb;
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
#ifdef FINISH
    // Cloth goes round the board, and there is no paper to be seen.
    if (uMade2.z > 0.5 && !within) {
      gl_FragColor = vec4(ink * (falls(n) * 1.05 + 0.10), 1.0);
      return;
    }
#endif
    vec3 core = mix(ink, mix(vec3(0.66, 0.59, 0.46), vec3(0.90, 0.875, 0.81), within ? 1.0 : smoothstep(0.3, 1.2, pixels)), 0.92);
    // There the pages are in the shade of the card: as light as elsewhere, it would be a dotted line between both.
    if (uSoftPad > 0.001 && !within) core *= mix(0.45, 1.0, smoothstep(1.0, 2.0, pixels));
    gl_FragColor = vec4(core * (within ? 0.44 : 0.84) * (falls(n) * 0.92 + 0.12) * (1.0 + 0.4 * uFocus), 1.0);
    return;
  }
  float bend = clamp(vBend, 0.0, 1.0);
  float from = bend * uSize.x;                                    // centimetres from the spine
  float still = 1.0 - uFlatness;
  float lit = 1.0;
#ifdef FINISH
${made ? FINISH_BODY : ''}
#else
#ifdef FINE
  // The fold that lets the cover open: a scored groove with a bright shoulder and a shaded trough.
  float d = (from - 0.56) / 0.095;
  float fold = exp(-d * d) * uCreased;
  // It runs off the end of the card, which does not turn to the light there.
  n -= vUp * dot(n, vUp) * exp(-d * d * 0.05) * uCreased;
  n += vAcross * d * fold * 0.85;
  lit *= 1.0 - 0.38 * fold;
  // By the hinge the card pillows slightly, and across the face it has a subtle organic wave and paper fibre.
  vec2 w = vLocal.xy;
  n += vAcross * (0.065 * exp(-from * 1.35) * uCreased + 0.014 * sin(w.y * 0.31 + w.x * 0.17 + 1.3) + 0.008 * sin(w.y * 0.83 - w.x * 0.52)) * still;
  n += vUp * (0.011 * sin(w.x * 0.45 + w.y * 0.21) + 0.006 * sin(w.x * 1.07 - w.y * 0.37 + 2.0)) * still;
  vec2 fibre = texture2D(uGrain, w * 0.42).rg - 0.5;
  n += (vAcross * fibre.x + vUp * fibre.y) * mix(0.085, 0.016, uGloss);
  n = normalize(n);
#else
  if (uCreased > 0.0) {
    float cw = max(0.13, fwidth(from) * 1.2);
    float df = (from - 0.56) / cw;
    float fold = exp(-df * df) * uCreased;
    n -= vUp * dot(n, vUp) * exp(-df * df * 0.05) * uCreased;
    n = normalize(n + vAcross * df * fold * 0.38);
    lit *= 1.0 - 0.30 * fold;
  }
#endif
#ifdef ROUNDED
  float side = abs(uvTex.x - 0.5) * 2.0;
  lit *= 1.0 - 0.20 * side * side * side;
  vec3 faceOffset = vUp * (uvTex.y - 0.5) * uSize.y;
#else
  vec3 faceOffset = vAcross * (bend - 0.5) * uSize.x + vUp * (uvTex.y - 0.5) * uSize.y;
#endif
  // Upper-left-front studio lamp: angle and distance vary across the cover so light falls off naturally away from it.
  vec3 lampVec = vec3(-20.0, 15.0, 34.0) - faceOffset;
  vec3 L = normalize(lampVec);
  float distFall = clamp(pow(42.5 / length(lampVec), 1.45), 0.74, 1.20);
  vec3 L2 = normalize(vec3(26.0, 9.0, 30.0) - faceOffset);
  float ndl = max(dot(n, L), 0.0);
  float ndl2 = max(dot(n, L2), 0.0);
  float diff = 0.23 + 0.66 * ndl * distFall + 0.21 * ndl2;

  float facing = clamp(dot(n, v), 0.0, 1.0);
  vec3 r = reflect(-v, n);
  float fresnel = 0.045 + 0.955 * pow(1.0 - facing, 4.0);
  float wide = mix(0.34, 0.045, uGloss);
  vec2 seen = lights(r, wide);
  float env = (seen.r * mix(0.055, 0.14, uGloss) + seen.g * mix(0.02, 0.09, uGloss)) * (0.45 + 2.4 * fresnel);

  // Broad satin sheen and crisp coating highlight that travel smoothly across the cover as it turns.
  vec3 H = normalize(L + v);
  vec3 H2 = normalize(L2 + v);
  float ndh = max(dot(n, H), 0.0);
  float ndh2 = max(dot(n, H2), 0.0);
  float satinPow = mix(6.5, 22.0, uGloss);
  float crispPow = mix(24.0, 90.0, uGloss);
  float satin = pow(ndh, satinPow) * mix(0.36, 0.22, uGloss) * distFall + pow(ndh2, satinPow * 0.9) * mix(0.18, 0.12, uGloss);
  float crisp = pow(ndh, crispPow) * mix(0.20, 0.42, uGloss) * distFall + pow(ndh2, crispPow * 0.9) * mix(0.09, 0.18, uGloss);
  float studioBand = 0.0;
#ifdef FINE
  env += room(r, wide + 0.24) * mix(0.045, 0.04, uGloss) * (0.45 + 1.8 * fresnel);
#ifndef ROUNDED
  // Diagonal soft studio reflection ribbon that glides smoothly across a flat cover as it turns (omitted on curved spines).
  float round = atan(r.x, max(r.z, 0.0001)) + 0.72 * r.y + (bend - 0.5) * 0.34 + (uvTex.y - 0.5) * 0.24;
  float pane = (abs(round) - 0.90) / mix(0.28, 0.12, uGloss);
  // It is in front of the volume and fades out to the sides: cut off there, the crease and the grain, which cross that limit, broke it into bits.
  studioBand = exp(-pane * pane * 1.45) * smoothstep(0.0, 0.14, r.z);
  env += studioBand * mix(0.045, 0.135, uGloss);
#endif
#endif
  float coatScale = uSheen * (1.0 - 0.85 * uFlatness);
  float coat = (env + crisp * (0.40 + 0.60 * fresnel) + satin * (0.24 + 0.76 * fresnel)) * coatScale;
  coat = 0.44 * (1.0 - exp(-coat / 0.44)); // keeps printed drawings legible through even a bright glance
  // Coated paper sits below full white so the traveling satin sheen reads clearly even on white covers without fogging dark ink.
  float paperSheen = (satin * 0.92 + crisp * 0.55 + studioBand * mix(0.56, 0.36, uGloss)) * coatScale;
  vec3 col = ink * 0.75 * (diff * lit + paperSheen * 0.95) * (1.0 + 0.4 * uFocus) * (1.0 - 0.24 * coat) + vec3(1.0, 0.985, 0.955) * coat;
#endif
  float alpha = 1.0;
  if (uSoftPad > 0.001) {
    vec2 edge = min(vUv, 1.0 - vUv);
    vec2 px = max(fwidth(vUv), vec2(1e-5));
#ifdef ROUNDED
    // The card goes on round the spine to both covers: only its head and its tail are an end.
    alpha = clamp(edge.y / px.y + 0.5, 0.0, 1.0);
    alpha = min(alpha, smoothstep(0.0, max(fwidth(facing) * 1.3, 0.08), facing));
#else
    alpha = clamp(min(bend > 0.5 || uAlone > 0.5 ? edge.x / px.x : 1.0, edge.y / px.y) + 0.5, 0.0, 1.0);
#endif
    if (alpha <= 0.004) discard;
  }
#if !defined(ROUNDED) && !defined(FINISH)
  // Cut card rim along fore-edge, top, and bottom: catches directional light along lit edges and gives thin comics a crisp light-catching edge.
  if (uRim > 0.0001 && still > 0.01) {
    vec2 pxCm = max(fwidth(vUv) * uSize, vec2(0.01));
    float dFore = (1.0 - bend) * uSize.x;
    float dTB = min(uvTex.y, 1.0 - uvTex.y) * uSize.y;
    float dCut = min(dFore, dTB);
    float rimW = max(0.06, min(pxCm.x, pxCm.y) * mix(1.05, 1.45, uGloss));
    float rim = (1.0 - smoothstep(rimW * 0.15, rimW * 1.35, dCut)) * still;
    if (uSoftPad > 0.001) rim *= smoothstep(0.45, 0.98, alpha);
    if (rim > 0.001) {
      vec3 edgeOut = dFore < dTB ? vAcross : vUp * (uvTex.y > 0.5 ? 1.0 : -1.0);
      vec3 edgeN = normalize(n * 0.55 + edgeOut * 0.84);
      float edgeLit = max(dot(edgeN, L), 0.0) * 0.75 + max(dot(edgeN, L2), 0.0) * 0.30;
      float edgeSpec = pow(max(dot(edgeN, H), 0.0), 18.0) * mix(0.25, 0.72, uGloss) + room(reflect(-v, edgeN), 0.16) * mix(0.08, 0.24, uGloss);
      vec3 paperCore = vec3(0.84, 0.81, 0.75) * (0.20 + edgeLit * 0.82);
#ifdef FINE
      col = mix(col, paperCore, rim * mix(0.26, 0.44, uGloss)) + vec3(1.0, 0.985, 0.95) * edgeSpec * rim * (0.35 + 0.65 * uGloss);
#else
      col = mix(col, paperCore, rim * mix(0.08, 0.22, uGloss)) + vec3(1.0, 0.985, 0.95) * edgeSpec * rim * mix(0.12, 0.38, uGloss);
#endif
    }
  }
#endif
  gl_FragColor = vec4(col, alpha);
}`,
    defines: { ...(fine ? { FINE: 1 } : {}), ...(rounded ? { ROUNDED: 1 } : {}), ...(made ? { FINISH: 1, ...(made.weave ? { WOVEN: 1 } : {}), ...(made.drawn && !rounded ? { DRAWN: 1 } : {}) } : {}) },
    uniforms: {
      ...(made ? { uMade: { value: new Vector4(made.tooth, made.weave, made.sheen, made.coat) }, uMade2: { value: new Vector4(made.drawn, made.wavy, board ? 1 : 0, creased > 0 ? 0 : 1) } } : {}),
      uVolumeWearMap: { value: wearMap }, uVolumeWear: { value: 0 }, uRoom: { value: room }, uMap: { value: map }, uGrain: { value: grain }, uSize: { value: size }, uGloss: { value: gloss }, uSheen: { value: sheen }, uCreased: { value: creased }, uRim: { value: rim }, uCard: { value: thick }, uAlone: { value: 0 }, uAway: { value: 0 },
      uFlex: { value: 0 }, uFlatten: { value: 0 }, uFlatness: { value: 0 }, uFocus: { value: 0 }, uOpenSign: { value: openSign },
      uScreen: { value: screen }, uSoftPad: { value: 0 }
    },
    side: doubleSided ? DoubleSide : FrontSide, transparent: true, blending: NormalBlending, depthWrite: true
  })
}

/**
 * Uncoated paper: the block of the pages, seen by its edges, and the pages and inner covers seen flat. It does not shine.
 * @param {{ room: import('three').Texture, map: import('three').Texture, gutterSide?: number, openSign?: number, block?: [number, number, number] | null, fine?: boolean, screen?: import('three').Vector2, finished?: boolean }} how
 *   `gutterSide`: at which side of the picture the spine is, -1, 1, or 0 for none; `block`: half the width, height and thickness of the pages
 */
export function createPaperMaterial({ room, map, gutterSide = 0, openSign = -1, block = null, fine = true, screen = new Vector2(1, 1), finished = false }) {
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
uniform vec4 uStock;     // the tone of the paper, and how much of it stays on a page that lies flat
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
#ifdef FINISH
  // Told apart one by one, and lit from above at the head.
  float sheet = (col.g - 0.72) * 2.6;
  col = mix(vec3(dot(col, vec3(0.333))), col, 0.72) * 1.12;
#else
  float sheet = (col.g - 0.72) * 1.45;
#endif
  n = normalize(n + vec3(0.0, 0.0, 1.0) * sheet);
#endif
#ifdef SOFT
  col *= uStock.rgb;
#endif
  col *= 0.80 * lit * (falls(n) * 0.92 + 0.12);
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
  // The paper has its tone where it is bare or has black on it, and not under colours. It goes as the page comes to lie flat, where the reader has it.
  float goes = 1.0 - uFlatness, bare = 1.0 - smoothstep(0.05, 0.3, max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b)));
  col *= mix(vec3(1.0), uStock.rgb, bare * max(goes, uStock.a)) * (1.0 + goes * (texture2D(uGrain, vLocal.xy * 0.42).b - 0.5) * 0.3);
  gutter *= 1.0 - 0.3 * goes * exp(-(uGutterSide < 0.0 ? uvTex.x : 1.0 - uvTex.x) * 7.0);
#endif
  col *= mix(falls(n) * 0.88 + 0.12, 1.0, uFlatness * 0.75) * gutter;
#endif
  gl_FragColor = vec4(col, alpha);
}`,
    defines: { ...(fine ? { FINE: 1 } : {}), ...(block ? { BLOCK: 1 } : {}), ...(finished ? { FINISH: 1 } : {}) },
    uniforms: {
      uRoom: { value: room }, uMap: { value: map }, uGutterSide: { value: gutterSide }, uFlatness: { value: 0 }, uBlock: { value: block ?? [1, 1, 1] },
      uFlex: { value: 0 }, uFlatten: { value: 0 }, uOpenSign: { value: openSign },
      uSize: { value: [1, 1] }, uScreen: { value: screen }, uSoftPad: { value: 0 }, uAlone: { value: 0 }
    },
    side: FrontSide, ...(block ? { transparent: true, blending: NormalBlending, depthWrite: true } : {})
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
  gl_FragColor = vec4(vec3(0.20, 0.205, 0.215) * falls(n) + vec3(0.93, 0.96, 1.0) * (room(r, 0.09) * 0.24 + room(r, 0.4) * 0.12), 1.0);
}`,
    uniforms: { uRoom: { value: room }, uFlex: { value: 0 }, uFlatten: { value: 0 }, uOpenSign: { value: -1 }, uSize: { value: [1, 1] }, uScreen: { value: new Vector2(1, 1) }, uSoftPad: { value: 0 }, uAlone: { value: 0 } },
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
