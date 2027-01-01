// node web/tools/check.mjs [words of a visit's name]: proves on web/dist that the page asks nobody else for anything, says no errors, leaves
// no cookies, and weighs little until a disc is played. Each visit is a different one; three at a time, or the computer is too
// busy for any of them to be right, and one by one when there is no card (SOFT=1).
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { lookForPrivate } from './private.mjs'
import { SOFT, visit } from './visit.mjs'

const FIRST_VIEW = 3e6
const support = JSON.parse(await readFile(new URL('../dist/support.json', import.meta.url), 'utf8'))
const appFile = (await readdir(new URL('../dist', import.meta.url))).find((name) => /^app\.[A-Z0-9]+\.js$/.test(name))
/** The parts the first file asks for later, and of those the app and what shelves the comics, told apart by what they hold. */
const later = appFile ? [...(await readFile(new URL(`../dist/${appFile}`, import.meta.url), 'utf8')).matchAll(/import\("\.(\/part\.[A-Z0-9]+\.js)"\)/g)].map((m) => m[1]) : []
const holding = await Promise.all(later.map(async (path) => ({ path, code: await readFile(new URL(`../dist${path}`, import.meta.url), 'utf8') })))
const appChunk = holding.find((one) => one.code.includes('joinComics'))?.path ?? ''
const comicsChunk = holding.find((one) => one.path !== appChunk && one.code.includes('__webComicPages'))?.path ?? ''
/** Other work on this computer can make everything slow. */
const SLOW = 45000
/** @typedef {Awaited<ReturnType<typeof visit>>} Visit */
const cds = (/** @type {Visit} */ v, /** @type {string} */ what, ms = SLOW) => v.page.waitForFunction(`(({ state, now }) => ${what})(window.cds)`, { timeout: ms })
const enter = async (/** @type {Visit} */ v) => {
  await v.page.waitForSelector('#enter.ready', { timeout: SLOW })
  await v.page.focus('#enter')
  await v.page.keyboard.press('Enter')
  await v.page.waitForSelector('#door', { hidden: true, timeout: SLOW })
}
/** What keeps its name is never a script, a style, a font, a drawing nor music: a browser may have an old one for hours. */
const unsigned = (/** @type {Visit} */ v) => [...new Set(v.sent.map(([path]) => path))].filter((path) => path !== '/' && !path.startsWith('/api/') && path !== '/support.json' && path !== '/favicon.ico' && !/\.[A-Z0-9]{8}\.\w+$/.test(path))
const heard = (/** @type {Visit} */ v) => v.sent.filter(([path]) => path.startsWith('/audio/'))

/**
 * Without a card a picture takes the processor from half a second to a second and a half: too slow for what depends on
 * the rhythm of a hand. Where nothing is looked at, the page does all but paint.
 * @param {Visit} v
 */
