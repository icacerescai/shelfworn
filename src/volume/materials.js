// Tactile materials for manga volumes (satin coated paper jacket, uncoated yellowed page block)
// and comics (glossy curved cover, brushed steel staples), lit by Shelfworn's exact ROOM cubemap.
import { DoubleSide, FrontSide, ShaderMaterial } from 'three'

/**
 * Shared vertex shader supporting subtle dynamic paper flex during cover opening (`uFlex`)
 * and flattening a comic's gentle curve when laying flat for the reader (`uFlatten`).
 */
const VOLUME_VERTEX = /* glsl */ `
attribute float aBend;
uniform float uFlex;
uniform float uFlatten;
uniform float uOpenSign;
varying vec3 vNormalWorld;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vLocal;
varying float vBend;

void main() {
  vUv = uv;
  vBend = aBend;
  vec3 pos = position;
  vec3 nor = normal;

  // Flatten comic curve smoothly as it opens for the 2D reader
  if (uFlatten > 0.001) {
    pos.z = mix(pos.z, sign(pos.z) * min(abs(pos.z), 0.14), uFlatten * 0.85);
  }

  // Organic paper bow while swinging open; vanishes at rest (0 and 1) so page ends flat
  if (abs(uFlex) > 0.0005 && aBend > 0.001) {
    float wave = sin(aBend * 3.14159265) * uFlex;
    pos.z -= wave * 1.15;
    float dWave = cos(aBend * 3.14159265) * 3.14159265 * uFlex * 0.085;
    nor = normalize(nor + vec3(uOpenSign * dWave, 0.0, 0.0));
  }

  vLocal = pos;
  vec4 world = modelMatrix * vec4(pos, 1.0);
  vWorld = world.xyz;
  vNormalWorld = normalize(mat3(modelMatrix) * nor);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const ROOM_COMMON = /* glsl */ `
uniform samplerCube uRoom;
varying vec3 vNormalWorld;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vLocal;
varying float vBend;

vec2 sampleRoom(vec3 d, float wide) {
  return textureLod(uRoom, d, log2(wide * 100.0 + 1.0)).rg;
}
float roomLight(vec3 d, float wide) { return sampleRoom(d, wide).r; }
float lampLight(vec3 d, float wide) { return sampleRoom(d, wide).g; }
`

/**
 * Coated paper cover / dust jacket shader.
 * - Manga jacket: soft satin-matte sheen (`uGloss = 0.34`, `uWide = 0.28`), subtle paper grain.
 * - Comic cover: glossy coated stock (`uGloss = 0.88`, `uWide = 0.10`), bright sliding studio highlight.
 * @param {{
 *   room: import('three').Texture,
 *   map: import('three').Texture,
 *   gloss: number,
 *   wide: number,
 *   sheen?: number,
 *   wear?: number,
 *   openSign?: number,
 *   doubleSided?: boolean
 * }} opts
 */
export function createCoverMaterial({ room, map, gloss, wide, sheen = 1.0, wear = 0.15, openSign = -1, doubleSided = false }) {
  return new ShaderMaterial({
    vertexShader: VOLUME_VERTEX,
    fragmentShader: ROOM_COMMON + /* glsl */ `
uniform sampler2D uMap;
uniform float uGloss;
uniform float uWide;
uniform float uSheen;
uniform float uWear;
uniform float uFlatness;
uniform float uFocus;

