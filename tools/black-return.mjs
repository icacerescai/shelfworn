// node tools/black-return.mjs: Android ends the page of an app that is behind, and starts it again there: out of sight, where
// it has no size. Once it is seen, the shelf is there. And if the card refuses its pictures for whatever reason, what they are
// drawn on is made again by itself. A card that falls as the page looks at its picture has not refused it. On a made-up telephone, at the lowest quality, where a page without size has a picture of one pixel.
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const ok = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const { page, phone, port, wrong, close } = await openPhone({ discs: 8 })
const until = (/** @type {string} */ what) => page.waitForFunction(what, { timeout: 60000 })
/** How light the shelf is on the screen, between its buttons. */
async function light() {
  const { width, height } = /** @type {import('puppeteer-core').Viewport} */ (page.viewport())
  const scale = Number(await page.evaluate('devicePixelRatio'))
  const between = { left: 0, top: Math.round(height * 0.2 * scale), width: Math.round(width * scale), height: Math.round(height * 0.45 * scale) }
  // Cut first and measured after: `stats` looks at the whole of what it is given.
  const { channels } = await sharp(await sharp(await page.screenshot()).extract(between).toBuffer()).stats()
  return Math.round(Math.max(...channels.slice(0, 3).map((c) => c.max))) // without how solid it is
}
/** @param {number} ms how long it may take @returns {Promise<number>} */
async function lit(ms) {
  const end = performance.now() + ms
  let most = await light()
  while (most < 60 && performance.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    most = await light()
  }
  return most
}

try {
  await page.evaluateOnNewDocument(() => {
    let hidden = sessionStorage.getItem('behind') === 'yes'
    const w = /** @type {any} */ (window)
    Object.defineProperty(document, 'hidden', { get: () => hidden })
    Object.defineProperty(document, 'visibilityState', { get: () => hidden ? 'hidden' : 'visible' })
    for (const [of, side] of /** @type {const} */ ([[Element.prototype, 'clientWidth'], [Element.prototype, 'clientHeight'], [window, 'innerWidth'], [window, 'innerHeight']])) {
      const { get } = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(of, side))
      Object.defineProperty(of, side, { configurable: true, get() { return hidden ? 0 : get?.call(this) } })
    }
    w.goes = (/** @type {boolean} */ away) => {
      hidden = away
      document.dispatchEvent(new Event('visibilitychange'))
      if (!away) dispatchEvent(new Event('resize'))
    }
  })
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await until('window.cds?.begun && cds.shown()')
  // As a telephone that could not keep up has it written down.
  await page.evaluate(() => {
    localStorage.setItem('least', /** @type {any} */ (window).cds.stage.card)
    sessionStorage.setItem('behind', 'yes')
  })
  phone.returned = true
  await page.reload()
  await until('window.cds?.begun')
  const { x, y } = /** @type {{ x: number, y: number }} */ (await page.evaluate('({ x: cds.stage.size.x, y: cds.stage.size.y })'))
  assert.deepEqual([x, y], [1, 1], 'it did not start without a size: nothing below would say anything')
  // Each look the page takes at its own picture, and when.
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    const { stage } = w.cds
    const { refuses } = stage
    w.looked = 0
    stage.refuses = (/** @type {() => void} */ picture) => {
      w.looked = performance.now()
      return refuses(picture)
    }
  })
  await page.evaluate('goes(false)')
  await until('cds.shown() && !document.body.classList.contains("bare")')
  const seen = await lit(1500)
  assert.ok(seen >= 60, `the shelf is black: ${seen}`)
  ok(`a page that started out of sight shows its shelf (${seen})`)

  // --- The card refuses ---------------------------------------------------------------------------------------
  // Not before the looks of this return and of the start are over: they would mend it before it is seen.
  await until('looked && performance.now() - looked > 3000')
  await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    const { renderer } = w.cds.stage
    const gl = renderer.getContext()
    const { setRenderTarget } = renderer
    /** @type {WebGLFramebuffer | null} */
    let its = null
    renderer.setRenderTarget = (/** @type {any[]} */ ...how) => {
      const kept = how[0] && renderer.properties.get(how[0])
      if (kept?.__useDefaultFramebuffer === false) its = kept.__webglFramebuffer // the one that is ours, not three's
      return setRenderTarget(...how)
    }
    w.cds.render()
    renderer.setRenderTarget = setRenderTarget
    gl.deleteFramebuffer(its)
    w.cds.render()
    w.made = 0
    const { createFramebuffer } = gl
    gl.createFramebuffer = () => {
      w.made++
      return createFramebuffer.call(gl)
    }
  })
  const refused = await light()
  assert.ok(refused < 60, `it was not made to refuse: ${refused}`)
  await page.evaluate('goes(true)')
  await page.evaluate('goes(false)')
  const again = await lit(20000)
  assert.ok(again >= 60, `the shelf stays black when the card refuses its picture: ${again}`)
  const { made } = /** @type {{ made: number }} */ (await page.evaluate('({ made })'))
  await new Promise((resolve) => setTimeout(resolve, 3000))
  assert.deepEqual(await page.evaluate('({ made })'), { made }, 'it is made again and again')
  ok(`when the card refuses the picture, it is there again by itself (${refused}, then ${again})`)

  // --- The card falls ---------------------------------------------------------------------------------------
  // The page is only told a little later. Its own return draws again: what it is drawn on is not made twice.
  for (const when of ['before the picture', 'during the picture']) {
    await page.evaluate((before) => {
      const w = /** @type {any} */ (window)
      const { stage } = w.cds
      const { refuses, renew } = stage
      const card = stage.renderer.getContext().getExtension('WEBGL_lose_context')
      w.fell = null
      const saw = { pictures: 0, renewed: 0 }
      stage.renew = () => {
        saw.renewed++
        renew()
      }
      stage.refuses = (/** @type {() => void} */ picture) => {
        if (before) card.loseContext()
        const said = refuses(() => {
          saw.pictures++
          picture()
          if (!before) card.loseContext()
        })
        // Once whoever asked has done what it does with the answer.
        setTimeout(() => {
          Object.assign(stage, { refuses, renew })
          w.fell = saw
          card.restoreContext()
        }, 200)
        return said
      }
    }, when === 'before the picture')
    await page.evaluate('goes(true)')
    await page.evaluate('goes(false)')
    await until('fell')
    assert.deepEqual(await page.evaluate('fell'), { pictures: when === 'before the picture' ? 0 : 1, renewed: 0 }, `the card fell ${when}: it is not drawn on once it is gone, and nothing is made again`)
    const back = await lit(20000)
    assert.ok(back >= 60, `the shelf is black after the card fell ${when}: ${back}`)
    ok(`a card that falls ${when} is not one that refuses it, and the shelf is back (${back})`)
  }
  assert.deepEqual(wrong, [])
} finally {
  await close()
}
process.exit()
