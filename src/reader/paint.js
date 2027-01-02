// Draws the open book: each sheet is a mesh that the graphics card bends as sheet.js says, with a page on each side.
// WebGL by itself, without three.js: one mesh and one shader are all there is.
import { seeded } from '../art.js'
import { isSoftware } from '../quality.js'
import { CREAM, isLight, NIGHT, parts } from '../theme.js'
import { fromFor, pointAt, reach } from './sheet.js'

/** A page as it is on the card: `tex`, as sharp as the screen; `layer`, its small version; with neither, paper that waits for what is printed on it. @typedef {{ tex?: WebGLTexture, layer?: number }} Print */
/** One side of a sheet: what is printed, where on the paper (across from the spine, down, width, height, from 0 to 1), and which part of the picture, from where and how much. @typedef {{ print: Print, box: [number, number, number, number], part: [number, number] }} Side */
/** @typedef {{ edge: number, along: number, tilt: number, hold: number, front: Side | null, back: Side | null, through: boolean, order: number }} Leaf `through`: the back is the front, seen through the paper */
/**
 * @typedef {{
 *   leaves: Leaf[], spine: number, top: number, width: number, height: number, way: number, two: boolean,
 *   thick: [number, number], sheets?: [number, number], gutter?: number, closer: { size: number, x: number, y: number }, light: number, clip: [number, number] | null, dots: number, extras: boolean, part: number
 * }} Scene in pixels of the canvas. `way`: 1 when the next page is at the right; `thick`: of the pages on each side, read and to read; `sheets`: sheets remaining on each side; `gutter`: spine fold shadow depth; `light`: how warm and dim, from 0 to 1;
 *   `dots`: pixels of the canvas in one of the page's; `extras` and `part`: see pace.js
 */

const [ACROSS, DOWN] = [56, 10]
export const SMALL = { width: 200, height: 288 } // pixels of a page's small version

// The pages go down into the spine: how deep, and how far from it that begins, in widths of a page.
const SPINE = `
const float DEEP = 0.05, WIDE = 0.055;`
// The lamp over the book: warm, from above and the left, as the hand that reads does not cover it.
const LAMP = `
vec3 warmth(float light) { return mix(vec3(1.0), vec3(0.8, 0.68, 0.5), light); }
float lamp(vec2 at, vec2 drawn, float light) {
  vec2 d = (at / drawn - vec2(0.36, 0.7)) * vec2(min(1.6, drawn.x / drawn.y), 1.0);
  return 1.0 + 0.035 * light - (0.08 + 0.18 * light) * dot(d, d); // with the light off no paper is whiter than it is
}`