void main() {
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWorld);
  float facing = clamp(dot(n, v), 0.0, 1.0);

  vec3 ink = texture2D(uMap, vUv).rgb;

  // Soft studio key + fill from Shelfworn's black room so covers stay rich and legible in every view
  float key = max(dot(n, normalize(vec3(-0.34, 0.50, 0.80))), 0.0);
  float fill = max(dot(n, normalize(vec3(0.58, -0.20, 0.79))), 0.0);
  float diff = 0.52 + 0.48 * key + 0.16 * fill;

  // Paper micro-grain (breaks up flat digital sheen into physical paper stock)
  float grain = fract(sin(dot(vUv * 420.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  vec3 nMicro = normalize(n + vec3(grain, -grain, 0.0) * mix(0.03, 0.006, uGloss));

  // Specular reflection from Shelfworn's ROOM light panels + direct softbox sweep across curved surfaces
  vec3 refl = reflect(-v, nMicro);
  float fresnel = mix(0.05, 0.09, uGloss) + (1.0 - mix(0.05, 0.09, uGloss)) * pow(1.0 - facing, mix(3.6, 4.4, uGloss));
  float specRoom = roomLight(refl, uWide) + lampLight(refl, uWide * 1.4) * 0.35;
  float broad = roomLight(normalize(refl + vec3(0.0, 0.08, 0.0)), uWide + 0.16);

  // Studio softbox highlight band (blinn-phong) so satin manga jackets & glossy curved comics catch believable light
  vec3 h1 = normalize(normalize(vec3(-0.38, 0.52, 0.76)) + v);
  vec3 h2 = normalize(normalize(vec3(0.55, 0.18, 0.81)) + v);
  float powTight = mix(18.0, 72.0, uGloss);
  float powWide = mix(5.5, 16.0, uGloss);
  float studio = pow(max(dot(nMicro, h1), 0.0), powTight) * mix(0.14, 0.52, uGloss)
               + pow(max(dot(nMicro, h1), 0.0), powWide) * mix(0.11, 0.18, uGloss)
               + pow(max(dot(nMicro, h2), 0.0), powWide * 1.2) * mix(0.06, 0.14, uGloss);

  float spec = ((specRoom * uGloss * 0.48 + broad * (0.16 + 0.16 * uGloss)) * fresnel + studio) * uSheen;

  // Soft warm rim along grazing paper edges (gives silhouettes physical presence against the black room)
  float rim = pow(1.0 - facing, 2.8) * (0.075 + 0.07 * uWear) * (0.45 + 0.55 * roomLight(refl, 0.42));

  // When ending flat for the 2D reader, gently ease off oblique sheen so the page matches 2D rendering
  float specFade = 1.0 - uFlatness * 0.82;
  vec3 col = ink * diff * (1.0 + 0.4 * uFocus) + vec3(0.99, 0.98, 0.96) * (spec + rim) * specFade;
  gl_FragColor = vec4(col, 1.0);
}
`,
    uniforms: {
      uRoom: { value: room },
      uMap: { value: map },
      uGloss: { value: gloss },
      uWide: { value: wide },
      uSheen: { value: sheen },
      uWear: { value: wear },
      uFlex: { value: 0 },
      uFlatten: { value: 0 },
      uFlatness: { value: 0 },
      uFocus: { value: 0 },
      uOpenSign: { value: openSign }
    },
    side: doubleSided ? DoubleSide : FrontSide
  })
}

/**
 * Uncoated matte paper shader for the striated page block, inner cover boards, flaps, and interior pages.
 * Optionally renders a gentle spine gutter shadow on the interior first page that fades cleanly to 0 when flat.
 * @param {{
 *   room: import('three').Texture,
 *   map: import('three').Texture,
 *   gutterSide?: number,
 *   openSign?: number,
 *   isPageBlock?: boolean
 * }} opts
 */
export function createPaperMaterial({ room, map, gutterSide = 0, openSign = -1, isPageBlock = false }) {
  return new ShaderMaterial({
    vertexShader: VOLUME_VERTEX,
    fragmentShader: ROOM_COMMON + /* glsl */ `
uniform sampler2D uMap;
uniform float uGutterSide; // -1 = gutter at uv.x=0, +1 = gutter at uv.x=1, 0 = none
uniform float uFlatness;
uniform float uIsBlock;

void main() {
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWorld);
  float facing = clamp(dot(n, v), 0.0, 1.0);

  vec3 tex = texture2D(uMap, vUv).rgb;
  float key = max(dot(n, normalize(vec3(-0.28, 0.52, 0.80))), 0.0);
  float fill = max(dot(n, normalize(vec3(0.60, -0.15, 0.78))), 0.0);
  float diff = mix(0.64, 0.54, uIsBlock) + 0.42 * key + 0.16 * fill;

  // Subtle paper scatter at grazing angles (velvety matte paper edge)
  float velvet = pow(1.0 - facing, 2.6) * 0.045 * (0.35 + 0.65 * roomLight(reflect(-v, n), 0.55));

  // Spine binding gutter shadow on open interior page, easing out smoothly at uFlatness = 1 for reader handoff
  float gutter = 1.0;
  if (abs(uGutterSide) > 0.5) {
    float dist = uGutterSide < 0.0 ? vUv.x : (1.0 - vUv.x);
    float shadow = 1.0 - 0.32 * exp(-dist * 16.0);
    gutter = mix(shadow, 1.0, uFlatness * 0.85);
  }

  vec3 col = tex * diff * gutter + vec3(0.98, 0.95, 0.88) * velvet * (1.0 - uFlatness * 0.8);
  gl_FragColor = vec4(col, 1.0);
}
`,
    uniforms: {
      uRoom: { value: room },
      uMap: { value: map },
      uGutterSide: { value: gutterSide },
      uFlatness: { value: 0 },
      uIsBlock: { value: isPageBlock ? 1 : 0 },
      uFlex: { value: 0 },
      uFlatten: { value: 0 },
      uOpenSign: { value: openSign }
    },
    side: FrontSide
  })
}

/**
 * Brushed steel wire shader for the two saddle-stitch staples on a comic spine.
 * @param {import('three').Texture} room
 */
export function createStapleMaterial(room) {
  return new ShaderMaterial({
    vertexShader: VOLUME_VERTEX,
    fragmentShader: ROOM_COMMON + /* glsl */ `
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 v = normalize(cameraPosition - vWorld);
  float facing = clamp(dot(n, v), 0.0, 1.0);
  vec3 refl = reflect(-v, n);
  vec3 h = normalize(normalize(vec3(-0.35, 0.55, 0.75)) + v);
  float glint = pow(max(dot(n, h), 0.0), 48.0) * 1.1;
  float spec = roomLight(refl, 0.07) * 1.0 + lampLight(refl, 0.12) * 0.55 + roomLight(refl, 0.25) * 0.4 + glint;
  float fresnel = 0.62 + 0.38 * pow(1.0 - facing, 2.5);
  vec3 steel = vec3(0.46, 0.49, 0.54) * (0.55 + 0.45 * facing) + vec3(0.95, 0.97, 1.0) * spec * fresnel;
  gl_FragColor = vec4(steel, 1.0);
}
`,
    uniforms: {
      uRoom: { value: room },
      uFlex: { value: 0 },
      uFlatten: { value: 0 },
      uOpenSign: { value: -1 }
    },
    side: FrontSide
  })
}

/**
 * Disc label shader matching `case.glb` local disc coordinates (`DISC = (0.73, 0)`, `R = 5.65`)
 * so companion CD cases in mixed-media views display their printed album covers properly.
 * @param {import('three').Texture} room
 * @param {import('three').Texture} map
 */
export function createDiscPrintMaterial(room, map) {
  return new ShaderMaterial({
    vertexShader: VOLUME_VERTEX,
    fragmentShader: ROOM_COMMON + /* glsl */ `
