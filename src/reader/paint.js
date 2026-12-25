// Draws the open book: each sheet is a mesh that the graphics card bends as sheet.js says, with a page on each side.
// WebGL by itself, without three.js: one mesh and one shader are all there is.
import { fromFor, pointAt, reach } from './sheet.js'

/** A page as it is on the card: `tex`, as sharp as the screen; `layer`, its small version. @typedef {{ tex?: WebGLTexture, layer?: number }} Print */
/** One side of a sheet: what is printed, where on the paper (across from the spine, down, width, height, from 0 to 1), and which part of the picture, from where and how much. @typedef {{ print: Print, box: [number, number, number, number], part: [number, number] }} Side */
/** @typedef {{ edge: number, along: number, tilt: number, hold: number, front: Side | null, back: Side | null, through: boolean, order: number }} Leaf `through`: the back is the front, seen through the paper */
/**
 * @typedef {{
 *   leaves: Leaf[], spine: number, top: number, width: number, height: number, way: number, two: boolean,
 *   thick: [number, number], closer: { size: number, x: number, y: number }, light: number, clip: [number, number] | null
 * }} Scene in pixels of the canvas. `way`: 1 when the next page is at the right; `thick`: of the pages on each side, read and to read; `light`: how warm and dim, from 0 to 1
 */

const [ACROSS, DOWN] = [56, 10]
export const SMALL = { width: 200, height: 288 } // pixels of a page's small version

const VERTEX = `#version 300 es
precision highp float;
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
  paper = at;
  vec2 o = vec2(sheet.x + way * p.x * sheet.z, sheet.y + at.y * sheet.w + bend.z * (s - p.x) * sheet.z);
  vec2 middle = screen * 0.5;
  o = middle + (o - middle) * (3.4 / (3.4 - p.y)); // seen from above, so what is higher is larger
  o = middle + (o - middle) * closer.x + closer.yz;
  gl_Position = vec4(o.x / screen.x * 2.0 - 1.0, 1.0 - o.y / screen.y * 2.0, -p.y * 0.8 - order, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 paper;
in float angle, over;
uniform sampler2D front, back;
uniform sampler2DArray small;
uniform vec2 kinds; // of the front and the back: -2 none, -1 its own picture, or its place among the small ones
uniform vec4 frontBox, backBox;
uniform vec4 parts;
uniform vec4 shade; // where the shadow of the page above begins, how it leans, how dark, and to which side
uniform vec3 look; // light, two pages, through
uniform vec2 empty; // how much is seen of paper with nothing on it, and of what is left round a picture that is smaller
uniform vec3 room;
uniform float way, proportion;
out vec4 colour;
vec4 print(sampler2D own, float kind, vec4 box, vec2 part, float turned) {
  vec2 at = (paper - box.xy) / box.zw;
  // The very edge of the paper can come out a hair past it, and it is still paper.
  if (kind < -1.5 || any(lessThan(at, vec2(-0.004))) || any(greaterThan(at, vec2(1.004)))) return vec4(room, kind < -1.5 ? -1.0 : 0.0);
  at = clamp(at, 0.0, 1.0);
  if (turned * way < 0.0) at.x = 1.0 - at.x; // the spine is at the right of that side
  at.x = part.x + at.x * part.y;
  return vec4(kind < -0.5 ? texture(own, at).rgb : texture(small, vec3(at, kind)).rgb, 1.0);
}
void main() {
  float facing = cos(angle), lit = 1.0;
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
  if (shade.z > 0.0) {
    float away = (over - shade.x - shade.y * (paper.y - 0.5) * proportion) * shade.w;
    lit *= 1.0 - shade.z * exp(-max(away, 0.0) * 8.0);
  }
  if (look.y > 0.5) lit *= 1.0 - 0.3 * look.x * exp(-paper.x * 22.0); // down into the spine
  vec3 warm = mix(vec3(1.0), vec3(0.8, 0.68, 0.5), look.x);
  colour = vec4(ink.a > 0.5 ? ink.rgb * lit * warm : room * lit, solid);
}`

const EDGES = `#version 300 es
precision highp float;
uniform vec3 look;
uniform vec4 stripe; // left, right, in pixels of the canvas; how many; which side
out vec4 colour;
void main() {
  float at = (gl_FragCoord.x - stripe.x) / max(1.0, stripe.y - stripe.x);
  float line = 0.5 + 0.5 * sin(gl_FragCoord.x * 2.4);
  vec3 warm = mix(vec3(1.0), vec3(0.8, 0.68, 0.5), look.x);
  colour = vec4(vec3(0.82, 0.79, 0.73) * (0.62 + 0.24 * line) * mix(1.0, 0.7, stripe.w > 0.0 ? at : 1.0 - at) * warm, 1.0);
}`
const FLAT = `#version 300 es
in vec2 at;
uniform vec4 box;
uniform vec2 screen;
uniform vec3 closer;
void main() {
  vec2 middle = screen * 0.5;
  vec2 o = middle + (box.xy + at * box.zw - middle) * closer.x + closer.yz;
  gl_Position = vec4(o.x / screen.x * 2.0 - 1.0, 1.0 - o.y / screen.y * 2.0, 0.99, 1.0);
}`

/** What is around the book. @param {number} light @returns {[number, number, number]} */
export const roomOf = (light) => /** @type {[number, number, number]} */ ([0.055, 0.052, 0.05].map((v, i) => v + ([0.1, 0.066, 0.036][i] - v) * light))