const unpainted = (v) => SOFT && v.page.evaluate(() => {
  for (const draw of /** @type {const} */ (['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'blitFramebuffer'])) WebGL2RenderingContext.prototype[draw] = () => {}
})

/**
 * Comes in on a slow processor and looks at every frame: the box of the door goes out where it is, and the pink piece
 * is only ever seen whole and on its pile. Before, the box jumped to the edge of the window and faded there, cut.
 * @param {Visit} v
 */
async function watched(v) {
  await v.page.waitForSelector('#enter.ready', { timeout: SLOW })
  await v.wait(900) // its sway has begun
  const cdp = await v.page.createCDPSession()
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const { width, height } = /** @type {{ width: number, height: number }} */ (v.page.viewport())
  await v.page.evaluate(() => {
    /** @typedef {{ where: string, pink: boolean, seen: number, box: number[] }} Piece */
    /** @type {{ ms: number, pieces: Piece[] }[]} */
    const frames = []
    Object.assign(window, { frames })
    let tap = 0
    const look = () => {
      const pieces = [...document.querySelectorAll('#enter .box, #signature rect, #pieces rect')].flatMap((e) => {
        let seen = 1
        for (let n = /** @type {Element | null} */ (e); n; n = n.parentElement) seen *= getComputedStyle(n).display === 'none' ? 0 : Number(getComputedStyle(n).opacity)
        const { left, top, right, bottom } = e.getBoundingClientRect()
        const where = e.matches('.box') ? 'door' : e.closest('#pieces') ? 'pieces' : 'signature'
        return seen > 0.02 && right > left && !e.closest('defs') ? [{ where, pink: where === 'door' || ['rgb(224, 86, 143)', 'rgb(194, 49, 111)'].includes(getComputedStyle(e).fill) /* the brand draws it deeper in the light */, seen, box: [left, top, right, bottom].map(Math.round) }] : []
      })
      frames.push({ ms: tap && Math.round(performance.now() - tap), pieces })
      requestAnimationFrame(look)
    }
    document.getElementById('enter')?.addEventListener('click', () => (tap = performance.now()), true)
    look()
  })
  await v.wait(200)
  if (width < height) await v.page.tap('#enter')
  else await v.page.click('#enter')
  await v.page.waitForSelector('#door', { hidden: true, timeout: SLOW })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  const frames = /** @type {{ ms: number, pieces: { where: string, pink: boolean, seen: number, box: number[] }[] }[]} */ (await v.page.evaluate('window.frames'))
  const door = frames[0].pieces.find((p) => p.where === 'door')?.box ?? []
  assert.ok(door.length, 'there was no box at the door')
  let [gone, piled] = [0, 0]
  for (const { ms, pieces } of frames) {
    for (const { where, pink, box } of pieces.filter((p) => p.pink)) {
      const said = `${ms} ms after the tap, ${where}, at ${box} of ${width}x${height}`
      assert.ok(box[0] >= 0 && box[1] >= 0 && box[2] <= width && box[3] <= height, `the pink piece is cut: ${said}`)
      if (where === 'door') assert.ok(box.every((at, i) => Math.abs(at - door[i]) < 9), `the door’s box went somewhere: ${said}`)
      if (where === 'door') gone = ms
      if (where === 'signature') assert.equal(pieces.filter((p) => p.where === 'signature').length >= 5, pink, `the pink piece is alone: ${said}`)
      if (where === 'signature') piled++
    }
    assert.ok(!pieces.some((p) => p.where === 'door') || !pieces.some((p) => p.where !== 'door'), `${ms} ms after the tap the door is still there with the signature`)
  }
  assert.ok(piled > 20, 'the signature never had its pink piece')
  return { gone, frames: frames.length }
}

/** @type {Record<string, [Parameters<typeof visit>[0] | (() => Parameters<typeof visit>[0] & { extra?: any }), (v: Visit, extra?: any) => Promise<string>]>} */
const VISITS = {
  'a telephone, all of its entrance': [{ screen: 'phone' }, async (v) => {
    await enter(v)
    await v.wait(2500)
    const weight = v.sent.reduce((sum, [, n]) => sum + n, 0)
    assert.ok(weight < FIRST_VIEW, `${weight} bytes`)
    assert.deepEqual(heard(v), [], 'music before a disc was played')
    return `${(weight / 1e6).toFixed(2)} MB until the collection is there, no music among them`
  }],
  'a computer, all of its entrance': [{ screen: 'desk' }, async (v) => {
    await v.page.waitForSelector('#enter.ready', { timeout: SLOW })
    const level = await v.page.evaluate('window.cds.quality.level()')
    await enter(v)
    await v.wait(SOFT ? 12000 : 2500) // twenty pictures at least: before, nothing is decided
    assert.equal(await v.page.evaluate('window.cds.quality.level()'), level, 'it drew coarser in front of everybody: what the card can do was not known at the door')
    const weight = v.sent.reduce((sum, [, n]) => sum + n, 0)
    assert.ok(weight < FIRST_VIEW, `${weight} bytes`)
    assert.deepEqual(heard(v), [], 'music before a disc was played')
    return `${(weight / 1e6).toFixed(2)} MB until the collection is there, no music among them`
  }],
  'a telephone that comes again': [{ screen: 'phone' }, async (v) => {
    /** Milliseconds from the tap at the door to the collection. */
    const come = async (skips = false) => {
      await v.page.waitForSelector('#enter.ready', { timeout: SLOW })
      const from = Date.now()
      await v.page.tap('#enter')
      if (skips) {
        await v.page.waitForSelector('#signature svg', { timeout: SLOW })
        await v.page.touchscreen.tap(196, 390)
      }
      await v.page.waitForSelector('#door', { hidden: true, timeout: SLOW })
      return Date.now() - from
    }
    const first = await come()
    await v.page.reload()
    const again = await come()
    assert.ok(Math.abs(again - first) < 1500, `the signature took ${first} ms, and ${again} ms the second time`)
    await v.page.reload()
    const skipped = await come(true)
    assert.ok(skipped < first - 400, `a tap does not skip it: ${skipped} ms of ${first}`)
    return `the whole signature both times (${first} and ${again} ms), and a tap skips it (${skipped} ms)`
  }],
  'the door of a telephone, frame by frame': [{ screen: 'redmi' }, async (v) => {
    const first = await watched(v)
    await v.page.reload()
    const again = await watched(v)
    return `its box goes out where it is, ${first.gone} and ${again.gone} ms after the tap, and the pink piece is only seen on its pile (${first.frames + again.frames} frames)`
  }],
  'the door of a computer, frame by frame': [{ screen: 'desk' }, async (v) => {
    const { gone, frames } = await watched(v)
    return `its box goes out where it is, ${gone} ms after the tap, and the pink piece is only seen on its pile (${frames} frames)`
  }],
  'the words at the top, with a mouse': [{ screen: 'desk', reduced: true }, async (v) => {
    const { page } = v
    await unpainted(v)
    await enter(v)
    await page.evaluate(() => {
      const clicked = /** @type {string[]} */ ([])
      Object.assign(window, { clicked })
      addEventListener('click', (e) => clicked.push(e.target instanceof HTMLElement ? (e.target.dataset.tab ?? (e.target.id || e.target.tagName)) : '?'), true)
    })
    const open = () => page.evaluate(`window.cds.state.chosen?.album.id ?? 'collection'`)
    const press = async (/** @type {number} */ x, /** @type {number} */ y, held = 110) => {
      await page.mouse.move(x, y)
      await page.mouse.down()
      await v.wait(held) // as long as a hand takes: what moves while it is pressed has moved
      await page.mouse.up()
    }
    /** Each word of a row, and where the box is from its first letter, in letters' heights. @param {string} row */
    const words = (row = '#tabs [data-tab]') => page.evaluate((row) => [...document.querySelectorAll(row)].filter((b) => b.clientWidth).map((b) => {
      const range = document.createRange()
      range.selectNodeContents(b)
      const [word, box, mark, size] = [range.getBoundingClientRect(), b.getBoundingClientRect(), getComputedStyle(b, '::before'), Number.parseFloat(getComputedStyle(b).fontSize)]
      const px = (/** @type {string} */ v) => Number.parseFloat(v)
      const hangs = /** @type {Element} */ (getComputedStyle(b).position === 'static' ? /** @type {HTMLElement} */ (b).offsetParent : b).getBoundingClientRect()
      const marked = b.matches('[aria-current], [aria-pressed=true]') && mark.content !== 'none' ? [hangs.left + px(mark.left) + px(mark.marginLeft) - word.left, hangs.top + px(mark.top) + px(mark.marginTop) - word.top, px(mark.width), px(mark.height)].map((v) => v / size) : null
      return { tab: String(/** @type {HTMLElement} */ (b).dataset.tab), left: word.left, right: word.right, bottom: word.bottom, middle: (word.left + word.right) / 2, high: (word.top + word.bottom) / 2, from: box.left, to: box.right, marked }
    }), row)
    /** @type {string[]} */
    const wrong = []
    // The window of a television, as a browser sees it at each scale.
    for (const [scale, language] of /** @type {const} */ ([[1, 'en'], [1, 'es'], [1.5, 'es'], [1.5, 'en'], [2, 'en'], [2, 'es']])) {
      await page.setViewport({ width: Math.round(3607 / scale), height: Math.round(1933 / scale), deviceScaleFactor: scale })
      const here = `${scale * 100}% ${language}`
      if ((await page.evaluate('document.documentElement.lang')) !== language) await page.click('#other')
      await page.click('[data-tab=collection]')
      await cds(v, '!state.chosen && !state.then')
      const [below] = (await words('#views button')).flatMap((w) => (w.marked ? [w.marked] : []))
      const icon = await page.evaluate(() => {
        const r = /** @type {Element} */ (document.querySelector('#more svg')).getBoundingClientRect()
        return (r.top + r.bottom) / 2
      })
      for (const { tab, high } of await words()) {
        if (Math.abs(high - icon) > 1) wrong.push(`${here}, ${tab}: ${(high - icon).toFixed(1)} px under the line of the menu's icon`)
        const word = (await words()).find((w) => w.tab === tab)
        assert.ok(word)
        for (const [name, x, y] of /** @type {const} */ ([['its left edge', word.from + 2, word.high], ['its right edge', word.to - 2, word.high], ['the top of the window', word.middle, 1], ['just under it', word.middle, word.bottom + 13], ['its middle', word.middle, word.high]])) {
          await page.evaluate('window.clicked.length = 0')
          await press(x, y)
          const got = await page.evaluate('window.clicked.join()')
          if (got !== tab) wrong.push(`${here}, ${tab}, ${name}: ${got || 'nobody'}`)
        }
        await cds(v, `(state.chosen?.album.id ?? 'collection') === '${tab}' && !state.then`, 4000).catch(async () => wrong.push(`${here}, ${tab}: ${await open()} is open`))
        await v.wait(60)
        const now = (await words()).filter((w) => w.marked !== null)
        if (tab === 'collection') { if (now.length) wrong.push(`${here}: a mark over the logo, or on ${now.map((w) => w.tab)}`) }
        else if (now.length !== 1 || now[0].tab !== tab) wrong.push(`${here}, ${tab}: the mark is on ${now.map((w) => w.tab)}`)
        else if (now[0].marked?.some((v, i) => Math.abs(v - below[i]) > 0.03)) wrong.push(`${here}, ${tab}: the mark is at ${now[0].marked.map((v) => v.toFixed(2))} of its first letter, and below at ${below.map((v) => v.toFixed(2))}`)
      }
    }
    const [, download, support] = await words()
    await page.click('[data-tab=collection]')
    await cds(v, '!state.chosen && !state.then')
    await press(support.middle, support.high, 10)
    await press(download.middle, download.high, 10)
    await cds(v, `state.chosen?.album.id === 'download'`, 4000).catch(async () => wrong.push(`Support and at once Download: ${await open()} is open`))
    assert.deepEqual(wrong, [])
    return 'at 100, 150 and 200%, in both languages, what is pressed is what opens, and the mark is on its first letter as in the row below'
  }],
  'nothing but the pile, until its moment': [{ screen: 'desk' }, async (v) => {
    const { page } = v
    await page.waitForSelector('#enter.ready', { timeout: SLOW })
    // The picture there is while the pieces of the signature become cases, with nothing over it.
    await page.evaluate(() => {
      document.body.classList.remove('outside')
      document.body.classList.add('arriving')
      document.getElementById('door')?.classList.add('gone') // as a press leaves it, without its covers
      document.getElementById('enter')?.style.setProperty('visibility', 'hidden')
    })
    await v.wait(600)
    /** @type {string[]} */
    const wrong = []
    for (const [width, height] of [[1603, 859], [1920, 1080], [2400, 1000], [1000, 800], [500, 900]]) {
      await page.setViewport({ width, height })
      await page.evaluate('window.cds.fit(), window.cds.render()')
      const { data, info } = await sharp(await page.screenshot({ type: 'png' })).greyscale().raw().toBuffer({ resolveWithObject: true })
      let [beside, pile] = [0, 0]
      for (let i = 0; i < data.length; i += info.channels) {
        if (Math.abs(data[i] - data[0]) < 14) continue // the ground, as the corner has it, light or dark
        const x = (i / info.channels) % info.width / info.width
        if (Math.abs(x - 0.5) * width > Math.max(0.3 * width, 0.24 * height)) beside++
        else pile++
      }
      if (process.argv.includes('--shots')) await page.screenshot({ path: `shots/pile-${width}.jpg`, type: 'jpeg', quality: 80 })
      if (beside) wrong.push(`${width}x${height}: ${beside} pixels beside the pile`)
      assert.ok(pile > 2000, `${width}x${height}: there is no pile`)
    }
    assert.deepEqual(wrong, [])
    return 'in wide, square and tall windows only the five cases of the pile are seen'
  }],
  'a desk, by keyboard, in Spanish': [{ screen: 'desk', language: 'es-AR', reduced: true }, async (v) => {
    await enter(v)
    await v.page.click('#views [data-view=floor]')
    assert.equal(await v.page.evaluate('window.cds.mixAt(Math.round(window.cds.state.goal)).floor'), 1, 'another view took its time with less movement asked for')
    await v.page.click('#views [data-view=crate]')
    await v.page.focus('#stage')
    assert.equal(await v.page.$eval('[data-tab=support]', (e) => e.textContent), 'Apoyar')
    assert.deepEqual(await v.page.$$eval('#get a.main', (all) => all.map((a) => /** @type {HTMLAnchorElement} */ (a).href)), [support.links.windows, support.links.portable, support.links.android], 'on a PC the installer is first, and the others are there')
    await v.page.keyboard.press('Enter')
    await cds(v, 'state.chosen')
    await v.wait(900)
    await v.page.keyboard.press('Escape')
    await cds(v, '!state.chosen && !state.then')
    await v.page.focus('[data-tab=support]')
    await v.page.keyboard.press('Enter')
    await v.page.waitForSelector('#support-words:not([inert])')
    const said = await v.page.$eval('#support-words', (e) => /** @type {HTMLElement} */ (e).innerText)
    assert.equal(await v.page.evaluate(`window.cds.albums.find(({ id }) => id === 'support').title`), 'Apoyar')
    assert.doesNotMatch(said, /undefined|null/, 'a word is missing')
    assert.doesNotMatch(said.replace(/US\$(?:5|15|30)\b/g, ''), /[$€%]|\d{2}/, 'an unexpected amount or number')
    assert.equal(await v.page.$$eval('#support-words .cases li', (all) => all.length), support.goals.today.length)
    assert.equal(await v.page.$eval('#giving a.main:not(.side)', (e) => /** @type {HTMLAnchorElement} */ (e).href), new URL(support.links.fourthwall).href)
    assert.ok(await v.page.$eval('#giving .actions a[href="/discord/"]', (e) => e.getBoundingClientRect().bottom < /** @type {HTMLElement} */ (document.getElementById('support-words')).getBoundingClientRect().bottom), 'the Discord has to be looked for')
    assert.deepEqual(await v.page.$$eval('#giving a[href*=sponsors]', (all) => all.map((e) => [/** @type {HTMLAnchorElement} */ (e).href, e.className])), [[support.links.sponsors, 'act']], 'GitHub Sponsors is one small link')
    assert.deepEqual(await v.page.$$eval('#giving .support-amounts a', (all) => [...new Set(all.map((e) => /** @type {HTMLAnchorElement} */ (e).href))]), [new URL(support.links.fourthwall).href])
    assert.deepEqual(await v.page.$$eval('#giving .support-amounts a', (all) => all.map((e) => e.textContent?.trim())), ['US$5', 'US$15', 'US$30'])
    assert.deepEqual(await v.page.$$eval('#support-words .free-ways a', (all) => all.map((a) => /** @type {HTMLAnchorElement} */ (a).href)), [support.links.source, support.links.issues])
    // Without system share, "Contarle a alguien" copies the Spanish address and says so.
    await v.page.evaluate(() => {
      const w = /** @type {any} */ (window)
      w.__copied = ''
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (/** @type {string} */ text) => { w.__copied = text } }, configurable: true })
    })
    await v.page.click('#support-words [data-share]')
    await v.page.waitForFunction(() => document.querySelector('#support-words .free-note')?.textContent === 'Dirección copiada', { timeout: 5000 })
    assert.equal(await v.page.evaluate(() => /** @type {any} */ (window).__copied), 'https://shelfworn.dev/es/')
    await v.page.keyboard.press('?')
    await v.page.waitForSelector('#settings[open]')
    assert.equal(await v.page.$$eval('#settings .set-own.keys section', (all) => all.length), 5, 'the keys screen is in five groups')
    await v.page.keyboard.press('?')
    await v.page.waitForSelector('#settings:not([open])')
    return 'takes a case out, puts it back, opens Support with the amounts and both ways to give, and shows the grouped keys'
  }],
  'an address with #download, and the way back': [{ screen: 'phone', hash: '#download', reduced: true }, async (v) => {
    await v.page.waitForSelector('#door', { hidden: true, timeout: SLOW }) // no door to come through
    await v.page.waitForSelector('#download-words:not([inert])', { timeout: 8000 })
    assert.deepEqual(await v.page.$$eval('#get a.main', (all) => all.map((a) => /** @type {HTMLAnchorElement} */ (a).href)), [support.links.android, support.links.windows, support.links.portable], 'on a telephone with Android its own is first, and the others are there')
    // Whole, above where the words fade out at the foot of the lid; the Discord comes after the buttons.
    assert.ok(await v.page.$eval('#get a.main', (e) => e.getBoundingClientRect().bottom <= /** @type {HTMLElement} */ (document.getElementById('download-words')).getBoundingClientRect().bottom - 24), 'the first button is not whole')
    assert.ok(await v.page.$eval('#get .get-discord', (e) => e.getBoundingClientRect().top >= /** @type {Element} */ (document.querySelector('#get .actions')).getBoundingClientRect().bottom), 'the Discord is between the words and the buttons')
    // Once still, the quality goes up and empties the canvas. Of the whole page: a piece of it makes Chrome change its size, and the app draw again.
    await v.wait(SOFT ? 12000 : 2500)
    const { data, info } = await sharp(await v.page.screenshot()).resize(39, 78, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true })
    const above = data.subarray(info.width * 6, info.width * 40)
    assert.ok(above.reduce((sum, one) => sum + one, 0) / above.length > 20, 'the case is not drawn once all is still')
    assert.deepEqual(await v.page.$$eval('#get a.pill, #get a.act', (all) => all.map((a) => /** @type {HTMLAnchorElement} */ (a).href)), [new URL('/discord/', v.page.url()).href, 'https://github.com/icacerescai/shelfworn/blob/main/docs/code-signing-policy.md'])
    assert.deepEqual(await v.page.$$eval('#ways a', (all) => all.map((a) => /** @type {HTMLAnchorElement} */ (a).href)), [support.links.source, support.links.releases])
    const en = await v.page.$eval('#download-words', (e) => /** @type {HTMLElement} */ (e).innerText)
    assert.doesNotMatch(en, /empty|Coming soon/i)
    assert.match(en, /Windows\s+10 or 11, 64-bit/i)
    assert.match(en, /If Windows asks[\s\S]*More info[\s\S]*Run anyway[\s\S]*administrator/i)
    assert.match(en, /apply for code signing again later[\s\S]*Code signing policy/i)
    assert.match(en, /if Android asks, allow your browser to install apps/i)
    assert.match(en, /one file for Windows[\s\S]*nothing installed[\s\S]*slow USB stick[\s\S]*couple of minutes/i)
    assert.match(en, /Android\s+8 or newer/i)
    // Upright, the other language is in the menu.
    await v.page.tap('#more')
    await v.page.waitForSelector('#menu[open]')
    await v.page.$eval('#menu .narrow-row', (e) => /** @type {HTMLElement} */ (e).click())
    await v.page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
    await v.page.waitForSelector('#menu:not([open])')
    const es = await v.page.$eval('#download-words', (e) => /** @type {HTMLElement} */ (e).innerText)
    assert.doesNotMatch(es, /vacía|Pronto/i)
    assert.match(es, /Windows\s+10 u 11, de 64 bits/i)
    assert.match(es, /Si Windows pregunta[\s\S]*Más información[\s\S]*Ejecutar de todas formas[\s\S]*administrador/i)
    assert.match(es, /volver a solicitar la firma[\s\S]*Code signing policy/i)
    assert.match(es, /si Android pregunta, permite que tu navegador instale apps/i)
    assert.match(es, /Android\s+8 o posterior/i)
    await cds(v, 'state.chosen?.open > 0.9 && window.cds.placed().length === 1')
    await v.page.goBack()
    await cds(v, '!state.chosen')
    // The mark follows the case with the next picture.
    await v.page.waitForSelector('[data-tab=collection][aria-current]', { timeout: 8000 })
    return 'opens on its case with Android and Windows, each with its notes, and the source in both languages, and the telephone’s back button puts it away'
  }],
  'a desk, with a disc playing': [{ screen: 'desk' }, async (v) => {
    await v.page.evaluate(() => {
      const w = /** @type {any} */ (window)
      const { createMediaElementSource } = AudioContext.prototype
      w.through = 0
      AudioContext.prototype.createMediaElementSource = function (/** @type {HTMLMediaElement} */ audio) {
        w.through++
        return createMediaElementSource.call(this, audio)
      }
    })
    await unpainted(v)
    await enter(v)
    await v.page.evaluate(`void window.cds.player.play('roller-disco')`)
    await cds(v, 'now.playing')
    const keys = async (/** @type {string} */ all) => {
      for (const key of all) {
        await v.page.keyboard.press(/** @type {'1' | '2'} */ (key))
        await v.wait(110)
      }
    }
    await keys('12')
    await v.wait(900)
    assert.deepEqual(await v.page.evaluate('[window.cds.snake.on, window.through]'), [false, 0], 'asleep, the sound goes its usual way')
    await keys('121212')
    await cds(v, 'window.cds.serpent.settled() === 1')
    /** @type {{ at: number, energy: number }[]} */
    const heard = []
    for (let i = 0; i < 12; i++) {
      heard.push(/** @type {{ at: number, energy: number }} */ (await v.page.evaluate('({ at: window.cds.player.position().at, energy: window.cds.serpent.levels().energy() })')))
      await v.wait(100)
    }
    if (process.argv.includes('--shots')) await v.page.screenshot({ path: 'shots/desk-dance.jpg', type: 'jpeg', quality: 82 })
    assert.equal(await v.page.evaluate('window.cds.snake.on'), true, 'six presses wake it')
    assert.ok(heard.every((h) => h.energy > 0.02) && heard[11].energy !== heard[0].energy, `it hears nothing: ${JSON.stringify(heard)}`)
    assert.ok(heard[11].at > heard[0].at + 0.8, 'the music went on')
    await v.page.keyboard.press('Escape')
    await cds(v, '!window.cds.snake.ear && now.playing')
    await keys('121212')
    await cds(v, 'window.cds.snake.on')
    assert.equal(await v.page.evaluate('window.through'), 1, 'the second time the way is already there')
    return 'asleep it touches nothing; awake it follows the real music, which goes on, and it goes back to sleep'
  }],
  // In the crate, where one drag is one disc and the taps below find what they aim at. The list of comics never comes: a
  // comic or a book passes in silence on the site, which has no recordings of paper.
  'a telephone, in the hand': [{ screen: 'phone', before: async (page) => { await page.evaluateOnNewDocument(() => { localStorage.setItem('view', 'crate'); localStorage.setItem('floor-first', '1') }) }, gate: (path) => (path === '/api/comics' ? new Promise(() => {}) : undefined) }, async (v) => {
    await v.page.evaluate(() => {
      const w = /** @type {any} */ (window)
      const { start } = AudioBufferSourceNode.prototype
      Object.assign(w, { felt: [], heard: 0 })
      navigator.vibrate = (ms) => w.felt.push(ms) > 0
      AudioBufferSourceNode.prototype.start = function (/** @type {number | undefined} */ when, /** @type {number | undefined} */ offset, /** @type {number | undefined} */ duration) {
        w.heard++
        return start.call(this, when, offset, duration)
      }
    })
    await unpainted(v)
    await enter(v)
    await v.wait(1500)
    /** What is felt and heard of something done. @param {() => Promise<unknown>} act */
    const of = async (act, ms = 900) => {
      await v.page.evaluate('window.felt.length = window.heard = 0')
      await act()
      await v.wait(ms)
      return /** @type {[number[], number]} */ (await v.page.evaluate('[window.felt, window.heard]'))
    }
    const { touchscreen } = v.page
    const drag = async () => {
      await touchscreen.touchStart(330, 400)
      for (let i = 1; i <= 24; i++) {
        await touchscreen.touchMove(330 - 11 * i, 400)
        await v.wait(16)
      }
    }
    assert.deepEqual(await of(drag, 500), [[], 0], 'while it is dragged')
    assert.deepEqual(await of(() => touchscreen.touchEnd()), [[8], 1], 'let go on another disc')
    assert.deepEqual(await of(() => touchscreen.tap(196, 380), 1500), [[12], 1], 'a disc taken out')
    assert.deepEqual(await of(() => touchscreen.tap(196, 390), 1500), [[15], 1], 'its case opened')
    assert.deepEqual(await of(() => v.page.tap('#back'), 1800), [[12], 1], 'put back')
    await v.page.tap('#more')
    await v.page.waitForSelector('#menu[open]')
    assert.ok(await v.page.$$eval('#menu [hidden]', (all) => all.length > 0 && all.every((e) => !e.getClientRects().length)), 'the menu shows what there is not')
    await v.wait(400)
    await mkdir('shots', { recursive: true })
    await v.page.screenshot({ path: 'shots/phone-menu.jpg', type: 'jpeg', quality: 82 })
    await v.page.waitForSelector('#menu .round', { visible: true })
    await v.page.tap('#menu .round')
    // The taller menu now reaches the old (60, 770) tap; use the visible backdrop.
    await touchscreen.tap(5, 390)
    await v.page.waitForSelector('#menu:not([open])')
    assert.deepEqual(await of(() => v.page.tap('[data-tab=support]'), 2000), [[], 0], 'silenced')
    return 'each thing done is felt once, with its sound; not while dragging, and not when silenced'
  }],
  'a desk whose graphics card is taken away': [{ screen: 'desk', reduced: true }, async (v) => {
    await enter(v)
    await v.page.evaluate(() => {
      const gl = /** @type {HTMLCanvasElement} */ (document.getElementById('stage')).getContext('webgl2')
      Object.assign(window, { card: gl?.getExtension('WEBGL_lose_context') })
    })
    await v.page.evaluate('window.cds.quality.limit(0), window.cds.fit()') // as on a good card, with something to come down from
    await v.page.click('[data-tab=support]')
    await v.wait(1500)
    const level = await v.page.evaluate('window.cds.quality.level()')
    await v.page.evaluate('window.card.loseContext()')
    await v.page.waitForSelector('body.dark')
    await v.page.evaluate('window.card.restoreContext()')
    await v.page.waitForSelector('body:not(.dark)')
    await v.wait(1500)
    await v.page.screenshot({ path: 'shots/desk-card-back.jpg', type: 'jpeg', quality: 82 })
    assert.ok(/** @type {number} */ (await v.page.evaluate('window.cds.quality.level()')) > /** @type {number} */ (level), 'it asks the card for as much as before')
    await v.page.evaluate('window.card.loseContext()')
    await v.page.waitForSelector('body.flat #plain li button', { timeout: 15000 })
    assert.ok(await v.page.$eval('#support-words', (e) => e.getClientRects().length > 0), 'the words went with it')
    await v.page.screenshot({ path: 'shots/desk-card-gone.jpg', type: 'jpeg', quality: 82 })
    v.errors.splice(0, v.errors.length, ...v.errors.filter((e) => !/WebGL/.test(e))) // it is what this visit is about
    return 'given back, it draws again and asks for less; not given back, the same discs go on flat'
  }],
  'a browser without 3D': [{ screen: 'phone', webgl: false }, async (v) => {
    await v.page.waitForSelector('#plain li button', { timeout: SLOW })
    const first = await v.page.evaluate(() => /** @type {HTMLAnchorElement[]} */ ([...document.querySelectorAll('a.main')]).filter((a) => a.getBoundingClientRect().bottom < innerHeight).map((a) => a.href))
    assert.deepEqual(first, [support.links.android, support.links.windows, support.links.portable], 'the downloads have to be looked for')
    await v.page.click('#plain li button')
    await v.page.waitForSelector('#plain [aria-pressed=true]')
    for (let i = 0; i < 50 && !heard(v).length; i++) await v.wait(100)
    assert.ok(heard(v).length > 0, 'no music was asked for')
    v.errors.splice(0, v.errors.length, ...v.errors.filter((e) => !/WebGL/.test(e))) // it is what this visit is about
    return 'both downloads are the first thing, the discs are a list, and they play'
  }],
  'when the code of the comics does not come': [() => {
    assert.ok(comicsChunk, 'the part of the comics found in web/dist')
    return { screen: 'desk', gate: (path) => (path === comicsChunk ? new Promise(() => {}) : undefined) }
  }, async (v) => {
    await enter(v)
    await v.page.waitForFunction('window.cds.shown() && !document.getElementById("door")', { timeout: SLOW })
    assert.equal(await v.page.evaluate(() => document.body.classList.contains('flat')), false)
    return 'the door does not wait for it: the discs are let in'
  }],
  'when the app fails after the door is pressed': [() => {
    assert.ok(appChunk, 'dynamic app chunk found in web/dist')
    /** @type {(ok: boolean) => void} */
    let release = () => {}
    const held = new Promise((resolve) => { release = resolve })
    return {
      screen: 'desk',
      gate: (path) => (path === appChunk ? held : undefined),
      before: async (page) => {
        await page.evaluateOnNewDocument(() => {
          const w = /** @type {any} */ (window)
          w.__unhandled = []
          w.__contexts = []
          w.__liveNodes = 0
          addEventListener('unhandledrejection', (e) => w.__unhandled.push(String(e.reason)))
          const NativeAC = window.AudioContext
          window.AudioContext = /** @type {any} */ (function (/** @type {AudioContextOptions | undefined} */ opts) {
            const ctx = new NativeAC(opts)
            w.__contexts.push(ctx)
            return ctx
          })
          const { start } = AudioBufferSourceNode.prototype
          AudioBufferSourceNode.prototype.start = function (/** @type {number | undefined} */ when, /** @type {number | undefined} */ offset, /** @type {number | undefined} */ duration) {
            w.__liveNodes++
            this.addEventListener('ended', () => { w.__liveNodes = Math.max(0, w.__liveNodes - 1) }, { once: true })
            return start.call(this, when, offset, duration)
          }
        })
      },
      extra: { release: (/** @type {boolean} */ ok) => release(ok) }
    }
  }, async (v, extra) => {
    await v.page.waitForSelector('#enter', { timeout: SLOW })
    await v.page.click('#enter')
    await v.page.waitForSelector('#signature svg', { timeout: 15000 })
    await v.wait(800)
    extra.release(false)
    await v.page.waitForSelector('body.flat #plain li button', { timeout: 15000 })
    await v.wait(1000)
    const after = await v.page.evaluate(() => {
      const w = /** @type {any} */ (window)
      const leftOver = ['#door', '#signature', '#pieces'].filter((sel) => {
        const el = document.querySelector(sel)
        if (!el) return false
        const r = el.getBoundingClientRect()
        return getComputedStyle(el).display !== 'none' && (el.querySelector('svg') || (r.width > 0 && r.height > 0))
      })
      return {
        flat: document.body.classList.contains('flat'),
        signatureSvg: Boolean(document.querySelector('#signature svg')),
        leftOver,
        openContexts: w.__contexts.map((/** @type {AudioContext} */ c) => c.state).filter((/** @type {string} */ s) => s !== 'closed'),
        unhandled: w.__unhandled
      }
    })
    assert.equal(after.flat, true, 'flat page not shown')
    assert.equal(after.signatureSvg, false, 'signature SVG left over the flat page')
    assert.deepEqual(after.leftOver, [], `door/signature elements left visible: ${after.leftOver.join(', ')}`)
    assert.deepEqual(after.openContexts, [], `door audio context still open: ${after.openContexts.join(', ')}`)
    assert.deepEqual(after.unhandled, [], `unhandled rejections: ${after.unhandled.join('; ')}`)
    await v.page.click('#plain li button')
    await v.page.waitForSelector('#plain [aria-pressed=true]', { timeout: 5000 })
    for (let i = 0; i < 50 && !heard(v).length; i++) await v.wait(100)
    assert.ok(heard(v).length > 0, 'flat page cannot play audio')
    v.errors.splice(0, v.errors.length, ...v.errors.filter((e) => !/503|Service Unavailable|Failed to fetch dynamically imported module|Importing a module script failed/i.test(e)))
    return 'on a failed chunk after the press, the signature and sound stop at once, no unhandled rejection fires, and the flat page plays cleanly'
  }],
  'when the app takes fifteen seconds after the door is pressed': [() => {
    assert.ok(appChunk, 'dynamic app chunk found in web/dist')
    /** @type {(ok: boolean) => void} */
    let release = () => {}
    const held = new Promise((resolve) => { release = resolve })
    return {
      screen: 'desk',
      gate: (path) => (path === appChunk ? held : undefined),
      before: async (page) => {
        await page.evaluateOnNewDocument(() => {
          const w = /** @type {any} */ (window)
          w.__unhandled = []
          addEventListener('unhandledrejection', (e) => w.__unhandled.push(String(e.reason)))
        })
      },
      extra: { release: (/** @type {boolean} */ ok) => release(ok) }
    }
  }, async (v, extra) => {
    await v.page.waitForSelector('#enter', { timeout: SLOW })
    const pressedAt = Date.now()
    const timer = setTimeout(() => extra.release(true), 15000)
    try {
      await v.page.click('#enter')
      await v.page.waitForSelector('#signature svg', { timeout: 15000 })
      // Wait for the ~6 s signature animation to finish while the 15 s load is still pending.
      await v.page.waitForFunction(() => {
        const svg = document.querySelector('#signature svg')
        if (!svg) return false
        const bars = [...svg.querySelectorAll('svg > g:last-of-type > rect')].slice(-5)
        const groups = [...svg.querySelectorAll('svg > g')]
        const word = groups[0]
        const tag = groups[1]
        return bars.length === 5 && bars.every((b) => Number(b.getAttribute('opacity')) >= 0.99) && Boolean(word) && getComputedStyle(word).display !== 'none' && Boolean(tag) && getComputedStyle(tag).display !== 'none'
      }, { timeout: 14000 })
      // Sample the finished logo three times while the 15 s load is still pending: it must stay whole and still.
      /** @type {{ outside: boolean, whole: boolean, boxes: number[][] }[]} */
      const samples = []
      for (let i = 0; i < 3; i++) {
        await v.wait(1800)
        samples.push(await v.page.evaluate(() => {
          const svg = /** @type {SVGSVGElement | null} */ (document.querySelector('#signature svg'))
          const bars = svg ? [...svg.querySelectorAll('svg > g:last-of-type > rect')].slice(-5) : []
          const groups = svg ? [...svg.querySelectorAll('svg > g')] : []
          const word = groups[0]
          const tag = groups[1]
          const boxes = [...bars, word, tag].filter(Boolean).map((el) => {
            const r = el.getBoundingClientRect()
            return [r.left, r.top, r.width, r.height].map((n) => Math.round(n * 10) / 10)
          })
          const whole = Boolean(svg) && boxes.length === 7 && boxes.every(([l, t, w, h]) => w > 10 && h > 5 && l >= -1 && t >= -1 && l + w <= innerWidth + 1 && t + h <= innerHeight + 1)
          return { outside: document.body.classList.contains('outside'), whole, boxes }
        }))
      }
      assert.ok(Date.now() - pressedAt < 15000, 'samples completed before 15 s release')
      for (const s of samples) {
        assert.equal(s.outside, true, 'collection cut in before app was ready')
        assert.equal(s.whole, true, `finished logo not whole while waiting: ${JSON.stringify(s.boxes)}`)
      }
      for (let i = 1; i < samples.length; i++) {
        for (let b = 0; b < samples[0].boxes.length; b++) {
          for (let c = 0; c < 4; c++) {
            assert.ok(Math.abs(samples[i].boxes[b][c] - samples[0].boxes[b][c]) <= 0.5, `finished logo moved while waiting: ${JSON.stringify(samples[0].boxes[b])} vs ${JSON.stringify(samples[i].boxes[b])}`)
          }
        }
      }
      await v.page.waitForSelector('#door', { hidden: true, timeout: SLOW })
      await v.page.waitForFunction(() => !document.body.classList.contains('outside') && Boolean(/** @type {any} */ (window).cds?.shown?.()), { timeout: SLOW })
      const unhandled = await v.page.evaluate(() => /** @type {any} */ (window).__unhandled)
      assert.deepEqual(unhandled, [], `unhandled rejections: ${unhandled.join('; ')}`)
      return `finished logo stayed whole and still across ${samples.length} samples during a 15 s load, then entered the collection cleanly`
    } finally {
      clearTimeout(timer)
      extra.release(true)
    }
  }]
}
const wanted = process.argv.slice(2).filter((a) => !a.startsWith('--')).join(' ')
const waiting = Object.entries(VISITS).filter(([name]) => name.includes(wanted))
/** @param {(typeof waiting)[number]} visit */
async function go([name, [howOrFn, act]]) {
  const spec = typeof howOrFn === 'function' ? howOrFn() : howOrFn
  const { extra, ...how } = /** @type {any} */ (spec)
  /** @type {Visit} */
  const v = await visit(how).catch((/** @type {Error} */ error) => {
    console.error(`NO  ${name}: it could not begin: ${error.message}`)
    throw error
  })
  try {
    const found = await /** @type {any} */ (act)(v, extra)
    assert.deepEqual(v.errors, [], 'errors')
    assert.deepEqual(v.outside, [], 'asked outside')
    assert.deepEqual(unsigned(v), [], 'without its content in its name')
    assert.deepEqual(await v.page.browserContext().cookies(), [], 'cookies')
    console.log(`ok  ${name}: ${found}`)
  } catch (error) {
    console.error(`NO  ${name}: ${/** @type {Error} */ (error).message}\n    said: ${JSON.stringify(v.errors)}`)
    throw error
  } finally {
    await v.close()
  }
}
let wrong = waiting.length === 0
const { found, files } = await lookForPrivate()
if (found.length) {
  console.error(`NO  something private in web/dist:\n    ${found.join('\n    ')}`)
  wrong = true
} else console.log(`ok  nothing private in the ${files} files of web/dist`)
await Promise.all((SOFT ? [1] : [1, 2, 3]).map(async () => {
  for (let one = waiting.shift(); one; one = waiting.shift()) await go(one).catch(() => (wrong = true))
}))
process.exit(wrong ? 1 : 0)