const VERTEX = `#version 300 es
precision highp float;${SPINE}
in vec2 at;
uniform vec4 sheet; // spine, top, width, height
uniform vec4 bend; // from, along, tilt, hold
uniform vec3 closer;
uniform vec2 screen;
uniform float way, order;
out vec2 paper;
out float angle, over;
const float PI = 3.14159265;
void main() {
  float s = at.x, along = bend.y, r = along / PI;
  float from = bend.x + bend.z * (at.y - bend.w) * sheet.w / sheet.z;
  if (bend.z != 0.0) from = min(from, 1.0);
  float begins = max(0.0, from), first = PI * clamp((begins - from) / along, 0.0, 1.0);
  angle = PI * clamp((s - from) / along, 0.0, 1.0);
  vec2 p; // across and up, in widths
  if (s <= begins) { angle = first; p = s * vec2(cos(first), sin(first)); }
  else p = vec2(begins + r * (sin(angle) - sin(first)) - max(0.0, s - max(begins, from + along)), r * (cos(first) - cos(angle)));
  over = p.x;
  p.y -= DEEP * exp(-s / WIDE);
  paper = at;
  vec2 o = vec2(sheet.x + way * p.x * sheet.z, sheet.y + at.y * sheet.w + bend.z * (s - p.x) * sheet.z);
  vec2 middle = screen * 0.5;
  o = middle + (o - middle) * (3.4 / (3.4 - p.y)); // seen from above, so what is higher is larger
  o = middle + (o - middle) * closer.x + closer.yz;
  gl_Position = vec4(o.x / screen.x * 2.0 - 1.0, 1.0 - o.y / screen.y * 2.0, -p.y * 0.8 - order, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;${SPINE}${LAMP}
in vec2 paper;
in float angle, over;
uniform sampler2D front, back, fibre;
uniform sampler2DArray small;
uniform vec2 kinds; // of the front and the back: -2 none, -1 its own picture, or its place among the small ones
uniform vec4 frontBox, backBox;
uniform vec4 parts;
uniform vec4 shade; // where the shadow of the page above begins, how it leans, how dark, and to which side
uniform vec4 look; // light, how much of the spine is seen, through, extras
uniform vec2 empty; // how much is seen of paper with nothing on it, and of what is left round a picture that is smaller
uniform vec2 drawn, grain; // the pixels there are, which may be fewer than the canvas's; how many times the fibre goes in a page
uniform float way, proportion;
out vec4 colour;
const vec3 BLANK = vec3(0.95, 0.935, 0.9);
vec4 print(sampler2D own, float kind, vec4 box, vec2 part, float turned) {
  vec2 at = (paper - box.xy) / box.zw;
  // The very edge of the paper can come out a hair past it, and it is still paper.
  if (kind < -1.5 || any(lessThan(at, vec2(-0.004))) || any(greaterThan(at, vec2(1.004)))) return vec4(BLANK, kind < -1.5 ? -1.0 : 0.0);
  at = clamp(at, 0.0, 1.0);
  if (turned * way < 0.0) at.x = 1.0 - at.x; // the spine is at the right of that side
  at.x = part.x + at.x * part.y;
  return vec4(kind < -0.5 ? texture(own, at).rgb : texture(small, vec3(at, kind)).rgb, 1.0);
}
void main() {
  float facing = cos(angle), lit = 1.0, air = smoothstep(0.02, 0.25, sin(angle));
  vec4 ink;
  if (facing >= 0.0) {
    ink = print(front, kinds.x, frontBox, parts.xy, 1.0);
    lit = clamp(facing + 0.36 * sin(angle), 0.22, 1.08);
  } else if (look.z > 0.5) {
    ink = print(front, kinds.x, frontBox, parts.xy, 1.0);
    if (ink.a > 0.5) ink.rgb = mix(vec3(0.93, 0.9, 0.84), ink.rgb, 0.2);
    lit = mix(0.42, 1.0, smoothstep(0.0, 1.0, -facing));
  } else {
    ink = print(back, kinds.y, backBox, parts.zw, -1.0);
    lit = mix(0.42, 1.0, smoothstep(0.0, 1.0, -facing));
  }
  float solid = ink.a > 0.5 ? 1.0 : ink.a < -0.5 ? empty.x : empty.y;
  if (solid <= 0.0) discard;
  if (look.w > 0.5) {
    // With the light behind it, a little of what is printed on the other side is seen.
    if (air > 0.0 && look.z < 0.5) {
      vec4 other = facing >= 0.0 ? print(back, kinds.y, backBox, parts.zw, -1.0) : print(front, kinds.x, frontBox, parts.xy, 1.0);
      if (other.a > 0.5) ink.rgb *= 1.0 - 0.2 * air * (1.0 - dot(other.rgb, vec3(0.3, 0.59, 0.11)));
    }
    // On the white of the paper more than on the ink, which has to stay as it was drawn.
    ink.rgb *= 1.0 + (texture(fibre, paper * grain).r - 0.5) * 0.085 * (0.35 + 0.65 * ink.g);
  }
  if (shade.z > 0.0) {
    float away = (over - shade.x - shade.y * (paper.y - 0.5) * proportion) * shade.w;
    lit *= 1.0 - shade.z * exp(-max(away, 0.0) * 8.0);
  }
  // Down into the spine: the side that looks at the lamp is lighter on its way, and at the bottom there is no light.
  float down = exp(-paper.x / WIDE), side = way * sign(facing), lies = facing * facing;
  lit *= 1.0 + look.y * (lies * side * 0.13 * down * (1.0 - down) * 4.0 * 0.5 - 0.56 * exp(-paper.x / 0.026) - 0.13 * exp(-paper.x / 0.15));
  // The free edge is cut, and turns away.
  lit *= 1.0 - 0.1 * smoothstep(0.985, 1.0, paper.x);
  colour = vec4(ink.rgb * lit * lamp(gl_FragCoord.xy, drawn, look.x) * warmth(look.x), solid);
}`

