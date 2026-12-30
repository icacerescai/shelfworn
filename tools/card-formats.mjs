// The colour formats the shelf is drawn in, for each video preset, still and moving, on a telephone's page in a hidden browser.
// A PowerVR gets RGBA16F always, as in the light one it may draw the cases red. Every other card, one that hides its name, and a
// PowerVR that cannot draw into RGBA16F get what they always did.
//
//   node tools/card-formats.mjs
import assert from 'node:assert/strict'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const LIGHT = 'R11F_G11F_B10F'
const WIDE = 'RGBA16F'
/** By preset: at rest, and as a movement begins. Ultra is High with more pixels. */
const ALWAYS = { low: [LIGHT, LIGHT], medium: [WIDE, LIGHT], high: [WIDE, LIGHT] }
const FINE = { low: [WIDE, WIDE], medium: [WIDE, WIDE], high: [WIDE, WIDE] }
/** @type {{ card: string | null, without?: boolean, gets: Record<string, string[]> }[]} `card`: the name it says, or null when it is hidden; `without`: it cannot draw into RGBA16F */
const CARDS = [
  { card: 'ANGLE (Imagination Technologies, PowerVR Rogue GE8320, OpenGL ES 3.2)', gets: FINE },
  { card: 'PowerVR Rogue GE8320', without: true, gets: ALWAYS },
  { card: null, gets: ALWAYS },
  { card: 'Adreno (TM) 610', gets: ALWAYS },
  { card: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)', gets: ALWAYS }
]
const { page, port, wrong: said, close } = await openPhone({ discs: 6 })
/** @type {string[]} */
const wrong = []
try {
  await page.setViewport({ width: 240, height: 480, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  await page.evaluateOnNewDocument(() => {
    const w = /** @type {any} */ (window)
    const { card, without } = JSON.parse(localStorage.getItem('made-card') ?? '{}')
    const P = /** @type {any} */ (WebGL2RenderingContext.prototype)
    const NAMES = /** @type {Record<number, string>} */ ({ [P.R11F_G11F_B10F]: 'R11F_G11F_B10F', [P.RGBA16F]: 'RGBA16F', [P.RGBA8]: 'RGBA8', [P.RG16F]: 'RG16F' })
    const { getParameter, getExtension, checkFramebufferStatus } = P
    P.getExtension = function (/** @type {string} */ name) { return card === null && name === 'WEBGL_debug_renderer_info' ? null : getExtension.call(this, name) }
    P.getParameter = function (/** @type {number} */ what) { return what === 0x9246 && card !== undefined ? card : getParameter.call(this, what) }
    /** What each buffer and texture was made as, and what each framebuffer draws on. */
    const made = new Map(), on = new Map()
    /** @type {any} */ let buffer = null
    /** @type {any} */ let frame = null
    const before = (/** @type {string} */ name, /** @type {(gl: any, a: any[]) => void} */ act) => {
      const was = P[name]
      P[name] = function (/** @type {any[]} */ ...a) { act(this, a); return was.apply(this, a) }
    }
    before('bindRenderbuffer', (_gl, [, b]) => (buffer = b))
    before('renderbufferStorageMultisample', (_gl, [, , format]) => NAMES[format] && made.set(buffer, NAMES[format]))
    for (const name of ['texStorage2D', 'texImage2D']) before(name, (gl, [target, , format]) => target === gl.TEXTURE_2D && made.set(gl.getParameter(gl.TEXTURE_BINDING_2D), NAMES[format] ?? String(format)))
    before('bindFramebuffer', (gl, [target, f]) => target !== gl.READ_FRAMEBUFFER && (frame = f))
    before('framebufferRenderbuffer', (gl, [, at, , b]) => at === gl.COLOR_ATTACHMENT0 && on.set(frame, b))
    before('framebufferTexture2D', (gl, [, at, , t]) => at === gl.COLOR_ATTACHMENT0 && on.set(frame, t))
    P.checkFramebufferStatus = function (/** @type {number} */ target) {
      return without && made.get(on.get(frame)) === 'RGBA16F' ? this.FRAMEBUFFER_UNSUPPORTED : checkFramebufferStatus.call(this, target)
    }
    w.drawnIn = new Set()
    const note = () => { const format = made.get(on.get(frame)); if (format) w.drawnIn.add(format) }
    for (const name of ['drawElements', 'drawArrays', 'blitFramebuffer']) before(name, note)
  })
  const at = `http://127.0.0.1:${port}/`
  await page.goto(at)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
  for (const { card, without = false, gets } of CARDS) {
    await page.evaluate((how) => localStorage.setItem('made-card', how), JSON.stringify({ card, without }))
    await page.goto(at)
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
    /** @type {Record<string, string[]>} */
    const got = {}
    for (const preset of Object.keys(gets)) {
      got[preset] = await page.evaluate(async (preset) => {
        const { cds, drawnIn } = /** @type {any} */ (window)
        cds.videoPage.choose(preset)
        const pause = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
        cds.freeze(true)
        cds.state.scroll = cds.state.goal
        cds.render()
        drawnIn.clear()
        cds.render()
        const rest = [...drawnIn].filter((format) => format !== 'RGBA8').sort().join('+')
        await pause(800) // after this long the card may be asleep
        // The page's own loop, as only that says that something moves. It ends at rest: what counts is whether the light one was used.
        drawnIn.clear()
        cds.state.goal += 3
        cds.freeze(false)
        for (let i = 0; i < 40 && drawnIn.size < 1; i++) await pause(25)
        await pause(250)
        const moves = drawnIn.has('R11F_G11F_B10F') ? 'R11F_G11F_B10F' : 'RGBA16F'
        return [rest, moves]
      }, preset)
    }
    const what = `${card === null ? 'a hidden name' : card || 'an empty name'}${without ? ', without RGBA16F' : ''}`
    const good = JSON.stringify(got) === JSON.stringify(gets)
    console.log(`${good ? 'ok ' : 'BAD'} ${what}: ${Object.entries(got).map(([preset, [rest, moves]]) => `${preset} ${rest} still, ${moves} moving`).join('; ')}`)
    if (!good) wrong.push(what)
  }
  assert.deepEqual(said, [], 'the page complained')
} finally {
  await close()
}
assert.deepEqual(wrong, [], 'these cards are drawn in other formats than they should')
process.exit()
