// What the phone's page asks of the graphics while it opens. They are given nothing to stumble on: no picture before
// there is something to draw it on, and no smaller sizes of what is already a single pixel, for which some phones close
// the app. That goes for the comics too, which show a plain volume before the first cover comes. And if they are taken
// away meanwhile, the shelf comes by itself once they are back.
//
//   node tools/opening.mjs [--page folder]     with another build of the page
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { COMICS, openPhone } from './made-phone.mjs'
import { zipOf } from './reader/zip.mjs'

const { values } = parseArgs({ options: { page: { type: 'string' } } })
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * In the page: writes down each error of the graphics and each texture asked for its smaller sizes.
 * @param {'models' | 'room' | null} fall when they are taken away, for a moment: as the models load, or as the room is lit
 */
function watch(fall) {
  const card = Object.assign(window, { card: { errors: /** @type {string[]} */ ([]), smaller: /** @type {string[]} */ ([]), back: 0 } }).card
  const proto = /** @type {any} */ (WebGL2RenderingContext.prototype)
  const { getError, getParameter, isContextLost } = proto
  /** @type {WeakMap<object, [number, number]>} */
  const sizes = new WeakMap()
  const held = (/** @type {any} */ gl) => getParameter.call(gl, gl.TEXTURE_BINDING_2D)
  let framed = 0
  for (const name of ['blitFramebuffer', 'invalidateFramebuffer', 'renderbufferStorageMultisample', 'texImage2D', 'texStorage2D', 'texSubImage2D', 'framebufferTexture2D', 'generateMipmap', 'drawElements', 'drawArrays', 'linkProgram']) {
    const own = proto[name]
    proto[name] = function (/** @type {any[]} */ ...args) {
      const answer = own.apply(this, args)
      if (fall === 'room' && name === 'framebufferTexture2D' && ++framed === 30) this.getExtension('WEBGL_lose_context').loseContext()
      // Back in the worst moment: a program has just been asked for, and is waited for.
      if (fall === 'room' && name === 'linkProgram' && isContextLost.call(this)) setTimeout(() => this.canvas.back?.())
      if (isContextLost.call(this) || fall) return answer
      if (args[0] === this.TEXTURE_2D) {
        if (name === 'texStorage2D') sizes.set(held(this), [args[3], args[4]])
        if (name === 'generateMipmap') card.smaller.push((sizes.get(held(this)) ?? []).join('x'))
      }
      const error = getError.call(this)
      if (error) card.errors.push(`${name}: 0x${error.toString(16)}`)
      return answer
    }
  }
  const canvases = /** @type {any} */ (HTMLCanvasElement.prototype)
  const { getContext } = canvases
  canvases.getContext = /** @this {any} */ function (/** @type {string} */ kind, /** @type {any} */ how) {
    const gl = getContext.call(this, kind, how)
    if (!fall || !gl || kind !== 'webgl2' || this.dataset.watched) return gl
    this.dataset.watched = 'yes'
    const tool = gl.getExtension('WEBGL_lose_context')
    this.addEventListener('webglcontextlost', () => {
      this.back = () => {
        this.back = null
        tool?.restoreContext()
      }
      setTimeout(() => this.back?.(), fall === 'room' ? 3000 : 300)
    })
    this.addEventListener('webglcontextrestored', () => card.back++)
    if (fall === 'models') setTimeout(() => tool?.loseContext())
    return gl
  }
}

/** Opens the page as on the first day. @param {'models' | 'room' | null} fall */
async function open(fall) {
  const { page, port, wrong, close } = await openPhone({ discs: 20, given: values.page })
  try {
    await page.evaluateOnNewDocument(watch, fall)
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector('#folders input')
    await page.tap('#done')
    const came = await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 }).then(() => true, () => false)
    await wait(500) // a last picture, and what it says
    const card = await page.evaluate(() => /** @type {{ errors: string[], smaller: string[], back: number }} */ (/** @type {any} */ (window).card))
    /** How much of the picture is not black. */
    const lit = came ? await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.freeze(true)
      cds.still({ since: 60 }) // in their places, however slow the machine
      const gl = /** @type {WebGL2RenderingContext} */ (cds.stage.renderer.getContext())
      const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      let seen = 0
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] + pixels[i + 1] + pixels[i + 2] > 75) seen++
      return seen / (pixels.length / 4)
    }) : 0
    return { ...card, came, lit, wrong }
  } finally {
    await close()
  }
}