/** Milliseconds a volume that was closed takes to be in its place, and some more. */
const BACK = 2000

/** @param {HTMLCanvasElement} canvas @param {{ smooth?: boolean, layers: number, lost?: () => void, back?: () => void }} how `layers`: for how many small pages there has to be room */
export function createPainter(canvas, { smooth = false, layers, lost, back }) {
  const gl = /** @type {WebGL2RenderingContext} */ (canvas.getContext('webgl2', { alpha: false, antialias: smooth, powerPreference: 'low-power' }))
  if (!gl) throw new Error('no-webgl')
  /** @type {ReturnType<typeof make>} */
  let kit
  let away = false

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
    const bent = program(VERTEX, FRAGMENT)
    const edges = program(FLAT, EDGES)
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
    const small = gl.createTexture()
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, small)
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGB565, SMALL.width, SMALL.height, layers)
    soft(gl.TEXTURE_2D_ARRAY)
    gl.useProgram(bent.made)
    ;['front', 'back', 'small'].forEach((name, i) => gl.uniform1i(bent.at[name], i))
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LEQUAL)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
    return { bent, edges, mesh, square, corners: corners.length }
  }
  kit = make()
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    away = true
    lost?.()
  })
  canvas.addEventListener('webglcontextrestored', () => {
    away = false
    kit = make()
    back?.()
  })

  return {
    most: Math.min(4096, /** @type {number} */ (gl.getParameter(gl.MAX_TEXTURE_SIZE))),
    /** Puts a page on the card. @param {ImageBitmap} picture */
    page(picture) {
      if (away) return null
      const tex = gl.createTexture()
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, picture.width, picture.height)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, picture)
      soft(gl.TEXTURE_2D)
      return tex
    },
    /** @param {ImageBitmap} picture @param {number} layer */
    small(picture, layer) {
      if (away) return
      gl.activeTexture(gl.TEXTURE2)
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, SMALL.width, SMALL.height, 1, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, picture)
    },
    /** @param {WebGLTexture} tex */
    drop: (tex) => gl.deleteTexture(tex),

    /** @param {Scene} scene */
    draw({ leaves, spine, top, width, height, way, two, thick, closer, light, clip }) {
      if (away) return
      const { bent, edges, mesh, square, corners } = kit
      const room = roomOf(light)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.disable(gl.SCISSOR_TEST)
      gl.clearColor(...room, 1)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      const seen = (/** @type {number} */ x) => (x - canvas.width / 2) * closer.size + canvas.width / 2 + closer.x
      if (clip && closer.size === 1) {
        // One page at a time: what is turned goes away past the spine, and does not lie down beside it.
        gl.enable(gl.SCISSOR_TEST)
        gl.scissor(Math.round(clip[0]), 0, Math.round(clip[1] - clip[0]), canvas.height)
      }
      if (two) {
        gl.useProgram(edges.made)
        gl.bindVertexArray(square)
        gl.uniform2f(edges.at.screen, canvas.width, canvas.height)
        gl.uniform3f(edges.at.closer, closer.size, closer.x, closer.y)
        gl.uniform3f(edges.at.look, light, 0, 0)
        thick.forEach((many, i) => {
          if (many < 0.5) return
          const right = i === 1 === way > 0
          const from = right ? spine + width : spine - width - many
          gl.uniform4f(edges.at.box, from, top + 2, many, height - 4)
          gl.uniform4f(edges.at.stripe, seen(from), seen(from + many), many, right ? 1 : -1)
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        })
      }
      gl.useProgram(bent.made)
      gl.bindVertexArray(mesh)
      gl.uniform2f(bent.at.screen, canvas.width, canvas.height)
      gl.uniform4f(bent.at.sheet, spine, top, width, height)
      gl.uniform3f(bent.at.closer, closer.size, closer.x, closer.y)
      gl.uniform1f(bent.at.way, way)
      gl.uniform1f(bent.at.proportion, height / width)
      gl.uniform3f(bent.at.room, ...room)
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
        gl.uniform3f(bent.at.look, light, two ? 1 : 0, through ? 1 : 0)
        // Under a smaller picture the next page may be larger: it comes into sight as this one is lifted, and not at once.
        gl.uniform2f(bent.at.empty, flat ? 0 : 1, flat ? 0 : Math.min(1, Math.max(0, (Math.abs(edge) - 0.78) / 0.2)))
        const kind = (/** @type {Side | null} */ side) => (!side ? -2 : side.print.tex ? -1 : side.print.layer ?? -2)
        gl.uniform2f(bent.at.kinds, kind(front), kind(behind))
        gl.uniform4f(bent.at.frontBox, ...(front?.box ?? /** @type {const} */ ([0, 0, 1, 1])))
        gl.uniform4f(bent.at.backBox, ...(behind?.box ?? /** @type {const} */ ([0, 0, 1, 1])))
        gl.uniform4f(bent.at.parts, ...(front?.part ?? /** @type {const} */ ([0, 1])), ...(behind?.part ?? /** @type {const} */ ([0, 1])))
        ;[front, behind].forEach((side, i) => {
          if (!side?.print.tex) return
          gl.activeTexture(i ? gl.TEXTURE1 : gl.TEXTURE0)
          gl.bindTexture(gl.TEXTURE_2D, side.print.tex)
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
    },
    /** Lets go of the card, once the volume is back in its place: on a telephone that stops the page for a quarter of a second. */
    end: () => void setTimeout(() => gl.getExtension('WEBGL_lose_context')?.loseContext(), BACK)
  }
}
