// The light each disc of Serpent stands on, the mark that holds the highest it was, and the floor they are
// seen in. It is drawn on the finished picture, and the discs are not touched: no light falls on them.

import { INK, isLight, parts } from './theme.js'

const MOST = 32
const SIDE = 2 // pixels of the picture that one of the floor's copy has, each way

/** In half heights of the picture: `uRoom` is half a disc, half a column, the floor, and how many pixels there are in one. */
const SHARED = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec4 uRoom;`
const COLUMN = `${SHARED}
uniform vec4 uDiscs[${MOST}];   // its middle, how bright it is, and how much of it there is
uniform vec4 uColours[${MOST}]; // its colour, and how high its mark is
out vec2 at;
flat out vec4 disc;
flat out vec4 colour;
void main() {
  disc = uDiscs[gl_InstanceID];
  colour = uColours[gl_InstanceID];
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  at = vec2(disc.x + (k.x * 2.0 - 1.0) * uRoom.y, mix(uRoom.z, max(disc.y, colour.a) + uRoom.x * 1.6, k.y));
  gl_Position = vec4(at * uRoom.w * 2.0 / uSize, 0, 1);
}`
/** @param {boolean} byDay */
const LIGHT = (byDay) => `${SHARED}
in vec2 at;
flat in vec4 disc;
flat in vec4 colour;
out vec4 light;
void main() {
  float r = uRoom.x;
  float px = 1.0 / uRoom.w;
  vec2 p = at - disc.xy;
  float d = length(p);
  float out_ = smoothstep(r, r + 1.5 * px, d);
  // Narrow at the floor, as wide as the disc where it holds it.
  float tall = max(disc.y - uRoom.z, 1e-3);
  float h = clamp((at.y - uRoom.z) / tall, 0.0, 1.0);
  float wide = r * mix(0.34, 0.62, h);
  float beam = exp(-p.x * p.x / (wide * wide) * 1.4) * step(at.y, disc.y) * (0.09 + 0.75 * h * h);
  float foot = exp(-(at.y - uRoom.z) / (0.12 * r)) * exp(-p.x * p.x / (r * r) * 2.6) * 0.6;
  float rim = exp(-max(d - r, 0.0) / (0.10 * r)) * 0.20;
  vec3 c = colour.rgb * (beam + rim + foot) * disc.z * out_;
  // The mark is a cap that fits the disc, left where the disc was.
  vec2 q = at - vec2(disc.x, colour.a);
  float a = abs(atan(q.x, q.y));
  float line = max(0.022 * r, 0.75 * px);
  float cap = 1.0 - smoothstep(line, line + px, abs(length(q) - 1.14 * r));
  cap *= 1.0 - smoothstep(0.55, 0.80, a);
  // On the floor there is nothing to hold.
  cap *= smoothstep(1.2, 1.9, (colour.a - uRoom.z) / r);
  c += mix(colour.rgb, vec3(1.0, 0.95, 0.87), 0.75) * cap * 0.9 * disc.w * disc.w * disc.w;
  // Between two columns nothing of one is cut by the other.
  c *= 1.0 - smoothstep(0.86 * uRoom.y, uRoom.y, abs(p.x));
${byDay ? `
  // On a light page there is no more light to give: it is a wash of the disc's colour, as of ink in water, and the mark is ink.
  vec3 pure = colour.rgb / max(max(colour.r, colour.g), max(colour.b, 1e-3));
  float wash = min(0.8, 1.0 - exp(-(beam * 2.6 + rim * 1.6 + foot * 1.5) * disc.z)) * out_;
  wash *= 1.0 - smoothstep(0.86 * uRoom.y, uRoom.y, abs(p.x));
  c = mix((vec3(1.0) - pure * 0.92) * wash, vec3(${parts(INK).map((v) => (1 - v).toFixed(3)).join(', ')}), cap * 0.7 * disc.w * disc.w);` : ''}
  light = vec4(c * disc.w, 0);
}`
const WHOLE = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`
/** @param {boolean} byDay */
const FLOOR = (byDay) => `${SHARED}
uniform sampler2D uUp;
uniform float uThere;
out vec4 light;
void main() {
  float floor_ = uSize.y * 0.5 + uRoom.z * uRoom.w;
  float down = floor_ - gl_FragCoord.y;
  float far = down / uRoom.w;
  vec2 up = vec2(gl_FragCoord.x, floor_ + down);
  // The further from the floor, the softer it is seen in it.
  vec3 c = vec3(0);
  float soft = 1.0 + far * 0.035 * uRoom.w;
  for (int i = -2; i <= 2; i++) for (int j = -1; j <= 1; j++) c += texture(uUp, ${byDay ? 'vec2(up.x + float(i) * soft, max(up.y + float(j) * soft, floor_ + 3.0))' : '(up + vec2(i, j) * soft)'} / uSize).rgb;
  c /= 15.0;
  ${byDay ? 'c = max(vec3(0), vec3(0.902, 0.839, 0.671) - c); light = vec4(c * 0.42 * exp(-far / 0.16) * uThere, 0);' : 'light = vec4(c * mix(c, vec3(1), 0.35) * 0.7 * exp(-far / 0.16) * uThere, 0);'}
}`