/** Goes from the discs to the comics for the first time, with nothing kept of them. */
async function openComics() {
  const folder = await mkdtemp(join(tmpdir(), 'shelfworn-opening-'))
  await mkdir(join(folder, 'Manga'))
  for (let n = 1; n <= 6; n++) {
    const page = await sharp({ create: { width: 300, height: 440, channels: 3, background: { r: 30 * n, g: 90, b: 140 } } }).png().toBuffer()
    await writeFile(join(folder, 'Manga', `Plain Tale ${n}.cbz`), zipOf(Array.from({ length: 40 }, (_, i) => [`${100 + i}.png`, page])))
  }
  const { page, phone, port, wrong, close } = await openPhone({ discs: 6, given: values.page, comics: folder })
  try {
    await page.evaluateOnNewDocument(watch, null)
    await page.goto(`http://127.0.0.1:${port}/`)
    await page.waitForSelector('#music[open]')
    await page.tap('#choose')
    await page.waitForSelector('#folders input')
    await page.tap('#done')
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 60000 })
    phone.picks = COMICS
    await page.evaluate(() => { /** @type {any} */ (window).cds.settings.open('general'); /** @type {HTMLElement} */ (document.querySelector('[data-set=comicFolders]')).click() })
    await page.waitForFunction(() => !document.querySelector('#comics .choose')?.hasAttribute('disabled'))
    await page.click('#comics .choose')
    await page.waitForFunction(() => document.querySelector('#comics .folders input') && !document.querySelector('#comics > .row .main')?.hasAttribute('disabled'))
    await page.evaluate(() => /** @type {any} */ (window).card.smaller.splice(0))
    await page.click('#comics > .row .main')
    // The scan can finish before its status reaches the dialog. If it reports
    // anything left out, the dialog stays open until the person acknowledges it.
    await page.waitForFunction(() => {
      const dialog = /** @type {HTMLDialogElement} */ (document.getElementById('comics'))
      return !dialog.open || (/6 volumes/.test(document.querySelector('#comics .says')?.textContent ?? '') && !document.querySelector('#comics > .row .main')?.hasAttribute('disabled'))
    }, { timeout: 60000 })
    if (await page.$eval('#comics', (e) => /** @type {HTMLDialogElement} */ (e).open)) await page.click('#comics > .row .main')
    await page.waitForFunction(() => { const { cds } = /** @type {any} */ (window); return cds.collection === 'comics' && cds.shown() }, { timeout: 60000 })
    await wait(500)
    const { errors, smaller } = await page.evaluate(() => /** @type {{ errors: string[], smaller: string[] }} */ (/** @type {any} */ (window).card))
    return { errors, smaller, wrong }
  } finally {
    await close()
    await rm(folder, { recursive: true, force: true })
  }
}

const whole = await open(null)
const comics = await openComics()
const models = await open('models')
const room = await open('room')
assert.ok(whole.lit > 0.1 && whole.smaller.length > 0, `there is a shelf to begin with: ${JSON.stringify(whole)}`)
const back = (/** @type {typeof whole} */ { back, lit }) => back === 1 && lit > whole.lit * 0.8
assert.deepEqual(
  { errors: whole.errors, single: whole.smaller.filter((size) => size === '1x1'), afterTheModels: back(models), afterTheRoom: back(room) },
  { errors: [], single: [], afterTheModels: true, afterTheRoom: true }
)
assert.deepEqual(whole.wrong, [])
assert.ok(comics.smaller.length > 0, 'the comics came')
assert.deepEqual({ errors: comics.errors, single: comics.smaller.filter((size) => size === '1x1'), wrong: comics.wrong }, { errors: [], single: [], wrong: [] }, 'the comics as they come in')
console.log(`ok  the shelf opens with no complaint of the graphics, and none of ${whole.smaller.length} textures was asked in vain`)
console.log(`ok  the comics come in the same way, with ${comics.smaller.length}`)
console.log('ok  taken away as the models load or as the room is lit, and given back, the shelf comes')
process.exit(0)
