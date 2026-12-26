// How the cases of discs of the trial page look, beside the volumes.
import { DoubleSide, FrontSide, ShaderMaterial } from 'three'

/** Moves a mesh to its place, and tells its pixels where they are. */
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

/** How the room is read. */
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
