// The materials. All light is made here: a black room with a few bright panels (`room`), which the
// plastic, the disc and the paper read by direction, so every bevel catches the same lights.

import { SPINE_TALL } from './case-display.js'
import { LIT as BRIGHTEST } from './inks.js'
import { PRINT } from './tracklist.js'

/**
 * The room as it is seen in each direction: how lit the panels are, and the lamps. Each smaller copy
 * of the map is for directions twice as spread: `uWide`, how far those inside one pixel are.
 */
export const ROOM = {
  vertexShader: /* glsl */ `
uniform mat3 uFace;
varying vec3 vWay;
void main() { vWay = uFace * vec3(position.xy, 1.0); gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
varying vec3 vWay;
uniform float uWide;
float band(float x, float from, float to, float soft) {
  return smoothstep(from - soft, from + soft, x) - smoothstep(to - soft, to + soft, x);
}
// What a ray leaving in direction d sees: small, strong lights in a black room. The viewer stands
// on +z. "wide" is how far the directions inside one pixel spread: a bevel thinner than a pixel
// sees an average of the room, not one lucky point of it.
float room(vec3 d, float wide) {
  float az = atan(d.x, d.z);
  float a = wide * 1.4;
  float l = 0.0;
  l += 3.2 * band(d.y, 0.40, 0.58, 0.03 + wide) * band(az, -1.15, 0.55, 0.12 + a);    // panel above, in front
  l += 3.4 * band(d.y, -0.86, -0.72, 0.03 + wide) * band(az, -1.7, 1.1, 0.2 + a);     // floor strip
  l += 3.0 * band(az, 1.10, 1.24, 0.03 + a) * band(d.y, -0.5, 0.75, 0.1 + wide);      // strip on the right
  l += 2.6 * band(az, -1.60, -1.48, 0.03 + a) * band(d.y, -0.6, 0.6, 0.1 + wide);     // strip on the left
  return l;
}
// Two lamps behind the cases. Only the top and bottom walls send them to the viewer: through the
// spine or along a lid they would burn the picture out.
float lamps(vec3 d, float wide) {
  float back = atan(d.x, -d.z);
  float a = wide * 1.4;
  float below = 5.0 * band(d.y, -0.935, -0.872, 0.012 + wide) * band(back, -0.6, 2.4, 0.15 + a);
  return (below + (3.6 * band(back, -0.05, 0.17, 0.012 + a) + 2.6 * band(back, 0.42, 0.58, 0.02 + a)) * band(d.y, -0.6, 0.6, 0.05 + wide));
}
void main() { vec3 d = normalize(vWay); gl_FragColor = vec4(room(d, uWide), lamps(d, uWide), 0.0, 1.0); }`
}

/** How much an edge is its ribbon's and not the plastic's, by how far it turns in a pixel: all of it up to some six pixels wide, where the plastic would still draw it in crumbs. @param {string} wide */
const THIN = (wide) => `smoothstep(0.1, 0.25, ${wide})`
/** Pixels a ribbon is wide at least: at one, what it lights still goes up and down a little as it falls between two rows. */
const LEAST = '1.5'
/** How much of an edge's width its light takes, once there are pixels for it. */
const LIT = '0.35'

/** For the same piece of many cases, all drawn at once: each has its own place. */
const MANY = /* glsl */ `
#ifdef USE_INSTANCING
#define modelMatrix instanceMatrix
#endif
`
const VERTEX = MANY + /* glsl */ `
attribute float edged;
#ifdef MANY
attribute vec3 tint;     // the colour of each one's spine
varying vec3 vTint;
#endif
attribute float slit;    // how far from it the piece it shuts against is
uniform vec2 uSize;
varying float vEdged;   // how much what turns here is an edge drawn as a ribbon
varying vec3 vLocal;
centroid varying vec3 vNormalLocal;
centroid varying vec3 vNormalWorld;
varying vec3 vTurns;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vEye;
void main() {
#ifdef MANY
  vTint = tint;
#endif
  vLocal = position;
  vUv = uv;
  vNormalLocal = normal;
  vTurns = vNormalWorld = normalize(mat3(modelMatrix) * normal);
  vec4 world = modelMatrix * vec4(position, 1.0);
  // A slit thinner than a pixel is a row of dots: from that far, it is shut.
  float seen = projectionMatrix[1][1] * uSize.y * 0.5 / (projectionMatrix * viewMatrix * world).w; // pixels a centimetre takes
  world.xyz -= mat3(modelMatrix)[2] * slit * (1.0 - smoothstep(1.2, 2.4, slit * seen));
  vEdged = edged * ${THIN('1.57 / (0.11 * seen)')};
  vWorld = world.xyz;
  vEye = (cameraPosition - vWorld) * mat3(modelMatrix); // the viewer's side, along the case's own axes
  gl_Position = projectionMatrix * viewMatrix * world;
}`

const COMMON = /* glsl */ `
varying highp vec3 vLocal;
// Where the piece really is in a pixel: at the pixel's middle, a bevel that only touches it would be facing anywhere, and shine.
centroid varying vec3 vNormalLocal;
centroid varying vec3 vNormalWorld;
varying vec3 vTurns;    // the normal at the pixel's middle: only to know how much it turns from one to the next
varying highp vec3 vWorld;
varying highp vec2 vUv;
varying highp vec3 vEye;
uniform float uClose;   // 0 in the four views, 1 with one case close up
// The light that the last pass turns into this colour of a file: the other way round of its toScreen.
vec3 kept(vec3 c) {
  c = min(c, vec3(0.985));
  return mix(c, 0.75 - log(1.0 - (max(c, vec3(0.75)) - 0.75) * 4.0) / 2.2, step(0.75, c));
}

// How much of [from, to] a soft window around x sees. Widening it keeps the total light.
float band(float x, float from, float to, float soft) {
  return smoothstep(from - soft, from + soft, x) - smoothstep(to - soft, to + soft, x);
}
// The lights of the room, worked out beforehand for every direction: see ROOM.
uniform samplerCube uRoom;
vec2 lights(vec3 d, float wide) { return textureLod(uRoom, d, log2(wide * 100.0 + 1.0)).rg; }
float room(vec3 d, float wide) { return lights(d, wide).r; }
float lamps(vec3 d, float wide) { return (1.0 - 0.92 * uClose) * lights(d, wide).g; }
vec3 toEye() { return normalize(cameraPosition - vWorld); }
#ifdef LIGHT
// In a lit room an edge is seen by the light that it takes from what is behind, and only where a lamp falls on it by what it gives.
const vec3 WINDOW = vec3(-0.36, 0.62, 0.70); // high at the left, before the shelf
vec4 onLight(float l, vec3 n) {
  // The edges turned to the window are white with it, and those turned away are dark: so each case has both, and they change as it turns.
  float met = smoothstep(0.42, 0.86, dot(n, WINDOW));
  float takes = 0.78 * (1.0 - exp(-l * mix(1.5, 3.2, uClose))) * (1.0 - 0.75 * met);
  float gives = 0.95 * max(smoothstep(mix(0.22, 0.42, uClose), mix(1.05, 1.0, uClose), l), met * smoothstep(0.04, 0.24, l));
  return vec4(vec3(0.105, 0.095, 0.085) * takes + gives, max(takes, gives));
}
#endif
`