// The pages under the one that is seen, by their edges: each ends where it ends, and they go down to the table.
const EDGES = `#version 300 es
precision highp float;${LAMP}
in vec2 on;
uniform vec4 look; // light
uniform vec4 stripe; // how many pages are told apart; at which side; how tall, in pixels; how far in the last of them is, in pixels
uniform vec2 drawn;
out vec4 colour;
float chance(float n) { return fract(sin(n * 12.9898 + stripe.y) * 43758.5453); }
void main() {
  float outer = stripe.y > 0.0 ? on.x : 1.0 - on.x;
  // Counted from the table: the ones that stay do not move as others go.
  float place = (1.0 - outer) * stripe.x, n = floor(place), own = chance(n);
  float inset = (0.25 + 0.75 * outer + 0.35 * own) * stripe.w, y = min(on.y, 1.0 - on.y) * stripe.z;
  if (y < inset) discard;
  float between = smoothstep(0.0, 0.35, fract(place)) * (n > 0.0 && mod(n, 7.0) < 0.5 ? 0.82 : 1.0);
  float lit = (0.66 + 0.2 * own) * mix(0.72, 1.0, between) * mix(1.0, 0.6, outer) * (1.0 - 0.45 * exp(-outer * stripe.x * 0.8));
  colour = vec4(vec3(0.93, 0.895, 0.83) * lit * lamp(gl_FragCoord.xy, drawn, look.x) * warmth(look.x), 1.0);
}`
// What the book lies on, with the light of the lamp and the shadow of the book.
/** @param {boolean} byDay */
const TABLE = (byDay) => `#version 300 es
precision highp float;
in vec2 on;
uniform vec2 screen;
uniform vec4 book; // its middle, and half of what it takes, in pixels
uniform vec3 room;
uniform vec4 look; // light, and how large a page's width is
out vec4 colour;
void main() {
  vec2 p = vec2(on.x, on.y) * screen;
  float near = length(max(abs(p - book.xy - look.y * vec2(0.012, 0.016)) - book.zw, 0.0)) / look.y;
  float dark = 0.62 * exp(-near * 26.0) + 0.3 * exp(-near * 7.0);
  float speck = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
${byDay ? `
  // By day there is no lamp: the page's own cream, and a wide warm shadow.
  vec2 d = (vec2(on.x, 1.0 - on.y) - vec2(0.36, 0.7)) * vec2(min(1.6, screen.x / screen.y), 1.0);
  float pool = exp(-dot(d, d) * 2.2);
  dark = 0.42 * exp(-near * 22.0) + 0.3 * exp(-near * 5.0);
  colour = vec4(room * (0.985 + 0.03 * pool) * (1.0 - dark * vec3(0.46, 0.54, 0.64)) + speck / 255.0, 1.0);` : `
  // By night it is the ground the shelf has, for a book to open and shut without a change of it.
  dark = 0.34 * exp(-near * 22.0) + 0.2 * exp(-near * 6.0);
  colour = vec4(room * (1.0 - dark) + speck / 255.0, 1.0);`}
}`
const FLAT = `#version 300 es
in vec2 at;
uniform vec4 box;
uniform vec2 screen;
uniform vec3 closer;
out vec2 on;
void main() {
  on = at;
  vec2 middle = screen * 0.5;
  vec2 o = middle + (box.xy + at * box.zw - middle) * closer.x + closer.yz;
  gl_Position = vec4(o.x / screen.x * 2.0 - 1.0, 1.0 - o.y / screen.y * 2.0, 0.99, 1.0);
}`

/** What is around the book: the colour of the page, by day and by night. @returns {[number, number, number]} */
const roomOf = () => parts(isLight() ? CREAM : NIGHT)

