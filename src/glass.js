// The glass the controls are made of: a thin sheet, as the lid of a case. It is drawn on the finished
// picture, only where there is a control. Along its edge it bends what is behind and catches the lights
// of the room the cases stand in; its middle is smoked, and only keeps some light for itself, so over black
// there is nothing to see. What is read on it is the page's, with a fine shadow of its own (style.css), so
// that the glass can stay light. Nothing outside its shape changes: the discs are what is looked at.
import { ROOM } from './shaders.js'
import { BOARD, CREAM, isLight, LINE, NIGHT, onTheme, PANEL, parts, SEAM } from './theme.js'

const PIECES = '#views, #media, #close-up, #fresh, #more, #search-button, #help-button, #surprise, #search-panel .search-field, #search-panel .key, #loudness:not([popover]), #close-up :is(#back, #before, #play, #after, #words, #mute, #volume-before, #volume-after, #volume-play, #row-menu), .web-round'
/** What is solid under those that are set in it: nothing is seen through. */
const SOLID = '#close-up:not(.of-left)'
const SIDE = 2 // pixels of the picture that one of the copy has, each way
const AROUND = 24 // pixels around a piece that its bend can reach
const SETTLES = 400 // milliseconds a piece can take to come, go or change

/** How wide the edge is, in the page's pixels; how far it takes what is behind, in edges; how much of the room it gives back. */
const [DEEP, BEND, SHINE] = [5, 1.5, 1.2]
/** How much of the middle is of the panels' own colour, by day and by night: with it a word is read over any cover without its shade too (tools/legible.mjs). */
const SMOKE = 0.8
const CLEARER = 0.3 // of what is set in a solid one: as smoked as that one is, nothing would tell it
/** A colour of the page as the card writes it. @param {string} css */
const flat = (css) => `vec3(${parts(css).map((v) => v.toFixed(4)).join(', ')})`