/** The room's light on the sheet inside the lid, the same for its paper and for its ink: 1 when it is held straight. */
const ON_SHEET = /* glsl */ `
float onSheet(vec3 n) { return 0.62 + 0.42 * max(dot(n, normalize(vec3(-0.25, 0.35, 0.9))), 0.0); }
`
/** Cover on the disc, its data side, its rim, and paper: the parts light does not go through. */
export const SOLID = {
  vertexShader: VERTEX,
  print: COMMON + /* glsl */ `
uniform sampler2D uPrint;
uniform vec2 uDisc;
uniform float uRadius;
uniform float uSpin;
#ifdef WORN
uniform float uWear;
uniform vec4 uWearSeed;
uniform sampler2D uWearMap;
#endif
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 v = toEye();
  vec2 p = (vLocal.xy - uDisc) / uRadius;
  float r = length(p);
  float c = cos(uSpin), s = sin(uSpin);
  vec2 q = mat2(c, s, -s, c) * p; // to the right, as a disc turns in a player
  vec3 ink = texture2D(uPrint, vec2(q.x, -q.y) * 0.5 + 0.5).rgb;
  float facing = clamp(dot(n, v), 0.0, 1.0);
  // A lacquered print: a wide soft sheen that slides as the disc tilts.
  float sheen = room(normalize(reflect(-v, n) + vec3(0.0, 0.08, 0.0)), 0.25) * (0.01 + 0.25 * pow(1.0 - facing, 4.0));
  vec3 col = kept(ink) + room(normalize(reflect(-v, n) + vec3(0.0, 0.08, 0.0)), 0.25) * 0.25 * pow(1.0 - facing, 4.0);
  // The moulded lip at the rim and the faint ring around the clear centre.
  col *= 1.0 - 0.35 * smoothstep(0.988, 1.0, r);
  col += 0.12 * band(r, 0.302, 0.306, 0.0015);
#ifdef WORN
  if (uWear > 0.30) {
    vec2 duv = mat2(uWearSeed.z, -uWearSeed.w, uWearSeed.w, uWearSeed.z) * (q * 0.72) + uWearSeed.xy + vec2(0.37, 0.61);
    vec4 dtex = texture2D(uWearMap, duv);
    float dCut = 0.98 - uWear * 0.12;
    float dHair = dtex.b * smoothstep(dCut, dCut + 0.12, dtex.a) * smoothstep(0.30, 0.95, uWear) * step(0.34, r) * (1.0 - smoothstep(0.95, 0.99, r));
    if (dHair > 0.01) {
      vec2 wdir = dtex.rg * 2.0 - 1.0;
      vec2 across = vec2(wdir.x * uWearSeed.z + wdir.y * uWearSeed.w, -wdir.x * uWearSeed.w + wdir.y * uWearSeed.z);
      across = mat2(c, -s, s, c) * across;
      vec3 t1 = abs(n.y) < 0.99 ? normalize(vec3(n.z, 0.0, -n.x)) : vec3(1.0, 0.0, 0.0);
      vec3 t2 = cross(n, t1);
      vec3 leaned = normalize(n + 0.35 * (t1 * across.x + t2 * across.y));
      col += dHair * room(reflect(-v, leaned), 0.07) * 0.018;
    }
  }
#endif
  gl_FragColor = vec4(col, 1.0);
}`,
  mirror: COMMON + /* glsl */ `
uniform vec2 uDisc;
uniform float uRadius;
uniform float uSpin;
uniform float uShine;   // 1 all the colours of the track, 0.5 one lamp's, 0 none
#ifdef WORN
uniform float uWear;
uniform vec4 uWearSeed;
uniform sampler2D uWearMap;
#endif
// Colour of one wavelength, in micrometres.
vec3 spectrum(float w) {
  vec3 x = vec3((w - 0.610) / 0.052, (w - 0.545) / 0.045, (w - 0.455) / 0.036);
  vec3 c = max(vec3(0.0), 1.0 - x * x);
  float violet = (w - 0.425) / 0.028;
  c.r += 0.35 * max(0.0, 1.0 - violet * violet);
  return c;
}
// The track is a grating 1.6 micrometres wide: it sends each colour back at its own angle.
vec3 grating(vec3 l, vec3 v, vec3 radial, vec3 around, vec3 n, float strength) {
  vec3 h = l + v;
  // Light only comes back where the track does not turn it aside, which draws a wedge of the disc.
  float w = dot(normalize(h), around);
  float wedge = exp(-w * w * 16.0);
  float path = abs(dot(h, radial)) * 1.6;
  vec3 c = vec3(0.0);
  for (int k = 1; k <= 2; k++) c += spectrum(path / float(k)) / (0.7 + 0.5 * float(k));
  float white = exp(-path * path * 22.0) * 0.55;
  return (c + white) * wedge * strength * step(0.0, dot(n, l));
}
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 v = toEye();
  vec2 p = (vLocal.xy - uDisc) / uRadius;
  float r = length(p);
  // The case's own x and y axes in the world, read from how the surface lies on screen.
  vec3 px = dFdx(vWorld), py = dFdy(vWorld);
  vec2 qx = dFdx(vLocal.xy), qy = dFdy(vLocal.xy);
  float det = qx.x * qy.y - qx.y * qy.x;
  vec3 ax = normalize((px * qy.y - py * qx.y) / det);
  vec3 ay = normalize((py * qx.x - px * qy.x) / det);
  vec2 u = p / max(r, 1e-4);
  vec3 radial = normalize(ax * u.x + ay * u.y);
  vec3 around = normalize(ay * u.x - ax * u.y);
  float facing = clamp(dot(n, v), 0.0, 1.0);
  // Seen from the disc's centre, so the colours fan out in straight wedges.
  vec3 c0 = vWorld - (ax * p.x + ay * p.y) * uRadius;
  vec3 far = normalize(cameraPosition - c0);
  vec3 base = mix(vec3(0.030, 0.031, 0.036), vec3(0.108, 0.118, 0.134), uClose);
  base += mix(0.02, 0.10, uClose) * pow(abs(dot(radial, normalize(vec3(0.75, 0.2, 0.4)))), 6.0);
  vec3 col = base * (0.6 + 0.4 * facing);
  float shine = mix(0.25, 1.0, uClose);
#ifdef LIGHT
  // Aluminium gives back the room it is in, and this one is lit.
  col = (vec3(0.36, 0.37, 0.39) + 0.22 * pow(abs(dot(radial, normalize(vec3(0.75, 0.2, 0.4)))), 6.0)) * (0.7 + 0.3 * facing);
#endif
  // The video settings: none of the colours, or the nearer lamp's only, or both. A whole setting at once, so the card skips them.
  if (uShine > 0.0) col += shine * grating(normalize(vec3(0.35, -0.75, 0.75)), far, radial, around, n, 0.62);
  if (uShine > 0.75) col += shine * grating(normalize(vec3(-0.62, 0.62, 0.65)), far, radial, around, n, 0.34);
  // Data starts after the mirror band, where the pressing plant writes a code in bars.
  float inner = 1.0 - smoothstep(0.342, 0.346, r);
  vec3 ring = vec3(mix(0.02, 0.055, uClose));
  float a = (atan(p.y, p.x) + uSpin) * 57.2958;
  float bars = step(0.45, fract(sin(floor(a / 1.15) * 12.9898) * 43758.5453)) * band(r, 0.298, 0.326, 0.002);
  ring += bars * mix(0.05, 0.22, uClose);
  col = mix(col, ring, inner);
  col *= 1.0 - 0.5 * smoothstep(0.985, 1.0, r);
#ifdef WORN
  if (uWear > 0.25) {
    float cs = cos(uSpin), sn = sin(uSpin);
    vec2 q = mat2(cs, sn, -sn, cs) * p;
    vec2 duv = mat2(uWearSeed.z, -uWearSeed.w, uWearSeed.w, uWearSeed.z) * (q * 0.72) + uWearSeed.xy + vec2(0.71, 0.23);
    vec4 dtex = texture2D(uWearMap, duv);
    float dCut = 0.98 - uWear * 0.14;
    float dHair = dtex.b * smoothstep(dCut, dCut + 0.12, dtex.a) * smoothstep(0.25, 0.95, uWear) * step(0.36, r) * (1.0 - smoothstep(0.95, 0.99, r));
    if (dHair > 0.01) {
      vec2 wdir = dtex.rg * 2.0 - 1.0;
      vec2 across = vec2(wdir.x * uWearSeed.z + wdir.y * uWearSeed.w, -wdir.x * uWearSeed.w + wdir.y * uWearSeed.z);
      across = mat2(cs, -sn, sn, cs) * across;
      vec3 leaned = normalize(n + 0.38 * (ax * across.x + ay * across.y));
      col += dHair * vec3(0.90, 0.94, 1.0) * room(reflect(-v, leaned), 0.07) * 0.028;
    }
  }
#endif
  gl_FragColor = vec4(col, 1.0);
}`,
  edge: COMMON + /* glsl */ `
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 v = toEye();
  if (!gl_FrontFacing) n = -n;
  float wide = min(1.2, length(fwidth(vTurns)));
  float l = room(reflect(-v, n), wide) * 0.28 + room(refract(-v, n, 0.67), wide) * 0.08;
  gl_FragColor = vec4(vec3(0.05) + vec3(0.92, 0.96, 1.0) * l * mix(0.55, 0.35, uClose), 1.0);
}`,
  paper: COMMON + /* glsl */ `
uniform sampler2D uLabel;
#ifdef MANY
varying vec3 vTint;
#endif
uniform float uBlank;
uniform float uWide;
uniform vec4 uPlain;     // the colour it has until its own paper comes, and how much of that
uniform float uLit;      // how much more light it takes than the others
uniform float uCard;     // the paper that is not printed is the black card of the classic skin
#ifdef WORN
uniform float uWear;
uniform vec4 uWearSeed;
uniform sampler2D uWearMap;
#endif
void main() {
  // What is painted may be wider than this side of the strip: its middle is seen, as large as it was painted.
  vec2 size = vec2(textureSize(uLabel, 0));
  float across = (vUv.x - 0.5) * uWide * size.y / (size.x * ${SPINE_TALL}) + 0.5;
  vec4 t = texture2D(uLabel, vec2(across < 0.0 || across > 1.0 ? 0.02 : across, vUv.y));
  if (t.a < 0.5) discard;
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec3 bare = mix(vec3(0.86, 0.82, 0.75), vec3(0.012, 0.0115, 0.011), uCard);
#ifdef LIGHT
  // By day the inside of the card is paper, as the inside of the booklet: as the case turns it is seen beside the spine, and black it was a hole.
  bare = mix(bare, vec3(0.86, 0.77, 0.58), uCard * step(-0.5, vNormalLocal.z));
#endif
  // The strip is folded round the spine and its back is seen beside the words: it is of the same paper, and not a white line next to them.
#ifdef MANY
  vec3 strip = vTint;
#else
  vec3 strip = mix(texture2D(uLabel, vec2(0.04, 0.94)).rgb, uPlain.rgb, uPlain.a);
#endif
  bare = mix(strip * (gl_FrontFacing ? 1.0 : 2.2), bare, uCard);
  bool printed = gl_FrontFacing && (uBlank < 0.5 || uBlank > 1.5);
  vec3 col = uBlank > 1.5 && gl_FrontFacing ? texture2D(uLabel, vec2(0.02, vUv.y)).rgb : printed ? t.rgb : bare;
  if (printed) col = mix(col, uPlain.rgb, uPlain.a);
#ifdef WORN
  if (printed && uWear > 0.0) {
    float wp = pow(uWear, 0.80);
    float sNoise = texture2D(uWearMap, vec2(vUv.x * 0.35 + uWearSeed.x, vUv.y * 1.4 + uWearSeed.y)).a;
    float endDist = min(vUv.y, 1.0 - vUv.y);
    float endReach = (0.04 + 0.09 * wp) * (0.55 + 0.9 * sNoise);
    float endRub = (1.0 - smoothstep(0.0, endReach, endDist)) * wp;
    float foldDist = min(vUv.x, 1.0 - vUv.x);
    float foldRub = (1.0 - smoothstep(0.0, 0.035 + 0.065 * wp, foldDist)) * smoothstep(0.42, 0.82, sNoise) * wp * 0.48;
    // It rubs at the ends and at the folds, and never where the words are.
    float words = (1.0 - smoothstep(0.34, 0.46, abs(across - 0.5))) * smoothstep(0.015, 0.045, endDist);
    float spineRub = clamp(endRub * 0.82 + foldRub, 0.0, 0.82) * (1.0 - words);
    float paperLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    vec3 pulp = mix(vec3(0.34, 0.32, 0.28), vec3(0.74, 0.71, 0.65), smoothstep(0.08, 0.42, paperLuma));
    col = mix(col, pulp, spineRub);
  }
#endif
  float light = 0.62 + 0.42 * max(dot(n, normalize(vec3(-0.25, 0.35, 0.9))), 0.0);
  if (!printed) light *= smoothstep(-0.1, 0.75, dot(n, toEye()));
  if (!gl_FrontFacing) light *= 0.3; // the inside of the folded strip
  // In the hand its paper and its ink are as they were chosen, one to be read on the other.
  gl_FragColor = vec4(printed ? mix(col * light, kept(col), uClose) : col * light * mix(1.0, 0.80, uClose), 1.0);
  gl_FragColor.rgb *= 1.0 + 0.35 * uLit;
}`,
  // The classic skin's booklet: the cover in front, and behind it black card, where the track list is printed.
  front: COMMON + /* glsl */ `
uniform sampler2D uFront;
#ifdef WORN
uniform float uWear;
uniform vec4 uWearSeed;
uniform sampler2D uWearMap;
#endif
void main() {
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  const vec3 inner = vec3(0.009, 0.0088, 0.0085); // black card, under the sheet
  vec3 col = gl_FrontFacing ? texture2D(uFront, vUv).rgb : inner;
#ifdef WORN
  if (gl_FrontFacing && uWear > 0.0) {
    float bNoise = texture2D(uWearMap, vUv * 0.9 + uWearSeed.xy + vec2(0.19, 0.43)).a;
    float bEdge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float bCorner = min(length(vUv), min(length(vUv - vec2(1.0, 0.0)), min(length(vUv - vec2(0.0, 1.0)), length(vUv - vec2(1.0, 1.0)))));
    float bRub = max((1.0 - smoothstep(0.0, (0.010 + 0.026 * uWear) * (0.6 + 0.8 * bNoise), bEdge)) * 0.42,
                     (1.0 - smoothstep(0.0, (0.022 + 0.050 * uWear) * (0.65 + 0.7 * bNoise), bCorner)) * 0.62) * uWear;
    col = mix(col, vec3(0.56, 0.53, 0.47), clamp(bRub * 0.50, 0.0, 0.38));
  }
#endif
  float light = 0.74 + 0.30 * max(dot(n, normalize(vec3(-0.25, 0.35, 0.9))), 0.0);
  gl_FragColor = vec4(gl_FrontFacing ? kept(col) : col * light * mix(1.0, 0.86, uClose), 1.0);
}`,
  // The classic case's tray card, as it is seen from behind through the clear back.
  card: COMMON + /* glsl */ `
void main() {
  vec3 n = normalize(vNormalWorld);
  float light = 0.7 + 0.3 * max(dot(n, normalize(vec3(0.25, 0.35, -0.9))), 0.0);
  gl_FragColor = vec4(vec3(0.014, 0.0135, 0.013) * light * mix(1.0, 0.86, uClose), 1.0);
}`,
  // The track list: ink on the inside of the lid, drawn after the plastic it lies on.
  // The sheet inside the lid: dark paper, matt, with a fine grain, a touch lighter where the light of the room falls on it, and in
  // the shade of the lid's rim at its edge. No wear: it is there for what is written on it.
  sheet: COMMON + ON_SHEET + /* glsl */ `
uniform vec3 uPaper;
uniform float uAside; // whether it is read with the case on its side: the sheet is not quite square
float cell(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float grain(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3.0 - 2.0 * f);
  float fine = 1.0 - smoothstep(0.35, 0.9, max(fwidth(p.x), fwidth(p.y)));
  return fine <= 0.0 ? 0.0 : fine * (mix(mix(cell(i), cell(i + vec2(1.0, 0.0)), f.x), mix(cell(i + vec2(0.0, 1.0)), cell(i + 1.0), f.x), f.y) - 0.5);
}
void main() {
  const vec2 lid = vec2(${PRINT.width}, ${PRINT.height});
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec2 on = vUv * lid;
  // Fibres lie every way, and are longer than they are wide; under them the pulp is uneven, which is what is seen from farther.
  float grains = 0.38 * grain(on * 16.0) + 0.1 * grain(on * 5.0 + 9.0) + 0.5 * grain(on * 26.0) + 0.42 * grain(mat2(0.8, 0.6, -0.6, 0.8) * on * vec2(30.0, 7.0)) + 0.42 * grain(mat2(0.5, -0.87, 0.87, 0.5) * on * vec2(30.0, 7.0) + 40.0);
  float falls = mix(${BRIGHTEST}, 0.62, smoothstep(0.0, 1.3, length(vUv * vec2(0.8, 1.0))));
  vec2 from = uAside * vec2(0.5, -0.5) * (lid.x - lid.y);
  vec2 far = min(on - from, lid - from - on);
  if (length(max(0.3 - far, 0.0)) > 0.3) discard; // its corners are round, as the lid's
  float edge = min(far.x, far.y), shade = mix(0.55, 1.0, smoothstep(0.0, 0.45, edge));
  // It has a thickness: its cut edge takes the light above and at the left, and is dark at the other two sides.
  vec2 near = on - from, off = lid - from - on;
  float line = max(0.035, fwidth(on.x) * 1.2), met = 1.0 - smoothstep(line * 0.6, line, min(near.x, near.y)), away = 1.0 - smoothstep(line * 0.6, line, min(off.x, off.y));
  vec3 col = uPaper * falls * shade * (1.0 + grains) * (1.0 - 0.7 * away) + (uPaper * 5.0 + 0.012) * met * (1.0 - away);
  gl_FragColor = vec4(kept(col * onSheet(n)), 1.0);
}`,
  list: COMMON + ON_SHEET + /* glsl */ `
#ifdef LAST
// Drawn after the last pass, on the screen's own pixels: it brings the light to the screen itself.
vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
// The first tray of a case of two swings out between the eye and the lid. By then its depth is gone, so it is worked out here:
// nothing is read through its disc, and through its plastic a little less.
uniform highp mat4 uLeaf;  // from the world to that tray
uniform float uHangs;    // whether there is one
uniform highp vec2 uDisc;
uniform float uRadius;
float seen() {
  highp vec3 from = (uLeaf * vec4(cameraPosition, 1.0)).xyz, to = (uLeaf * vec4(vWorld, 1.0)).xyz;
  highp float t = (0.16 - from.z) / (to.z - from.z);
  highp vec2 at = mix(from, to, t).xy;
  float r = length(at - uDisc), soft = max(fwidth(r), 0.01);
  float disc = 1.0 - smoothstep(uRadius - soft, uRadius + soft, r);
  float tray = step(abs(at.x), 7.1) * step(abs(at.y), 6.25);
  return 1.0 - uHangs * step(0.0, t) * step(t, 1.0) * max(disc, 0.2 * tray);
}
#endif
uniform sampler2D uList;
uniform vec2 uSlide;     // how far down the list the lid shows, and how long it is, in lids
uniform vec3 uFolds;     // it is painted in strips, one beside the other: how many, how much of the list is in each, and how much more over and under
uniform vec4 uRows[3];   // lines of the list: left, top, width, height
uniform float uLit[3];   // how lit each one is: the one that sounds, the one before it, the one under the hand
uniform vec3 uInks[3];   // of a song, of the title and the song that plays, and of a number
uniform float uInk;
uniform float uHead;     // where the title ends
uniform vec2 uMark;      // a fine rule under the words of the third line: how strong, and how far down the line
uniform float uRolls;    // whether the list slides now
uniform vec4 uTold;      // of the first line, in centimetres: from its corner to the middle of its mark, how large its letters are, and whether it plays, or is paused at 0
uniform vec3 uBars;      // how high its three bars are
float boxed(vec2 p, vec2 half_, float round_, float soft) {
  vec2 q = abs(p) - half_ + round_;
  return 1.0 - smoothstep(-soft, soft, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - round_);
}
float lit(vec2 at, int i) {
  vec2 p = (at - uRows[i].xy) / uRows[i].zw;
  return uLit[i] * step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0);
}
void main() {
  highp vec2 at = vec2(vUv.x, vUv.y + uSlide.x);
  float fold = clamp(floor(at.y / uFolds.y), 0.0, uFolds.x - 1.0);
  highp vec2 strip = 1.0 / vec2(uFolds.x, uFolds.y + 2.0 * uFolds.z);
  // Half a step finer than its size asks for: between two sizes the card would mix in the coarser one.
  vec3 mask = textureGrad(uList, vec2(at.x + fold, at.y - fold * uFolds.y + uFolds.z) * strip, dFdx(vUv) * strip * 0.707, dFdy(vUv) * strip * 0.707).rgb;
  mask *= step(0.0, at.y) * step(at.y, uSlide.y);
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  float light = onSheet(n);
  if (!gl_FrontFacing) light *= 0.35; // the back of the ink
  const vec2 lid = vec2(${PRINT.width}, ${PRINT.height});
  float px = fwidth(vUv.x) * lid.x * 0.75, sounds = max(lit(at, 0), lit(at, 1));
  // From one weight to the other at once: they are not as wide, and half of each is a letter seen twice.
  float heavy = smoothstep(0.42, 0.58, sounds), cover = mix(mask.r, mask.g, heavy);
  vec3 col = mix(uInks[0], uInks[2], min(mask.b / max(mask.r, 0.01), 1.0));
  col = mix(col, uInks[1], max(max(sounds, lit(at, 2)), step(at.y, uHead)));
  // The song that sounds is told by more than its colour: it is heavier, and three bars that move, or the sign of a pause, are where its number was.
  // Only that line is worked out: it is one of many, and all the lid is drawn at each picture.
  vec2 here_ = (at - uRows[0].xy) * lid;
  if (uTold.x > 0.0) {
    if (lit(at, 0) > 0.0 && here_.x < uTold.x + uTold.z * 0.5) {
      vec2 g = (here_ - uTold.xy) / uTold.z;
      vec3 tall = 0.14 + 0.60 * uBars;
      float bars = 0.0, soft = px / uTold.z;
      for (int i = 0; i < 3; i++) bars = max(bars, boxed(g - vec2(float(i - 1) * 0.27, 0.36 - tall[i] * 0.5), vec2(0.09, tall[i] * 0.5), 0.03, soft));
      cover = mix(cover, mix(boxed(vec2(abs(g.x) - 0.18, g.y), vec2(0.095, 0.34), 0.03, soft), bars, uTold.w), smoothstep(0.42, 0.58, uLit[0]));
    }
  }
  vec2 under = (at - uRows[2].xy) * lid;
  float rule = uMark.x * uLit[2] * step(0.0, under.x) * step(under.x, uRows[2].z * lid.x) * (1.0 - smoothstep(-px, px, abs(under.y - uMark.y) - 0.014));
  col = mix(col, uInks[1], rule * (1.0 - cover));
  cover = max(cover, rule);
  if (uSlide.y > 1.0) {
    // It goes on past the end where it fades; and while it slides, a mark at the right says where in the whole of it this is.
    vec2 on = vUv * lid;
    vec2 left = clamp(vec2(uSlide.x, uSlide.y - 1.0 - uSlide.x) * lid.y / 0.8, 0.0, 1.0);
    cover *= mix(1.0, smoothstep(0.0, 1.1, on.y), left.x) * mix(1.0, smoothstep(0.0, 1.5, lid.y - on.y), left.y);
    if (uRolls > 0.0) {
      const float ends = 0.5;
      vec2 part = ends + (lid.y - 2.0 * ends) * clamp(vec2(uSlide.x, uSlide.x + 1.0) / uSlide.y, 0.0, 1.0);
      float bar = uRolls * (1.0 - smoothstep(-px, px, length(vec2(on.x - lid.x + 0.24, on.y - clamp(on.y, part.x, part.y))) - 0.022));
      col = mix(col, uInks[2], bar);
      cover = max(cover, bar);
    }
  }
  gl_FragColor = vec4(col * light, cover * uInk);
#ifdef LAST
  gl_FragColor.rgb = toScreen(gl_FragColor.rgb);
  gl_FragColor.a *= seen();
#endif
}`,
  // Two marks round the disc that come and go: how far the track is, and the volume.
  gauge: COMMON + /* glsl */ `
uniform vec2 uDisc;
uniform float uRoll;     // how far the case lies on its side: the top stays the top
uniform float uRing;     // the track's radius
uniform vec4 uGauge;     // the track's share gone by, how much that shows, the volume, how much that shows
float line(float r, float at, float width) {
  float px = fwidth(r);
  return 1.0 - smoothstep(max(width, 0.55 * px), max(width, 0.55 * px) + px, abs(r - at));
}
void main() {
  float c = cos(uRoll), s = sin(uRoll);
  vec2 p = mat2(c, s, -s, c) * (vLocal.xy - uDisc);
  float r = length(p);
  float gone = atan(-p.x, -p.y) / 6.2831853 + 0.5; // from the top, to the right
  float track = line(r, uRing, 0.014) * (gone < uGauge.x ? 0.85 : 0.13);
  // A bead where the track is: what a hand takes to move it.
  float turn = uGauge.x * 6.2831853, off = length(p - uRing * vec2(sin(turn), cos(turn)));
  track = max(track, 1.0 - smoothstep(0.1, 0.1 + fwidth(r), off)) * uGauge.y;
  float a = atan(p.y, p.x) / 0.96 + 0.5; // a short arc on the right, full at its top
  float volume = line(r, 6.03, 0.026) * step(0.0, a) * step(a, 1.0) * (a < uGauge.z ? 0.9 : 0.2) * uGauge.w;
#ifdef LIGHT
  gl_FragColor = vec4(vec3(0.0116, 0.0086, 0.0160), max(track, volume));
#else
  gl_FragColor = vec4(vec3(0.80, 0.78, 0.72), max(track, volume));
#endif
}`
}