/** How many points the fibre of the paper has each way before it begins again. */
const FIBRE = 128
/** Uncoated paper from near: threads one over another, each a little lighter or darker than the rest. @returns {Uint8Array<ArrayBuffer>} */
function fibres() {
  const chance = seeded('fibre')
  const high = new Float32Array(FIBRE * FIBRE).map(() => (chance() - 0.5) * 34)
  for (let i = 0; i < 620; i++) {
    let [x, y, turn] = [chance() * FIBRE, chance() * FIBRE, chance() * Math.PI * 2]
    const [much, long] = [(chance() - 0.5) * 62, 5 + chance() * 20]
    for (let k = 0; k < long; k++) {
      high[(Math.floor(y + FIBRE) % FIBRE) * FIBRE + (Math.floor(x + FIBRE) % FIBRE)] += much * Math.sin((Math.PI * k) / long)
      turn += (chance() - 0.5) * 0.5
      x = (x + Math.cos(turn) + FIBRE) % FIBRE
      y = (y + Math.sin(turn) + FIBRE) % FIBRE
    }
  }
  return Uint8Array.from(high, (v) => Math.max(0, Math.min(255, Math.round(128 + v))))
}

/** What draws a book, without its pages. @typedef {ReturnType<typeof createDesk>} Desk */
/** The one that no book lies on: made while a volume is in the hand, and kept from one book to the next. @type {Desk | null} */
let spare = null
/** Milliseconds from when nobody is about to read until it is let go: that stops a telephone for a quarter of a second, and the shelf still changes. */
const CLEARS = 2000
/** @type {ReturnType<typeof setTimeout> | undefined} */
let clears

/** The programs take the card some time, which nobody waits for if they are asked for before the book opens. @param {boolean} smooth */
export function prepareDesk(smooth) {
  clearTimeout(clears)
  if (spare && spare.smooth === smooth && !spare.gl.isContextLost()) return
  spare?.letGo()
  spare = createDesk(smooth)
}
/** Nobody is about to read: it goes in a while, unless a volume is taken in the hand meanwhile. */
export function clearDesk() {
  clearTimeout(clears)
  clears = setTimeout(() => {
    spare?.letGo()
    spare = null
  }, CLEARS)
}

/** @param {boolean} smooth */
function createDesk(smooth) {
  const canvas = document.createElement('canvas')
  const gl = /** @type {WebGL2RenderingContext} */ (canvas.getContext('webgl2', { alpha: false, antialias: smooth, powerPreference: 'low-power' }))
  if (!gl) throw new Error('no-webgl')

  /** @param {string} vertex @param {string} fragment */
  function program(vertex, fragment) {
    const made = gl.createProgram()
    for (const [type, text] of /** @type {[number, string][]} */ ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]])) {
      const shader = /** @type {WebGLShader} */ (gl.createShader(type))
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(made, shader)
    }
    gl.bindAttribLocation(made, 0, 'at')
    gl.linkProgram(made)
    return made
  }
  /** Waits for it, if it is not there yet. @param {WebGLProgram} made */
  function finished(made) {
    if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`The page's shader: ${gl.getProgramInfoLog(made)}`)
    /** @type {Record<string, WebGLUniformLocation | null>} */
    const names = {}
    for (let i = 0; i < (gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS) ?? 0); i++) {
      const { name } = /** @type {WebGLActiveInfo} */ (gl.getActiveUniform(made, i))
      names[name] = gl.getUniformLocation(made, name)
    }
    return { made, at: names }
  }
  const soft = (/** @type {number} */ kind) => {
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }
  function make() {
    const programs = [program(VERTEX, FRAGMENT), program(FLAT, EDGES), program(FLAT, TABLE(isLight()))]
    const points = Array.from({ length: (ACROSS + 1) * (DOWN + 1) }, (_, i) => [(i % (ACROSS + 1)) / ACROSS, Math.floor(i / (ACROSS + 1)) / DOWN]).flat()
    const corners = Array.from({ length: ACROSS * DOWN }, (_, i) => {
      const a = i + Math.floor(i / ACROSS)
      return [a, a + 1, a + ACROSS + 1, a + 1, a + ACROSS + 2, a + ACROSS + 1]
    }).flat()
    const mesh = gl.createVertexArray()
    gl.bindVertexArray(mesh)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(corners), gl.STATIC_DRAW)
    const square = gl.createVertexArray()
    gl.bindVertexArray(square)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const fibre = gl.createTexture()
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, fibre)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, FIBRE, FIBRE, 0, gl.RED, gl.UNSIGNED_BYTE, fibres())
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
    gl.generateMipmap(gl.TEXTURE_2D)
    // What a side with no picture of its own is given, as the back of a page where they go one by one: a card warns of each drawing that has nothing there.
    const blank = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, blank)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    soft(gl.TEXTURE_2D)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    return { programs, byDay: isLight(), blank, mesh, square, corners: corners.length, less: /** @type {{ width: number, height: number, target: WebGLFramebuffer, colour: WebGLRenderbuffer, depth: WebGLRenderbuffer } | null} */ (null) }
  }
  let kit = make()
  /** The table goes with the theme, and this one can be from before it changed. */
  function table() {
    if (kit.byDay !== isLight()) {
      gl.deleteProgram(kit.programs[2])
      kit.byDay = isLight()
      kit.programs[2] = program(FLAT, TABLE(kit.byDay))
    }
    return finished(kit.programs[2])
  }
  const card = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    canvas, gl, smooth, soft, table, software: isSoftware(String(gl.getParameter(card ? card.UNMASKED_RENDERER_WEBGL : gl.RENDERER))),
    /** With room for the small version of so many pages. @param {number} layers */
    lay(layers) {
      const on = table()
      const [bent, edges] = kit.programs.map(finished)
      gl.useProgram(bent.made)
      ;['front', 'back', 'small', 'fibre'].forEach((name, i) => gl.uniform1i(bent.at[name], i))
      const small = gl.createTexture()
      gl.activeTexture(gl.TEXTURE2)
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, small)
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGB565, SMALL.width, SMALL.height, layers)
      soft(gl.TEXTURE_2D_ARRAY)
      return { ...kit, bent, edges, table: on, small }
    },
    again: () => { kit = make() },
    letGo: () => gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/** Rows of a page that go to the card at a time. */
