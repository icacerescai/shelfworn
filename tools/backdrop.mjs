// Another program on the same card, as an animated wallpaper is: a hidden browser of its own that
// draws the whole of a 4K screen sixty times a second, always with the same work.
import puppeteer from 'puppeteer-core'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { atPaceOf, CHROME, FAST_CARD, onlyHere } from './browser.mjs'

/** @param {number} steps how much work each of its pixels is: 60 is about a third of a laptop's RTX 3060 */
export async function openBackdrop(steps = 60) {
  const profile = await mkdtemp(join(tmpdir(), 'cds-3d-'))
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: profile, defaultViewport: { width: 3840, height: 2160 }, args: [onlyHere(), '--mute-audio', ...FAST_CARD] })
  const page = await browser.newPage()
  await page.evaluate(atPaceOf, 60)
  await page.evaluate((steps) => {
    document.body.style.margin = '0'
    const canvas = document.body.appendChild(Object.assign(document.createElement('canvas'), { width: 3840, height: 2160 }))
    const gl = /** @type {WebGL2RenderingContext} */ (canvas.getContext('webgl2', { powerPreference: 'high-performance', antialias: false }))
    const program = gl.createProgram()
    for (const [type, text] of /** @type {const} */ ([
      [gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }'],
      [gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;
uniform float uTime;
out vec4 colour;
void main() {
  vec2 p = gl_FragCoord.xy / 2160.0;
  float v = 0.0;
  for (int i = 0; i < ${steps}; i++) { p += 0.02 * sin(p.yx * 7.0 + uTime + float(i)); v += sin(p.x * 9.0 + p.y * 5.0); }
  colour = vec4(vec3(0.5 + 0.5 * sin(v)), 1.0);
}`]
    ])) {
      const shader = /** @type {WebGLShader} */ (gl.createShader(type))
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(String(gl.getProgramInfoLog(program)))
    gl.useProgram(program)
    const time = gl.getUniformLocation(program, 'uTime')
    /** @type {number[]} */
    const drawn = []
    Object.assign(window, { drawn })
    const draw = (/** @type {number} */ t) => {
      gl.uniform1f(time, t / 1000)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      drawn.push(t)
      requestAnimationFrame(draw)
    }
    requestAnimationFrame(draw)
  }, steps)
  return {
    /** Pictures a second it has drawn, to know that it was there. */
    pace: () => page.evaluate(() => {
      const { drawn } = /** @type {any} */ (window)
      return ((drawn.length - 1) * 1000) / (drawn[drawn.length - 1] - drawn[0])
    }),
    async close() {
      await Promise.race([browser.close(), new Promise((resolve) => setTimeout(resolve, 4000))])
      browser.process()?.kill()
    }
  }
}