/**
 * Before GLASS, for a telephone's card, which works out half as many digits twice as fast: enough for light, and what says
 * where a thing is keeps them all. Hairlines too faint for a screen to show are let be.
 */
export const HALF = 'precision mediump float;\nprecision mediump samplerCube;\n#define HAIR 0.03\n'

/**
 * The plastic, drawn twice per piece: first `LINES`, added on top of what is there, so the far
 * bevels show; then the surface itself, which bends what lies behind it (a copy of the picture so
 * far) and adds its reflections. `FACE`: for the large flat faces, most of a case's pixels, where
 * nearly all of it comes to nothing; they have no lines.
 */
export const GLASS = {
  vertexShader: VERTEX,
  fragmentShader: COMMON + /* glsl */ `
// The window where there is no print: over paper it needs more to be seen than over black.
#ifdef LIGHT
#define PANE_BARE 0.17
#else
#define PANE_BARE 0.085
#endif
#define SPINE_GLINT 0.1
#ifndef HAIR
#define HAIR 0.0
#endif
varying float vEdged;
uniform sampler2D uBehind;
uniform sampler2D uHairlines;
uniform highp vec2 uSize;
uniform highp vec2 uDisc;
uniform float uBend;    // how far the picture behind shifts, in picture heights
uniform float uTint;
uniform float uDim;     // how much the top and bottom walls hold back: a row of them seen from above would burn out
uniform float uFocus;   // the case a hand on the keyboard is on
uniform float uBooklet; // a printed booklet under this lid
#ifdef WORN
uniform float uWear;
uniform vec4 uWearSeed;
uniform sampler2D uWearMap;
#endif
void main() {
  vec3 n = normalize(vNormalWorld);
  vec3 local = normalize(vNormalLocal);
  if (!gl_FrontFacing) { n = -n; local = -local; }
#ifndef FACE
  vec3 turns = vTurns;
  float hub = 1.0 - smoothstep(0.80, 0.86, length(vLocal.xy - uDisc));
  vec3 crooked = sin(vLocal.yzx * vec3(9.0, 14.0, 11.0) + vLocal.zxy * 12.0) * 0.6 * hub * (1.0 - smoothstep(0.9, 1.0, abs(local.z)));
  n = normalize(n + crooked);
  turns += crooked;
#endif
  vec3 v = toEye();
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
  // Flat walls let you read what is under them; bevels and curves act as prisms.
#ifdef FACE
  const float wide = 0.0, thin = 0.0, flatness = 1.0, plate = 1.0;
#else
  float wide = min(1.2, length(fwidth(turns)));
  float thin = smoothstep(0.15, 0.7, wide);
  // A part whose edges have ribbons: one too thin to be seen as a shape is here only the end of the flat side by it.
  float given = vEdged * (1.0 - smoothstep(0.985, 0.9995, max(abs(local.x), max(abs(local.y), abs(local.z)))));
  float flatness = smoothstep(0.965, 0.998, max(abs(local.x), max(abs(local.y), abs(local.z))));
  flatness = mix(flatness, 0.25, thin);
  float plate = smoothstep(0.94, 0.999, abs(local.z)) * (1.0 - thin);
  flatness = mix(flatness, 1.0, given);
  plate = mix(plate, 1.0, given);
#endif
  vec3 refl = reflect(-v, n);
  vec3 bent = refract(-v, n, 0.67);
#ifdef LINES
  float curve = 1.0 - flatness;
  float l = room(refl, wide) * (0.10 + fresnel) + room(bent, wide) * 0.09;
  float wall = (1.0 - plate) * flatness;
  // The hub is dark plastic with a few splinters of light.
  l *= mix(1.0, 0.3, hub);
  l = l * (curve * 2.8 + wall * 0.04) + curve * 0.5 * pow(1.0 - facing, 4.0);
  l += lamps(refl, wide) * fresnel * wall * smoothstep(0.9, 0.99, abs(local.y));
  l = l * (1.0 + 0.9 * uFocus) + uFocus * (0.16 * curve + 0.10 * thin) * (1.0 - hub);
  l *= 1.0 - uDim * smoothstep(0.9, 0.99, abs(local.y)) * (1.0 - thin);
  l *= 1.0 - given;
#ifdef LIGHT
  gl_FragColor = onLight(l, n);
#else
  gl_FragColor = vec4(vec3(0.95, 0.98, 1.0) * l * mix(1.0, 0.45, uClose), 1.0);
#endif
#else
#ifndef PLAIN
  vec2 at = gl_FragCoord.xy / uSize;
  vec2 shift = -(mat3(viewMatrix) * n).xy * uBend * mix(1.0, 2.6, (1.0 - flatness) * (1.0 - thin));
  shift.x *= uSize.y / uSize.x;
  // There is no picture past its edge: near it, plastic bends in what there is.
  vec2 edge = mix(at, 1.0 - at, step(0.0, shift));
  shift *= min(vec2(1.0), edge / (2.0 * abs(shift) + 1e-5));
  float split = 0.02 * (1.0 - plate);
  vec3 behind = vec3(
    texture2D(uBehind, at + shift * (1.0 - split)).r,
    texture2D(uBehind, at + shift).g,
    texture2D(uBehind, at + shift * (1.0 + split)).b);
#endif
#ifdef FACE
  vec3 glow = vec3(0.96, 0.985, 1.0) * room(refl, wide) * fresnel;
  float through = 1.0 - uTint;
  vec3 col = glow * mix(1.0, 0.30, uClose);
#else
  // Side walls are long paths through plastic: they carry the light of the room more than the view.
  float side = 1.0 - plate;
  float shelfLight = smoothstep(0.9, 0.99, abs(local.y));
  // What would be multiplied by nothing is not worked out: on a flat face, most of it.
  vec3 glow = vec3(0.96, 0.985, 1.0) * ((side > 0.0 ? (room(bent, wide) * 0.05 + 0.006) * side : 0.0) + (room(refl, wide) + (shelfLight > 0.0 ? lamps(refl, wide) * shelfLight : 0.0)) * (fresnel + 0.10 * (1.0 - flatness)));
  glow *= 1.0 - uDim * smoothstep(0.9, 0.99, abs(local.y)) * (1.0 - thin);
  glow *= 1.0 - given; // what it catches is in its ribbon
  // How much of what is behind comes through, and the light of its own.
#ifdef LIGHT
  float through = (1.0 - uTint * 0.35) * mix(1.0, mix(mix(0.6, 0.74, uClose), mix(0.3, 0.5, uClose), smoothstep(0.3, 0.9, abs(local.y)) * (1.0 - thin)), side);
#else
  float through = (1.0 - uTint) * mix(1.0, mix(0.55, 0.22, smoothstep(0.3, 0.9, abs(local.y)) * (1.0 - thin)), side);
#endif
  // Over the paper of the spine the plastic is clear, as over a cover: its words are read through it.
  float spine = side * (1.0 - smoothstep(-6.98, -6.86, vLocal.x)) * (1.0 - smoothstep(5.6, 5.8, abs(vLocal.y))) * smoothstep(0.7, 0.95, abs(local.x));
  through = mix(through, 1.0, spine);
  glow *= 1.0 - 0.8 * spine;
  vec3 col = glow * mix(1.0, 0.30, uClose);
  // The rounded ends of the spine look through to the lamps instead of bending the label into a smear.
  float end = smoothstep(0.12, 0.45, abs(local.y)) * smoothstep(0.2, 0.5, abs(local.x)) * (1.0 - thin) * smoothstep(0.80, 0.96, abs(normalize(vEye).x));
#ifdef LIGHT
  through = mix(through, 0.3, end);
#else
  through = mix(through, 0.12, end);
#endif
  if (end > 0.0) col = mix(col, vec3(lamps(-v, wide) * 0.30), end);
#endif
  // The plastic's own veil: a broad, weak reflection of the lit room in front of it.
  float across0 = smoothstep(-9.0, 9.0, vLocal.x * 0.7 + vLocal.y * 0.7);
  float veil = mix(0.032, 0.0085, uClose) * (0.7 + 0.9 * (1.0 - facing)) * mix(0.75, 1.75, across0);
  // What of the print is behind this point of the sheet, seen from here: over it the plastic has no light of its own and takes none.
  float art = 0.0;
  vec3 e = normalize(vEye);
  if (e.z > 0.05) {
    vec2 on = vLocal.xy - e.xy / e.z * (vLocal.z - mix(0.16, 0.497, uBooklet)) - uDisc;
    art = uBooklet > 0.5 ? 1.0 - smoothstep(5.80, 5.86, max(abs(on.x), abs(on.y))) : (1.0 - smoothstep(5.60, 5.68, length(on))) * smoothstep(1.70, 1.76, length(on));
    art *= plate;
  }
  through = mix(through, 1.0, art);
  // The front of the case, but over the spine only a trace: its title is small and has to be read at any turn.
  float outer = plate * smoothstep(0.53, 0.59, vLocal.z) * step(0.05, e.z);
  outer *= mix(SPINE_GLINT, 1.0, smoothstep(-5.75, -5.45, vLocal.x));
  col += glow * outer * uClose * 0.9; // the room's lamps, as it is turned: in the hand they were held back to a third
  // A window behind who looks, of a wide pane and a narrow one: at the edge at rest, and over the case as it turns.
  float az = atan(refl.x, refl.z) - refl.y * 0.45;
  float pane = band(az, 0.40, 0.50, 0.006) + 0.6 * band(az, 0.525, 0.56, 0.006);
  col += outer * vec3(0.93, 0.97, 1.0) * pane * mix(PANE_BARE, 0.085, art);
  col += plate * vec3(1.0, 0.95, 0.88) * veil * (1.0 - art);
#ifdef LIGHT
  // By day there is a window high at the left, and a flat side gives some of it back.
  float window = max(0.0, dot(refl, WINDOW));
  col += plate * vec3(1.0, 0.99, 0.96) * (0.07 * window * window * window * window * (0.45 + 0.55 * across0)) * (1.0 - art);
#endif
  // The clear lid catches a soft reflection over a booklet without tinting its ink.
  col += plate * uBooklet * vec3(0.96, 0.98, 1.0) * room(refl, 0.35) * 0.025 * (1.0 - art);
  // No scratch goes over the words of the spine, from the front nor from its side: they have to be read.
  float clean = 1.0 - (1.0 - smoothstep(-5.80, -5.65, vLocal.x)) * (1.0 - smoothstep(5.55, 5.85, abs(vLocal.y))) * mix(1.0, smoothstep(-7.04, -6.88, vLocal.x), step(0.5, abs(local.z)));
  // Hairlines only light up when the light runs across them.
  vec3 hair = texture2D(uHairlines, vLocal.xy / 9.0 + 0.31).rgb;
  hair.b *= clean;
  if (plate * hair.b > HAIR) {
    vec2 across = hair.rg * 2.0 - 1.0;
    vec3 leaned = normalize(n + 0.32 * vec3(across, 0.0));
    float caught = room(reflect(-v, leaned), 0.15) + 0.10;
    col += plate * hair.b * caught * mix(0.16, 0.10, uClose);
  }
#ifdef WORN
  if (uWear > 0.0) {
    float wp = pow(uWear, 0.80);
    // Only outer front/back faces accumulate face scuffs and hairlines; the protected interior stays clean.
    float outerFace = plate * smoothstep(0.53, 0.59, abs(vLocal.z));
    outerFace *= clean;
    // Shared wear map, offset and rotated by this album's fixed seed so its marks only grow and never move.
    vec2 wpos = (vLocal.xy + vLocal.z * vec2(1.7, 1.3)) / 13.5;
    vec2 wuv = mat2(uWearSeed.z, -uWearSeed.w, uWearSeed.w, uWearSeed.z) * wpos + uWearSeed.xy;
    vec4 wtex = texture2D(uWearMap, wuv);
    // Real rub zones: outer edges, lower half (shelf slide), near the spine, and finger-open right edge.
    float lower = 1.0 - smoothstep(-5.8, 1.8, vLocal.y);
    float openSide = smoothstep(2.6, 6.9, vLocal.x);
    float spineSide = 1.0 - smoothstep(-6.9, -2.8, vLocal.x);
    float perim = smoothstep(0.42, 0.98, max(abs(vLocal.x) / 7.1, abs(vLocal.y) / 6.2));
    float rubZone = min(1.0, max(max(perim, lower * 0.72), max(openSide * 0.85, spineSide * 0.78)));
    float order = wtex.a * 0.64 + rubZone * 0.36;

    // 1. Primary cue: frosted, whitened corners and a soft broken pale line along the outer edges.
    float exOuter = smoothstep(5.65, 7.06, abs(vLocal.x));
    float exHinge = 1.0 - smoothstep(0.0, 0.90, abs(vLocal.x + 5.6));
    float eyOuter = smoothstep(4.75, 6.16, abs(vLocal.y));
    float rimLineX = smoothstep(6.74, 7.06, abs(vLocal.x));
    float rimLineY = smoothstep(5.84, 6.16, abs(vLocal.y));
    float rimLineHinge = (1.0 - smoothstep(0.0, 0.28, abs(vLocal.x + 5.6))) * smoothstep(0.45, 0.59, vLocal.z);
    // Organic broken modulation along edges so even at wear 1 the pale edge line stays broken rather than a solid halo.
    float edgeBreak = smoothstep(0.76 - wp * 0.54, 1.04 - wp * 0.54, wtex.a);
    float cornerBreak = smoothstep(0.74 - wp * 0.68, 1.06 - wp * 0.68, wtex.a);
    float cornerMask = max(exOuter * eyOuter, exHinge * eyOuter * 0.72) * (0.44 + 0.56 * cornerBreak) * wp;
    float edgeLine = max(max(rimLineX, rimLineY), rimLineHinge * 0.70) * (0.06 + 0.94 * edgeBreak) * wp;
    float wallFrost = (1.0 - plate) * max(exOuter, eyOuter) * (0.10 + 0.90 * edgeBreak) * wp;
    float onOuter = max(outerFace, (1.0 - plate) * clean);
    float frost = onOuter * clamp(cornerMask * 1.18 + edgeLine * 0.74 + wallFrost * 0.48, 0.0, 1.0);

    // 2. Secondary cue: large, very soft hazy satin scuffs across handling zones of the outer face.
    float scuff = outerFace * smoothstep(1.04 - wp * 0.96, 1.04 - wp * 0.96 + 0.40, order) * wp * (0.28 + 0.72 * rubZone);
    if (frost + scuff > 0.002) {
      float broadRoom = room(refl, 0.60);
      // Frosted polystyrene scatters light diffusely as well as broadly, creating unmistakable whitened corners & pale rim.
      vec3 frostCol = vec3(0.86, 0.87, 0.89);
      float frostLit = (0.14 + 0.24 * broadRoom + 0.16 * (1.0 - facing)) * mix(1.05, 0.95, uClose);
      col += frostCol * frost * frostLit;
      through *= 1.0 - frost * 0.34;
      // Large, very soft cloudy scuffs: subtle satin haze that stays clean and keeps covers readable.
      float scuffLit = (0.022 + 0.095 * broadRoom * (0.55 + 0.45 * (1.0 - facing)) + 0.028 * (1.0 - facing)) * mix(1.05, 0.92, uClose);
      col += vec3(0.92, 0.92, 0.91) * scuff * scuffLit;
      through *= 1.0 - scuff * 0.14;
    }

    // 3. Tertiary cue: long, very fine hairlines in loose crossing groups that nearly vanish until light runs along them.
    float onset = smoothstep(0.0, 0.04, uWear);
    float cut = 1.02 - wp * 1.06;
    float hairVis = wtex.b * smoothstep(cut, cut + 0.32, order) * onset;
    if (outerFace * hairVis > HAIR) {
      vec2 wdir = wtex.rg * 2.0 - 1.0;
      vec2 across = vec2(wdir.x * uWearSeed.z + wdir.y * uWearSeed.w, -wdir.x * uWearSeed.w + wdir.y * uWearSeed.z);
      vec3 t1 = abs(n.y) < 0.99 ? normalize(vec3(n.z, 0.0, -n.x)) : vec3(1.0, 0.0, 0.0);
      vec3 t2 = cross(n, t1);
      vec3 leaned = normalize(n + 0.48 * (t1 * across.x + t2 * across.y));
      // Tight specular lobe: hairlines nearly vanish in dark angles and glint sharply when a light panel runs along them.
      float caught = room(reflect(-v, leaned), 0.06);
      float sweep = caught * smoothstep(0.18, 0.85, caught);
      col += outerFace * hairVis * vec3(0.96, 0.98, 1.0) * sweep * mix(0.14, 0.11, uClose);
    }
  }
#endif
#ifdef PLAIN
  gl_FragColor = vec4(col, through);
#else
  gl_FragColor = vec4(behind * through + col, 1.0);
#endif
#endif
}`
}