const STRIP = 128
/** @param {{ smooth?: boolean, layers: number, lost?: () => void, back?: () => void }} how `layers`: for how many small pages there has to be room */
export function createPainter({ smooth = false, layers, lost, back }) {
  prepareDesk(smooth)
  const desk = /** @type {Desk} */ (spare)
  spare = null
  const { canvas, gl, soft } = desk
  let kit = desk.lay(layers)
  let away = false
  const pages = /** @type {Set<WebGLTexture>} */ (new Set())
  const book = new AbortController()
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    away = true
    lost?.()
  }, { signal: book.signal })
  canvas.addEventListener('webglcontextrestored', () => {
    away = false
    pages.clear()
    desk.again()
    kit = desk.lay(layers)
    back?.()
  }, { signal: book.signal })

  /** Where a picture with fewer pixels is drawn, to be stretched over the canvas. @param {number} width @param {number} height */
  function fewer(width, height) {
    let to = kit.less
    if (!to) {
      to = kit.less = { width: 0, height: 0, target: gl.createFramebuffer(), colour: gl.createRenderbuffer(), depth: gl.createRenderbuffer() }
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.target)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, to.colour)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, to.depth)
    }
    if (to.width !== width || to.height !== height) {
      Object.assign(to, { width, height })
      gl.bindRenderbuffer(gl.RENDERBUFFER, to.colour)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, width, height)
      gl.bindRenderbuffer(gl.RENDERBUFFER, to.depth)
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.target)
  }

  return {
    canvas,
    most: Math.min(4096, /** @type {number} */ (gl.getParameter(gl.MAX_TEXTURE_SIZE))),
    /** Puts a page on the card. @param {ImageBitmap} picture */
    page(picture) {
      if (away) return null
      const tex = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, picture.width, picture.height)
      // In strips: whole, it asks for a passing room of twice its size, which stays taken for as long as the desk does, and takes this thread twice as long.
      for (let y = 0; y < picture.height; y += STRIP) {
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, picture.width, Math.min(STRIP, picture.height - y), gl.RGBA, gl.UNSIGNED_BYTE, picture)
      }
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
      soft(gl.TEXTURE_2D)
      pages.add(tex)
      return tex
    },
    /** @param {ImageBitmap} picture @param {number} layer */
    small(picture, layer) {
      if (away) return
      gl.activeTexture(gl.TEXTURE2)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, SMALL.width, SMALL.height, 1, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, picture)
    },
    /** @param {WebGLTexture} tex */
    drop(tex) {
      pages.delete(tex)
      gl.deleteTexture(tex)
    },
    /** Nothing is drawn for a while: until something is, the card is not told of what was let go. */
    rest: () => gl.flush(),

    /** @param {Scene} scene */
    draw({ leaves, spine, top, width, height, way, two, thick, sheets, gutter = 1, closer, light, clip, dots, extras, part }) {
      if (away) return
      if (kit.byDay !== isLight()) Object.assign(kit, { table: desk.table(), byDay: isLight() })
      const { bent, edges, table, blank, mesh, square, corners } = kit
      const room = roomOf()
      // A canvas of many samples takes no stretched picture: those are of screens that have pixels to spare.
      const less = part < 1 && !smooth
      const [wide, tall] = less ? [Math.round(canvas.width * part), Math.round(canvas.height * part)] : [canvas.width, canvas.height]
      if (less) fewer(wide, tall)
      gl.viewport(0, 0, wide, tall)
      gl.disable(gl.SCISSOR_TEST)
      gl.clearColor(...room, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.bindVertexArray(square)
      const [read, left] = way > 0 ? thick : [thick[1], thick[0]] // of the pages at the left, and at the right
      const [readSheets, leftSheets] = way > 0 ? (sheets ?? [999, 999]) : [sheets?.[1] ?? 999, sheets?.[0] ?? 999]
      /** Whether there is a page lying at the left, and at the right. */
      const lies = [way > 0, way < 0].map((turned) => leaves.some((l) => (turned ? two && l.edge <= -1 && l.back : l.edge >= 1 && l.front)))
      if (clip) {
        // One page at a time: what is turned goes away past the spine, and does not lie down beside it.
        const k = wide / canvas.width
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(Math.round(clip[0] * k), 0, Math.round((clip[1] - clip[0]) * k), tall)
      }
      gl.useProgram(edges.made)
      gl.uniform2f(edges.at.screen, canvas.width, canvas.height)
      gl.uniform2f(edges.at.drawn, wide, tall)
      gl.uniform3f(edges.at.closer, closer.size, closer.x, closer.y)
      gl.uniform4f(edges.at.look, light, 0, 0, 0)
      ;[read, left].forEach((many, right) => {
        if (many < 0.25 || !lies[right]) return
        const count = right ? leftSheets : readSheets
        gl.uniform4f(edges.at.box, right ? spine + width : spine - width - many, top, many, height)
        // More would be closer together than the pixels are, and never more than the sheets on this side.
        gl.uniform4f(edges.at.stripe, Math.max(1, Math.min(count, Math.round(many / (1.7 * dots)))), right ? 1 : -1, height, Math.min(1.6 * dots, many * 0.35))
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      })
      gl.useProgram(bent.made)
      gl.bindVertexArray(mesh)
      gl.uniform2f(bent.at.screen, canvas.width, canvas.height)
      gl.uniform2f(bent.at.drawn, wide, tall)
      gl.uniform2f(bent.at.grain, width / dots / FIBRE, height / dots / FIBRE)
      gl.uniform4f(bent.at.sheet, spine, top, width, height)
      gl.uniform3f(bent.at.closer, closer.size, closer.x, closer.y)
      gl.uniform1f(bent.at.way, way)
      gl.uniform1f(bent.at.proportion, height / width)
      const bends = leaves.map((leaf) => ({ ...leaf, from: fromFor(leaf.edge, leaf.along) }))
      // From the ones underneath to the ones on top: what lies flat, and then each side from the table up.
      const above = (/** @type {typeof bends[number]} */ l) => (Math.abs(l.edge) >= 1 ? -2 : -Math.abs(l.edge))
      const upwards = [...bends].sort((a, b) => above(a) - above(b))
      const inAir = bends.filter((l) => l.edge > -1 && l.edge < 1)
      for (const leaf of upwards) {
        const { edge, along, tilt, hold, from, front, back: behind, through, order } = leaf
        const flat = edge >= 1 || edge <= -1
        gl.uniform4f(bent.at.bend, from, along, tilt, hold)
        gl.uniform1f(bent.at.order, order)
        // One page at a time, the spine is at the edge of the screen, and there is less of it.
        gl.uniform4f(bent.at.look, light, (two ? 1 : 0.5) * gutter, through ? 1 : 0, extras ? 1 : 0)
        // Of a book that lies open the paper is seen round a smaller picture. By itself, under one the next page may be larger:
        // it comes into sight as this one is lifted, and not at once.
        const lies = flat && (edge >= 1 ? front : behind)
        const waits = lies && !lies.print.tex && lies.print.layer === undefined
        gl.uniform2f(bent.at.empty, flat && !waits ? 0 : 1, two ? 1 : flat ? 0 : Math.min(1, Math.max(0, (Math.abs(edge) - 0.78) / 0.2)))
        const kind = (/** @type {Side | null} */ side) => (!side ? -2 : side.print.tex ? -1 : side.print.layer ?? -2)
        gl.uniform2f(bent.at.kinds, kind(front), kind(behind))
        gl.uniform4f(bent.at.frontBox, ...(front?.box ?? /** @type {const} */ ([0, 0, 1, 1])))
        gl.uniform4f(bent.at.backBox, ...(behind?.box ?? /** @type {const} */ ([0, 0, 1, 1])))
        gl.uniform4f(bent.at.parts, ...(front?.part ?? /** @type {const} */ ([0, 1])), ...(behind?.part ?? /** @type {const} */ ([0, 1])))
        ;[front, behind].forEach((side, i) => {
          gl.activeTexture(i ? gl.TEXTURE1 : gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, side?.print.tex || blank)
        })
        // The shadow on what lies flat, of the nearest page above it.
        const over = edge >= 1 ? inAir[inAir.length - 1] : edge <= -1 ? inAir[0] : null
        if (over) {
          const reaches = edge >= 1 ? reach(over.from, over.along) : Math.min(0, pointAt(1, over.from, over.along).x)
          const high = 1 - Math.abs(over.edge)
          gl.uniform4f(bent.at.shade, reaches, over.tilt, 0.5 * Math.min(1, high * 2.2), edge >= 1 ? 1 : -1)
        } else gl.uniform4f(bent.at.shade, 0, 0, 0, 1)
        gl.drawElements(gl.TRIANGLES, corners, gl.UNSIGNED_SHORT, 0)
      }
      // The table comes last, for the card to leave out what the book is over: covering the whole canvas took longer than the book.
      gl.disable(gl.SCISSOR_TEST)
      gl.bindVertexArray(square)
      gl.depthRange(1, 1)
      gl.useProgram(table.made)
      gl.uniform2f(table.at.screen, canvas.width, canvas.height)
      gl.uniform3f(table.at.closer, 1, 0, 0)
      gl.uniform4f(table.at.box, 0, 0, canvas.width, canvas.height)
      gl.uniform3f(table.at.room, ...room)
      gl.uniform4f(table.at.look, light, width * closer.size, 0, 0)
      const ends = [spine - (lies[0] ? width + read : 0), spine + (lies[1] ? width + left : 0)].map((x) => (x - canvas.width / 2) * closer.size + canvas.width / 2 + closer.x)
      const middle = (top + height / 2 - canvas.height / 2) * closer.size + canvas.height / 2 + closer.y
      gl.uniform4f(table.at.book, (ends[0] + ends[1]) / 2, middle, (ends[1] - ends[0]) / 2, (height / 2) * closer.size)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.depthRange(0, 1)
      if (!less) return
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
      gl.blitFramebuffer(0, 0, wide, tall, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.LINEAR)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    },
    /** Leaves the desk for the next book: to let go of it stops a telephone for a quarter of a second, and to make it again keeps a reader waiting. */
    end() {
      book.abort()
      if (spare || away || gl.isContextLost()) return desk.letGo()
      for (const tex of [...pages, kit.small]) gl.deleteTexture(tex)
      if (kit.less) {
        gl.deleteFramebuffer(kit.less.target)
        gl.deleteRenderbuffer(kit.less.colour)
        gl.deleteRenderbuffer(kit.less.depth)
      }
      // Without a card Chrome does not give back what a canvas took before it changed its size.
      if (desk.software) gl.clear(gl.COLOR_BUFFER_BIT)
      else canvas.width = canvas.height = 1
      spare = desk
    }
  }
}