uniform sampler2D uMap;
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 v = normalize(cameraPosition - vWorld);
  vec2 p = (vLocal.xy - vec2(0.73, 0.0)) / 5.65;
  float r = length(p);
  vec3 ink = texture2D(uMap, vec2(p.x, p.y) * 0.5 + 0.5).rgb;
  float facing = max(dot(n, v), 0.0);
  float sheen = roomLight(normalize(reflect(-v, n) + vec3(0.0, 0.08, 0.0)), 0.25) * (0.04 + 0.24 * pow(1.0 - facing, 3.6));
  vec3 col = ink * (0.82 + 0.18 * facing) + sheen;
  col *= 1.0 - 0.35 * smoothstep(0.985, 1.0, r);
  gl_FragColor = vec4(col, 1.0);
}
`,
    uniforms: {
      uRoom: { value: room },
      uMap: { value: map },
      uFlex: { value: 0 },
      uFlatten: { value: 0 },
      uOpenSign: { value: -1 }
    },
    side: FrontSide
  })
}

/**
 * Companion translucent-shell shader for CD cases in mixed-media 6-view tests so CDs match Shelfworn's room light.
 * @param {import('three').Texture} room
 */
export function createCaseShellMaterial(room) {
  return new ShaderMaterial({
    vertexShader: VOLUME_VERTEX,
    fragmentShader: ROOM_COMMON + /* glsl */ `
void main() {
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWorld);
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = 0.06 + 0.94 * pow(1.0 - facing, 4.2);
  vec3 refl = reflect(-v, n);
  float l = roomLight(refl, 0.12) * (0.28 + 1.2 * fresnel) + lampLight(refl, 0.16) * 0.28;
  vec3 col = vec3(0.94, 0.97, 1.0) * l * 0.45 + vec3(0.05, 0.055, 0.065);
  float alpha = clamp(0.14 + fresnel * 0.62 + l * 0.12, 0.14, 0.88);
  gl_FragColor = vec4(col, alpha);
}
`,
    uniforms: {
      uRoom: { value: room },
      uFlex: { value: 0 },
      uFlatten: { value: 0 },
      uOpenSign: { value: -1 }
    },
    transparent: true,
    depthWrite: false,
    side: DoubleSide
  })
}