/**
 * The rounded edges of a case as ribbons along them, added on top like LINES: see bevels.js. One is as wide as the edge
 * is seen, and never less than a pixel, softly to nothing on each side: wherever it falls on the pixels, as much of it
 * lights them. Nearer the eye, where an edge is wide enough to be seen as a shape, the plastic itself draws it.
 */
/** What a case leaves on a light wall behind it: a warm shade, deep where it is near and wide where it is not, a little lower than the case, for the lamps are above. */
export const SHADE = {
  vertexShader: /* glsl */ `
uniform vec4 uBox;     // its middle and its half size
uniform float uDeep;   // how far behind the middle of the case it is
varying vec2 vAt;
void main() {
  vAt = position.xy * (uBox.zw + 7.0);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(uBox.xy + vAt, uDeep, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform vec4 uBox;
uniform float uRound;
uniform float uMuch;
uniform float uClear;  // how much of the light goes through the case
varying vec2 vAt;
float far(vec2 p, float r) {
  vec2 q = abs(p) - uBox.zw + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  float wide = 1.0 - smoothstep(-3.0, 5.2, far(vAt + vec2(0.0, 1.3), max(uRound, 2.0)));
  float near = 1.0 - smoothstep(-0.5, 1.0, far(vAt + vec2(0.0, 0.22), max(uRound, 0.3)));
  // Light goes through a clear case, and gathers shade only by its walls.
  float under = 1.0 - uClear * (1.0 - smoothstep(-0.8, 0.1, far(vAt, 0.6)));
  if (uRound > 0.0) under *= mix(0.25, 1.0, smoothstep(1.2, 2.4, length(vAt))); // and through the hole of a disc
  gl_FragColor = vec4(0.072, 0.048, 0.024, uMuch * under * (1.0 - (1.0 - 0.42 * wide * wide) * (1.0 - 0.34 * near * near)));
}`
}