const VERTEX = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1), 0, 1); }`
/** @param {boolean} clear without what is behind: nothing is bent @param {boolean} byDay */
const FRAGMENT = (clear, byDay) => `#version 300 es
precision highp float;
#define varying in
${clear ? '#define CLEAR' : ''}
${ROOM.fragmentShader.split('void main')[0].replace('varying vec3 vWay;', '')}
uniform sampler2D uNear;
uniform vec2 uSize;    // of the picture, in pixels
uniform vec4 uBox;     // middle and half size
uniform float uSet;    // whether it is set in a solid one: then what is behind both is seen through all of it
uniform vec4 uShape;   // radius, how wide the edge is, how much there is of the piece, how smoked it is
uniform vec2 uLean;
out vec4 colour;
void main() {
  vec2 p = gl_FragCoord.xy - uBox.xy;
  vec2 q = abs(p) - uBox.zw + uShape.x;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uShape.x;
  if (d > 0.5) discard;
  vec2 way = sign(p) * (q.x > 0.0 && q.y > 0.0 ? normalize(q) : q.x > q.y ? vec2(1, 0) : vec2(0, 1));
  float t = clamp(1.0 + d / uShape.y, 0.0, 1.0);
  vec3 c = vec3(0);
  float there = 0.0;
#ifndef CLEAR
  if (t > 0.0 || uSet > 0.0) {
    // The edge is round, as a drop's: the nearer its end, the further inside it looks.
    vec2 off = way * uShape.y * ${BEND.toFixed(2)} * (1.0 - sqrt(1.0 - 0.98 * t * t));
    there = max(smoothstep(0.0, 0.3, t), uSet);
    c = texture(uNear, (gl_FragCoord.xy - off) / uSize).rgb * there;
  }
#else
  c = ${flat(byDay ? CREAM : NIGHT)} * uSet;
  there = uSet;
#endif
  c *= 1.0 - uShape.w;
  c += ${flat(byDay ? PANEL : BOARD)} * (there + (1.0 - there)) * uShape.w;
  there += (1.0 - there) * uShape.w;
  if (t > 0.0) {
    vec3 eye = normalize(vec3((gl_FragCoord.xy / uSize - 0.5) * vec2(0.5, 0.3), -1.0));
    float s = min(0.985, t * t * t);
    // It is a little domed, so no light goes all along an edge.
    vec3 n = normalize(vec3(way * s + (p / uBox.zw * 0.3 + uLean) * t, sqrt(1.0 - s * s)));
    float graze = 1.0 - max(0.0, -dot(eye, n));
    // What its face gives back, and fainter, what went in and comes out by the other side.
    float part = 0.04 + 0.96 * graze * graze * graze * graze * graze;
    float lit = room(reflect(eye, n), 0.03);
#ifndef CLEAR
    lit += 0.3 * room(reflect(eye, vec3(-n.xy, n.z)), 0.05);
#endif
    c += min(part * lit * ${SHINE.toFixed(2)}, 0.85) * smoothstep(0.0, 0.15, t);
  }
  float rim = smoothstep(-2.2, -0.8, d);
  c = mix(c, ${flat(byDay ? LINE : SEAM)}, rim); there = mix(there, 1.0, rim);
  colour = vec4(c, there) * clamp(0.5 - d, 0.0, 1.0) * uShape.z;
}`

/**
 * @param {import('three').WebGLRenderer} renderer whose picture it is drawn on, once it is finished
 * @param {() => void} wake asks for pictures, for as long as `changing` says
 * @param {{ clear?: boolean }} [how] `clear`: without looking through it, for a modest card
 */
export function createGlass(renderer, wake, { clear = false } = {}) {
  const gl = /** @type {WebGL2RenderingContext} */ (renderer.getContext())
  /** @typedef {{ frame: WebGLFramebuffer, texture: WebGLTexture }} Copy */
  /** @type {{ program: WebGLProgram, at: Record<string, WebGLUniformLocation | null>, none: WebGLVertexArrayObject, width: number, height: number, near: Copy | null } | null} */
  let made = null
  let until = 0
  /** Where its pieces are; null when something may have moved. @type {ReturnType<typeof measure> | null} */
  let placed = null
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  /** The hand turns the light on it a little. */
  const lean = { x: 0, y: 0, toX: 0, toY: 0 }
  let last = 0
  /** Those with their glass under them, whole, in the picture. The others have a ground of their own to be read on (style.css). @type {Set<Element>} */
  let glazed = new Set()
  /** @param {{ e: Element, settled: boolean }[]} [pieces] the ones in this picture */
  function glaze(pieces = []) {
    // One that is coming or going is ahead of its glass, which is only as far as the last picture left it.
    const now = new Set(pieces.filter((p) => p.settled).map((p) => p.e))
    for (const e of glazed) if (!now.has(e)) e.removeAttribute('data-glazed')
    for (const e of now) if (!glazed.has(e)) e.setAttribute('data-glazed', '')
    glazed = now
  }

  /** @returns {Copy} */
  function copy() {
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, Math.ceil(gl.drawingBufferWidth / SIDE), Math.ceil(gl.drawingBufferHeight / SIDE))
    for (const what of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, what, gl.LINEAR)
    for (const what of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, what, gl.CLAMP_TO_EDGE)
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { frame, texture }
  }
  const copies = () => ({ width: gl.drawingBufferWidth, height: gl.drawingBufferHeight, near: clear ? null : copy() })
  function make() {
    const program = gl.createProgram()
    for (const [kind, text] of /** @type {const} */ ([[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT(clear, isLight())]])) {
      const shader = /** @type {WebGLShader} */ (gl.createShader(kind))
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'glass')
    return { program, at: Object.fromEntries(['uNear', 'uSize', 'uBox', 'uShape', 'uSet', 'uLean'].map((name) => [name, gl.getUniformLocation(program, name)])), none: gl.createVertexArray(), ...copies() }
  }
  // The card was taken away: with it, all that was made.
  renderer.domElement.addEventListener('webglcontextlost', () => {
    made = null
    glaze()
  })
  onTheme(() => {
    if (made) {
      gl.deleteProgram(made.program)
      gl.deleteVertexArray(made.none)
      if (made.near) {
        gl.deleteFramebuffer(made.near.frame)
        gl.deleteTexture(made.near.texture)
      }
    }
    made = null
    stir()
  })

  const hidden = () => document.body.classList.contains('quiet') && performance.now() > until && !document.querySelector('dialog[open], #note.on, #loudness.on')
  /** Something of it comes, goes or changes: the picture has to follow for a moment. */
  function stir() {
    until = performance.now() + SETTLES
    placed = null
    wake()
  }
  /** Whether something is on its way, or has come and was not looked at since: a slow card can take longer for a picture than it takes to come. */
  const coming = () => performance.now() < until || (placed !== null && (placed.at < until || placed.going) && !hidden())
  const [sizes, states] = [
    new ResizeObserver(stir),
    new MutationObserver((records) => {
      if (records.some((r) => r.attributeName && /** @type {Element} */ (r.target).getAttribute(r.attributeName) !== r.oldValue)) stir()
    })
  ]
  // What opens over the controls, or needs their room, changes their opacity (style.css): some of it comes to the page later.
  const watched = `${PIECES}, #close-up, #menu, #search-panel, #help, #lyrics, #settings, #music, #stuck`
  const watch = (/** @type {Element} */ e) => {
    states.observe(e, { attributes: true, attributeFilter: ['class', 'open', 'hidden'], attributeOldValue: true })
    if (e !== document.body) sizes.observe(e)
  }
  for (const e of [document.body, ...document.querySelectorAll(watched)]) watch(e)
  new MutationObserver((records) => {
    for (const { addedNodes } of records) for (const e of addedNodes) if (e instanceof Element && e.matches(watched)) watch(e)
  }).observe(document.body, { childList: true })
  addEventListener('resize', stir)
  addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || still.matches || hidden()) return
    Object.assign(lean, { toX: (e.clientX / innerWidth - 0.5) * 0.16, toY: (0.5 - e.clientY / innerHeight) * 0.12 })
    wake()
  }, { passive: true })
  document.body.classList.add('glass')

  /** The pieces that are seen now, in the picture's pixels. */
  function measure() {
    const k = gl.drawingBufferWidth / innerWidth
    const fading = (/** @type {Element} */ e) => e.getAnimations().some((a) => 'transitionProperty' in a && a.transitionProperty === 'opacity' && a.playState === 'running')
    const pieces = [...document.querySelectorAll(PIECES)].flatMap((e) => {
      const r = e.classList.contains('word') ? null : e.getBoundingClientRect()
      if (!r?.width) return []
      const { opacity, visibility, borderTopLeftRadius } = getComputedStyle(e)
      // What is set in another comes and goes with it.
      const bed = e.parentElement?.closest(PIECES)
      const there = visibility === 'hidden' ? 0 : Number(opacity) * (bed ? Number(getComputedStyle(bed).opacity) : 1)
      if (there < 0.004) return []
      const [w, h] = [(r.width / 2) * k, (r.height / 2) * k]
      return { e, settled: !fading(e) && !(bed && fading(bed)), x: r.left * k + w, y: gl.drawingBufferHeight - r.top * k - h, w, h, there, round: Math.min(parseFloat(borderTopLeftRadius) * k || 0, w, h), deep: Math.min(w, h, DEEP * k), smoke: e.matches(SOLID) ? 1 : bed ? CLEARER : SMOKE, set: bed ? 1 : 0 }
    })
    // So slow that the first picture comes after all that time, they have not begun to go: it is they who say when they are done.
    const going = [...document.querySelectorAll(PIECES)].some((e) => e.getAnimations().some((a) => ('transitionProperty' in a || a.id === 'stretch') && a.playState === 'running'))
    return { pieces, going, at: performance.now() }
  }

  /** Over the finished picture. With nothing to show it does nothing. @param {number} [travel] how far the collection still has to go, in discs @returns {number} how many pieces */
  function draw(travel = 0) {
    const now = performance.now()
    const near = 1 - Math.exp(-Math.min(0.05, (now - last) / 1000) * 9)
    last = now
    if (gl.isContextLost() || hidden()) {
      glaze()
      return 0
    }
    Object.assign(lean, { x: lean.x + (lean.toX - lean.x) * near, y: lean.y + (lean.toY - lean.y) * near })
    const [width, height] = [gl.drawingBufferWidth, gl.drawingBufferHeight]
    if (coming() || !placed || made?.width !== width || made.height !== height) placed = measure()
    const { pieces } = placed
    if (!pieces.length) {
      glaze()
      return 0
    }
    made ??= make()
    if (made.width !== width || made.height !== height) {
      if (made.near) {
        gl.deleteFramebuffer(made.near.frame)
        gl.deleteTexture(made.near.texture)
      }
      Object.assign(made, copies())
    }
    for (const what of [gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.CULL_FACE, gl.STENCIL_TEST]) gl.disable(what)
    if (made.near) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null)
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, made.near.frame)
      for (const { x, y, w, h } of pieces) {
        const [x0, y0] = [x - w, y - h].map((v) => Math.max(0, Math.floor((v - AROUND) / SIDE)))
        const [x1, y1] = [Math.min(width, x + w + AROUND), Math.min(height, y + h + AROUND)].map((v) => Math.ceil(v / SIDE))
        gl.blitFramebuffer(x0 * SIDE, y0 * SIDE, x1 * SIDE, y1 * SIDE, x0, y0, x1, y1, gl.COLOR_BUFFER_BIT, gl.LINEAR)
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.bindVertexArray(made.none)
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.FUNC_ADD)
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    gl.colorMask(true, true, true, true)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, made.near?.texture ?? null)
    gl.bindSampler(0, null)
    const { program, at } = made
    gl.useProgram(program)
    gl.uniform1i(at.uNear, 0)
    gl.uniform2f(at.uSize, width, height)
    const swing = still.matches ? 0 : Math.max(-1, Math.min(1, travel / 4)) * 0.12
    gl.uniform2f(at.uLean, lean.x + swing, lean.y)
    gl.enable(gl.SCISSOR_TEST)
    for (const { x, y, w, h, round, there, deep, smoke, set } of pieces) {
      gl.scissor(Math.floor(x - w), Math.floor(y - h), Math.ceil(2 * w) + 1, Math.ceil(2 * h) + 1)
      gl.uniform4f(at.uBox, x, y, w, h)
      gl.uniform4f(at.uShape, round, deep, there, smoke)
      gl.uniform1f(at.uSet, set)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    gl.disable(gl.SCISSOR_TEST)
    renderer.resetState()
    glaze(pieces)
    return pieces.length
  }
  const turning = () => Math.abs(lean.toX - lean.x) + Math.abs(lean.toY - lean.y) > 0.002
  /** Switch the overlay's shader in place, keeping the renderer and the page alive. @param {boolean} next */
  function setClear(next) {
    if (clear === next) return
    clear = next
    if (made) {
      if (made.near) { gl.deleteFramebuffer(made.near.frame); gl.deleteTexture(made.near.texture) }
      gl.deleteProgram(made.program)
      gl.deleteVertexArray(made.none)
      made = null
    }
    stir()
  }
  return { draw, setClear, isClear: () => clear, changing: () => coming() || (turning() && !hidden()) }
}