/** @param {import('three').WebGLRenderer} renderer whose picture it is drawn on, once it is finished */
export function createBeams(renderer) {
  const gl = /** @type {WebGL2RenderingContext} */ (renderer.getContext())
  const program = (/** @type {string} */ vertex, /** @type {string} */ fragment) => {
    const p = gl.createProgram()
    for (const [kind, text] of /** @type {const} */ ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]])) {
      const shader = /** @type {WebGLShader} */ (gl.createShader(kind))
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(p, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'beams')
    /** @type {Map<string, WebGLUniformLocation | null>} */
    const places = new Map()
    const at = (/** @type {string} */ name) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(p, name))
      return places.get(name) ?? null
    }
    return { p, at }
  }
  const drawn = (/** @type {boolean} */ byDay) => ({ byDay, light: program(COLUMN, LIGHT(byDay)), floor: program(WHOLE, FLOOR(byDay)) })
  const make = () => ({ ...drawn(isLight()), none: gl.createVertexArray(), texture: gl.createTexture(), frame: gl.createFramebuffer(), width: 0, height: 0 })
  /** @type {ReturnType<typeof make> | null} */
  let made = null
  // The card was taken away: with it, all that was made.
  renderer.domElement.addEventListener('webglcontextlost', () => (made = null))

  /** @param {{ x: number, y: number, glow: number, mark: number, there: number, colour: number[] }[]} discs @param {{ disc: number, pitch: number }} room @param {number} floor the middle of a disc that is on it */
  function draw(discs, room, floor) {
    const most = Math.max(0, ...discs.map((d) => d.there))
    if (gl.isContextLost() || most < 0.004) return
    made ??= make()
    if (made.byDay !== isLight()) {
      for (const { p } of [made.light, made.floor]) gl.deleteProgram(p)
      Object.assign(made, drawn(isLight()))
    }
    const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
    const { light, floor: below, none, texture, frame } = made
    const base = floor - room.disc * 0.56
    const set = (/** @type {typeof light} */ { p, at }) => {
      gl.useProgram(p)
      gl.uniform2f(at('uSize'), width, height)
      gl.uniform4f(at('uRoom'), room.disc / 2, room.pitch / 2, base, height / 2)
    }
    for (const what of [gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(what)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.bindVertexArray(none)
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    // On a light page it takes instead of giving.
    if (made.byDay) gl.blendFunc(gl.ZERO, gl.ONE_MINUS_SRC_COLOR)
    else gl.blendFunc(gl.ONE, gl.ONE)
    gl.colorMask(true, true, true, false)
    set(light)
    gl.uniform4fv(light.at('uDiscs'), discs.flatMap((d) => [d.x, d.y, d.glow, d.there]))
    gl.uniform4fv(light.at('uColours'), discs.flatMap((d) => [...d.colour, d.mark]))
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, discs.length)

    // What stands on the floor is seen in it, the nearest the most.
    const up = Math.round((base + 1) * (height / 2))
    const tall = Math.min(height, 2 * up) - up
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.bindSampler(0, null)
    if (made.width !== width || made.height !== height) {
      Object.assign(made, { width, height })
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, Math.ceil(width / SIDE), Math.ceil(height / SIDE), 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      for (const what of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, what, gl.LINEAR)
      for (const what of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, what, gl.CLAMP_TO_EDGE)
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame)
    gl.colorMask(true, true, true, true)
    gl.blitFramebuffer(0, up, width, up + tall, 0, Math.round(up / SIDE), Math.ceil(width / SIDE), Math.round((up + tall) / SIDE), gl.COLOR_BUFFER_BIT, gl.LINEAR)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.colorMask(true, true, true, false)
    set(below)
    gl.uniform1i(below.at('uUp'), 0)
    gl.uniform1f(below.at('uThere'), most)
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(0, 0, width, up)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.disable(gl.SCISSOR_TEST)
    gl.colorMask(true, true, true, true)
    renderer.resetState()
  }
  return { draw, /** Makes its programs before they are needed. */ warm: () => void (made ??= make()) }
}

/** A cover's own colour: of its pixels, the liveliest, at full light. @param {ArrayLike<number>} data four numbers a pixel @returns {[number, number, number]} */
export function colourOf(data) {
  const sum = [0, 0, 0]
  const step = Math.max(1, Math.floor(data.length / 4 / 1500)) * 4
  let all = 1e-6
  for (let i = 0; i < data.length; i += step) {
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    const most = Math.max(r, g, b)
    const share = ((most - Math.min(r, g, b)) / 255) ** 2 * (most / 255) + 0.002
    all += share
    sum[0] += r * share
    sum[1] += g * share
    sum[2] += b * share
  }
  const most = Math.max(...sum, all)
  return /** @type {[number, number, number]} */ (sum.map((v) => 0.12 + (0.88 * v) / most))
}