export const RIBBON = {
  vertexShader: MANY + /* glsl */ `
const float LEAST = ${LEAST}, LIT = ${LIT};
attribute vec3 along;
attribute float reach;
uniform vec2 uSize;
varying vec3 vWorld;
varying vec3 vTurned;
varying float vAside;   // pixels from the line
varying float vWide;    // pixels the edge is seen wide
varying float vShelfCorner;
void main() {
  vec4 here = modelMatrix * vec4(position, 1.0);
  vShelfCorner = smoothstep(5.4, 7.0, abs(position.x)) * smoothstep(4.5, 6.1, abs(position.y));
  vWorld = here.xyz;
  vec3 way = mat3(modelMatrix) * along;
  vTurned = normalize(mat3(modelMatrix) * normal);
  mat4 see = projectionMatrix * viewMatrix;
  vec4 at = see * here;
  vec4 on = see * vec4(way, 0.0);
  // Where the line goes on the screen, and across it.
  vec2 goes = (on.xy * at.w - at.xy * on.w) * uSize;
  goes = dot(goes, goes) > 1e-12 ? normalize(goes) : vec2(1.0, 0.0);
  vec2 aside = vec2(-goes.y, goes.x);
  float r = abs(reach);
  // From where one flat side ends to where the other starts.
  vec4 over = see * vec4(cross(way, vTurned) * r * 1.414, 0.0);
  vec2 chord = (over.xy * at.w - at.xy * over.w) / (at.w * at.w) * uSize * 0.5;
  vWide = max(abs(dot(chord, aside)), r * 0.3 * projectionMatrix[1][1] * uSize.y * 0.5 / at.w);
  vAside = sign(reach) * (max(vWide * LIT, LEAST) * 0.5 + 1.5);
  gl_Position = at + vec4(aside * vAside / uSize * 2.0 * at.w, 0.0, 0.0);
}`,
  fragmentShader: COMMON + /* glsl */ `
const float LEAST = ${LEAST}, LIT = ${LIT};
varying vec3 vTurned;
varying float vAside;
varying float vWide;
varying float vShelfCorner;
uniform float uShelfFrost;
uniform float uFocus;
void main() {
  float thin = ${THIN('1.57 / vWide')}; // an edge is a quarter of a turn
  vec3 v = toEye();
  vec3 n = normalize(vTurned);
  if (dot(n, v) < 0.0) n = -n;
  float facing = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
  float l = room(reflect(-v, n), 1.2) * (0.10 + fresnel) + room(refract(-v, n, 0.67), 1.2) * 0.09;
  l = l * 4.9 + 0.05 + 0.375 * pow(1.0 - facing, 4.0);
  l = l * (1.0 + 0.9 * uFocus) + uFocus * 0.22;
  l += uShelfFrost * (0.06 + 0.18 * vShelfCorner);
  float wide = max(vWide * LIT, LEAST);
  float here = clamp(wide * 0.5 + 0.5 - abs(vAside), 0.0, 1.0) * min(1.0, vWide / wide);
#ifdef LIGHT
  gl_FragColor = onLight(l * 0.8, n) * thin * here;
#else
  gl_FragColor = vec4(vec3(0.95, 0.98, 1.0) * l * thin * here * mix(1.0, 0.45, uClose), 1.0);
#endif
}`
}

const FULL = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`

export const BEFORE = {
  vertexShader: FULL,
  fragmentShader: /* glsl */ `
uniform sampler2D uBefore;
uniform vec2 uSize;
uniform float uGone;
void main() { gl_FragColor = vec4(texture2D(uBefore, gl_FragCoord.xy / uSize).rgb, uGone); }`
}

export const BLUR = {
  vertexShader: FULL,
  fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uStep;
void main() {
  vec3 c = texture2D(uFrom, vUv).rgb * 0.1964826;
  c += (texture2D(uFrom, vUv + uStep * 1.4117647).rgb + texture2D(uFrom, vUv - uStep * 1.4117647).rgb) * 0.2969069;
  c += (texture2D(uFrom, vUv + uStep * 3.2941176).rgb + texture2D(uFrom, vUv - uStep * 3.2941176).rgb) * 0.0944704;
  c += (texture2D(uFrom, vUv + uStep * 5.1764706).rgb + texture2D(uFrom, vUv - uStep * 5.1764706).rgb) * 0.0103814;
  gl_FragColor = vec4(c, 1.0);
}`
}

/** Half a step of noise on the screen's own pixels, so a dark gradient does not band. */
const GRAIN = /* glsl */ `
float grain() { return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; }`

/** Last pass: the edges of the picture go soft and milky. The ground is left as it is. */
export const FINISH = {
  vertexShader: FULL,
  fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform sampler2D uSharp;
uniform sampler2D uSoft;
uniform vec2 uTexel;
uniform float uFade;
uniform float uMist;
uniform vec3 uZoom;      // how much closer, and how far the picture has moved
uniform vec2 uPart;      // how much of uSharp has the picture, from its first corner
uniform vec2 uLast;      // and the middle of its last pixel
uniform float uBehind;   // whether there is something behind the cases, and not black
uniform vec3 uGround;    // the page's own colour, which the picture goes into
${GRAIN}
vec3 toScreen(vec3 c) {
  vec3 rolled = 0.75 + 0.25 * (1.0 - exp(-(c - 0.75) * 2.2));
  c = mix(c, rolled, step(0.75, c));
  return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
#ifdef PHONE
  // Never more pixels than the canvas has, so one look is enough.
  vec3 sharp = texture2D(uSharp, min(vUv * uPart, uLast)).rgb;
  vec3 soft = uMist > 0.0 ? texture2D(uSoft, vUv).rgb : vec3(0.0);
#else
  vec2 o = uTexel * 0.5;
  vec3 sharp = 0.25 * (texture2D(uSharp, vUv + o).rgb + texture2D(uSharp, vUv - o).rgb
    + texture2D(uSharp, vUv + vec2(o.x, -o.y)).rgb + texture2D(uSharp, vUv + vec2(-o.x, o.y)).rgb);
  vec3 soft = texture2D(uSoft, vUv).rgb;
#endif
  // This point in the picture without the zoom. Farther than normal the picture is all there is: its edges are the screen's.
  vec2 whole = uZoom.x < 1.0 ? vUv * 2.0 - 1.0 : (vUv * 2.0 - 1.0 - uZoom.yz) / uZoom.x;
  float d = length(whole * vec2(0.80, 1.0));
  float mist = uMist * smoothstep(0.86, 1.22, d);
  // Mostly inside the case's own outline: the room around it stays as it is.
#ifdef LIGHT
  vec3 none = vec3(0.0);
#else
  vec3 none = uGround;
#endif
  soft = none + (soft - none) * mix(0.3, 1.0, smoothstep(0.0, 0.02, dot(max(sharp - none, 0.0), vec3(0.333))));
  // The milk is the plastic's: what is behind, darker than any case, has none.
  float cover = smoothstep(0.045 * uBehind, 0.05 + 0.06 * uBehind, dot(max(soft - none, 0.0), vec3(0.333)));
  vec3 col = mix(sharp, soft, mist);
#ifndef LIGHT
  col = mix(col, col * 0.85 + 0.05, mist * cover);
#endif
  col = mix(uGround, col, uFade);
  gl_FragColor = vec4(toScreen(col) + grain(), 1.0);
}`
}

/**
 * The finished picture on a screen with more pixels than were drawn. Each pixel looks at the twelve round
 * it, finds which way the edge there runs, and mixes them along it and not across: a thin line stays a
 * line, without steps. It is never past the four nearest, so no edge gets a halo and nothing glitters when
 * it moves. It works on the colours as the eye has them. The way of doing it is AMD's: the EASU pass of
 * FidelityFX Super Resolution 1, whose licence is in licenses/fsr1.txt.
 */
export const STRETCH = {
  vertexShader: FULL,
  fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform sampler2D uFrom;
uniform vec2 uDrawn;     // the pixels that were drawn
uniform float uEdge;     // how much of the edge that stretching takes is given back
uniform bool uSimply;    // only mixed, for a card that is waking
${GRAIN}
vec2 way = vec2(0.0);
float sure = 0.0;
// What a drawn pixel says of the edge, from the light of the ones above, left, right and below, with its share w.
void ask(float w, float above, float left, float here, float right, float below) {
  vec2 rise = vec2(right - left, below - above);
  vec2 most = max(abs(vec2(right, below) - here), abs(here - vec2(left, above)));
  vec2 k = clamp(abs(rise) / max(most, 1e-5), 0.0, 1.0);
  way += rise * w;
  sure += dot(k, k) * w;
}
float light(vec3 c) { return dot(c, vec3(0.5, 1.0, 0.5)); }
void main() {
  if (uSimply) {
    gl_FragColor = vec4(texture2D(uFrom, vUv).rgb + grain(), 1.0);
    return;
  }
  vec2 p = vUv * uDrawn - 0.5;
  vec2 f = fract(p);
  ivec2 at = ivec2(floor(p)), last = ivec2(uDrawn) - 1;
  // Four by four, without the corners.
  #define LOOK(x, y) texelFetch(uFrom, clamp(at + ivec2(x, y), ivec2(0), last), 0).rgb
  vec3 b = LOOK(0, -1), c = LOOK(1, -1);
  vec3 e = LOOK(-1, 0), g0 = LOOK(0, 0), g1 = LOOK(1, 0), h = LOOK(2, 0);
  vec3 i = LOOK(-1, 1), g2 = LOOK(0, 1), g3 = LOOK(1, 1), l = LOOK(2, 1);
  vec3 n = LOOK(0, 2), o = LOOK(1, 2);
  float l0 = light(g0), l1 = light(g1), l2 = light(g2), l3 = light(g3);
  ask((1.0 - f.x) * (1.0 - f.y), light(b), light(e), l0, l1, l2);
  ask(f.x * (1.0 - f.y), light(c), l0, l1, light(h), l3);
  ask((1.0 - f.x) * f.y, l0, light(i), l2, l3, light(n));
  ask(f.x * f.y, l1, l2, l3, light(l), light(o));
  float size = dot(way, way);
  way = size < 3e-5 ? vec2(1.0, 0.0) : way / sqrt(size);
  sure *= 0.5;
  sure *= sure;
  // The surer the edge, the longer the mix along it and the narrower across.
  vec2 reach = vec2(1.0 + (1.0 / max(abs(way.x), abs(way.y)) - 1.0) * sure, 1.0 - 0.5 * sure);
  float lobe = 0.5 - 0.29 * sure;
  vec4 sum = vec4(0.0);
  #define MIX(colour, right, up) { vec2 d = vec2(right, up) - f; d = vec2(dot(d, way), dot(d, vec2(-way.y, way.x))) * reach; \
    float r = min(dot(d, d), 1.0 / lobe), inner = 0.4 * r - 1.0, outer = lobe * r - 1.0; \
    sum += vec4(colour, 1.0) * (1.5625 * inner * inner - 0.5625) * outer * outer; }
  MIX(b, 0.0, -1.0) MIX(c, 1.0, -1.0) MIX(e, -1.0, 0.0) MIX(g0, 0.0, 0.0) MIX(g1, 1.0, 0.0) MIX(h, 2.0, 0.0)
  MIX(i, -1.0, 1.0) MIX(g2, 0.0, 1.0) MIX(g3, 1.0, 1.0) MIX(l, 2.0, 1.0) MIX(n, 0.0, 2.0) MIX(o, 1.0, 2.0)
  vec3 col = sum.rgb / sum.a;
  col += uEdge * (col - mix(mix(g0, g1, f.x), mix(g2, g3, f.x), f.y));
  col = clamp(col, min(min(g0, g1), min(g2, g3)), max(max(g0, g1), max(g2, g3)));
  gl_FragColor = vec4(col + grain(), 1.0);
}`
}
