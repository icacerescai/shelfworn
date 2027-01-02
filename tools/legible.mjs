// Whether everything on the controls is read over covers made to be hard: pale, of strong colours, half white
// and half black, striped, and one alone in the dark. Each letter is compared with what is right round it on the page; and over
// the glass also with the worst of what is behind the whole word, as if it had no shade of its own.
// What is full or has a line is asked too in each state it can be in, off and on, under the pointer, with the keyboard and pressed (pill-states.mjs).
// It fails under 4.5 to 1, or 3 to 1 for a drawing; and if the controls change anything of the picture outside
// their own shape, as the light of a disc. The covers are invented.
//
//   node tools/legible.mjs [--over black,pale,colour,halves,stripes] [--moving] [--out folder] [--query light] [--theme light] [--background room] [--view floor] [--scenes view,case,bars] [--gpu fast|integrated|none]
//
// --moving looks also while the discs go by; --out keeps the pictures. `none` draws with the processor, and takes minutes.
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { openPage } from './browser.mjs'
import { pillStates } from './pill-states.mjs'

const { values } = parseArgs({ options: { over: { type: 'string', default: 'black,pale,colour,halves,stripes' }, moving: { type: 'boolean' }, out: { type: 'string' }, query: { type: 'string', default: '' }, theme: { type: 'string', default: 'dark' }, background: { type: 'string', default: 'plain' }, view: { type: 'string', default: 'floor' }, size: { type: 'string', default: '1920x1080' }, scenes: { type: 'string', default: 'view,case' }, gpu: { type: 'string', default: 'fast' } } })
const [WIDTH, HEIGHT] = values.size.split('x').map(Number)
const LEAST = { text: 4.5, icon: 3 }
const ROUND = 3 // points round a letter that the eye tells it from
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
if (values.out) await mkdir(values.out, { recursive: true })

const svg = (/** @type {string} */ inside) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1000" viewBox="0 0 1000 1000">${inside}</svg>`)).png().toBuffer()
const name = (/** @type {string} */ ink, /** @type {number} */ i) => `<text x="70" y="150" font-family="Georgia" font-size="96" fill="${ink}">Number ${i + 1}</text>`
/** @type {Record<string, (i: number) => string>} */
const COVERS = {
  black: (i) => `<rect width="1000" height="1000" fill="#0c0b0e"/>${name('#6d655c', i)}`,
  pale: (i) => {
    const [paper, ink] = [['#f4f2ec', '#22222a'], ['#e9efe4', '#3f7a52'], ['#efe3e2', '#8a3a5a'], ['#ffffff', '#b23a2e'], ['#e8dfc8', '#4a4238'], ['#e6edf3', '#3d6b96']][i % 6]
    const shape = [`<circle cx="320" cy="640" r="210" fill="none" stroke="${ink}" stroke-width="14"/>`, `<path d="M120 860L500 420L880 860z" fill="${ink}"/>`, `<rect x="90" y="560" width="820" height="22" fill="${ink}"/><rect x="90" y="620" width="520" height="22" fill="${ink}"/>`][i % 3]
    return `<rect width="1000" height="1000" fill="${paper}"/>${name(ink, i)}${shape}`
  },
  colour: (i) => {
    const [a, b, c] = [['#ff5a36', '#b04de0', '#ff9f1c'], ['#3ddc2f', '#7a4ea3', '#b7f03a'], ['#3d7dff', '#67d6c0', '#1b2bd0'], ['#ffd21f', '#ff3d7f', '#ff8a00'], ['#e0568f', '#4420a8', '#ff7ab8'], ['#00a88f', '#f2e14c', '#016a8c']][i % 6]
    return `<defs><linearGradient id="g" x1="${(i * 37) % 100}%" y1="0%" x2="100%" y2="100%"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient></defs><rect width="1000" height="1000" fill="url(#g)"/>${name('#fff', i)}`
  },
  halves: (i) => [
    `<rect width="1000" height="1000" fill="#fff"/><rect x="500" width="500" height="1000" fill="#000"/>`,
    `<rect width="1000" height="1000" fill="#000"/><path d="M0 0H1000L0 1000z" fill="#fff"/>`,
    `<rect width="1000" height="1000" fill="#fff"/><rect y="500" width="1000" height="500" fill="#000"/>`,
    `<rect width="1000" height="1000" fill="#fff"/>${Array.from({ length: 5 }, (_, k) => `<rect x="${k * 200}" width="100" height="1000" fill="#000"/>`).join('')}`,
    `<rect width="1000" height="1000" fill="#000"/><circle cx="500" cy="500" r="330" fill="#fff"/>`,
    `<rect width="1000" height="1000" fill="#808080"/><path d="M0 1000L1000 0V1000z" fill="#fff"/>`
  ][i % 6],
  // As a sleeve of narrow lines, with something drawn on them: what is hardest to read through.
  stripes: (i) => {
    const [a, b] = [['#ff9f1c', '#7a2e12'], ['#ffffff', '#101014'], ['#ffd8a0', '#c1440e']][i % 3]
    return `<rect width="1000" height="1000" fill="${a}"/>${Array.from({ length: 16 }, (_, k) => `<rect y="${k * 62}" width="1000" height="30" fill="${b}"/>`).join('')}<circle cx="500" cy="600" r="180" fill="#fff"/>`
  }
}
/** @param {string} over */
async function collection(over) {
  const covers = await Promise.all(Array.from({ length: 12 }, (_, i) => svg(COVERS[over](i))))
  return {
    albums: Array.from({ length: 30 }, (_, i) => ({ id: `l${String(i).padStart(12, '0')}`, title: `Record number ${i + 1}`, artist: `Somebody ${String(Math.floor(i / 3) + 1).padStart(3, '0')}`, year: 1960 + i, tracks: 10, hasCover: true })),
    cover: async (/** @type {string} */ id) => ({ bytes: covers[Number(id.slice(1)) % covers.length], type: 'image/png' }),
    tracks: (/** @type {string} */ id) => Array.from({ length: 10 }, (_, i) => ({ id: `t${id.slice(1)}${i}`, title: `Song ${i + 1}`, seconds: 200 })),
    audio: async () => ({ path: '', size: 0, missing: 'file_gone' })
  }
}

const linear = Float64Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4))

const STILL = '*, *::before, *::after { transition: none !important; animation: none !important }'
const READ = '#views button, #more, #search-button, #help-button, #close-up, #note, #menu, #settings'
const CONTROLS = '#views, #media, #close-up, #fresh, #more, #search-button, #help-button, #surprise, #note, dialog'
/** Only the picture and the glass on it, and only the picture. */
const GLASS_ONLY = `${STILL} #guides, :is(${CONTROLS}) * { opacity: 0 !important } :is(${CONTROLS}) { outline: none !important; box-shadow: none !important; -webkit-text-fill-color: transparent !important }`
const PICTURE = `${STILL} body > :not(#stage), dialog { opacity: 0 !important }`
const ALONE = `${STILL} html, body, dialog::backdrop { background: #000 !important } #stage { opacity: 0 } body * { background-color: transparent !important; box-shadow: none !important; text-shadow: none !important; filter: none !important } :is(${READ}), :is(#menu, #help) * { -webkit-text-fill-color: #fff !important; color: #fff !important } #menu input { --cream: #fff } [aria-pressed]::before, [aria-pressed] span::before { display: none !important }`
/** On a light page the letters are dark, and dark ones are drawn thinner: alone they are dark on white too, and seen the other way round. */
const DARK = values.theme === 'light'
const LETTERS = DARK ? ALONE.replaceAll('#000', '#t').replaceAll('#fff', '#000').replaceAll('#t', '#fff') : ALONE
/** @param {import('puppeteer-core').Page} page */
const shot = async (page) => {
  const { data, info } = await sharp(/** @type {Buffer} */ (await page.screenshot())).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}
/** Changes how the page is seen, at the same moment. @param {import('puppeteer-core').Page} page @param {string} css */
const set = (page, css) => page.evaluate(async (css) => {
  document.getElementById('for-measuring')?.remove()
  document.head.append(Object.assign(document.createElement('style'), { id: 'for-measuring', textContent: css }))
  const { cds } = /** @type {any} */ (window)
  document.body.classList.toggle('measured') // the glass looks again at where its pieces are
  await Promise.resolve()
  cds.render()
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
}, css)
/**
 * How many points of the picture are not as they would be with no controls, outside their shapes, and the most one changes.
 * @param {import('puppeteer-core').Page} page
 */
async function outside(page) {
  const picture = async (/** @type {string} */ css) => (await set(page, css), shot(page))
  let off = await picture(PICTURE)
  let on = off
  // A cover can still be on its way, and that is not the controls: with none, it has to be twice the same.
  for (let left = 10; left; left--) {
    on = await picture(GLASS_ONLY)
    const again = await picture(PICTURE)
    if (off.data.every((v, i) => Math.abs(v - again.data[i]) < 3)) break
    assert.ok(left > 1, 'the picture does not come to rest')
    off = again
    await wait(300)
  }
  await set(page, STILL) // without it the panel unfolds again
  const boxes = await page.evaluate((controls) => [...document.querySelectorAll(controls)].filter((e) => e.checkVisibility({ opacityProperty: true })).map((e) => {
    const { left, top, right, bottom } = e.getBoundingClientRect()
    return [left - 1, top - 1, right + 1, bottom + 1]
  }), CONTROLS)
  await set(page, '')
  let [changed, most] = [0, 0]
  let at = [0, 0]
  for (let y = 0, i = 0; y < on.height; y++) for (let x = 0; x < on.width; x++, i += 3) {
    const by = Math.max(Math.abs(on.data[i] - off.data[i]), Math.abs(on.data[i + 1] - off.data[i + 1]), Math.abs(on.data[i + 2] - off.data[i + 2]))
    if (by < 3 || boxes.some(([l, t, r, b]) => x >= l && x < r && y >= t && y < b)) continue
    changed++
    if (by > most) [most, at] = [by, [x, y]]
  }
  return { changed, most: `by up to ${most} of 255, at ${at}` }
}
/**
 * Each thing that is read against what is round it. Two pictures of the same moment: as it is, and only its
 * letters. Of each, the contrast that 95 of each 100 of its points have at the least.
 * @param {import('puppeteer-core').Page} page
 */
async function contrast(page) {
  const light = (/** @type {ArrayLike<number>} */ d, /** @type {number} */ i) => 0.2126 * linear[d[i]] + 0.7152 * linear[d[i + 1]] + 0.0722 * linear[d[i + 2]]
  await set(page, STILL) // the same moment in both, also when the discs are on their way
  const boxes = await page.evaluate(() => [...document.querySelectorAll('#views button, #media button, #more, #search-button, #help-button, #surprise, #close-up :is(button, #bar-name, #bar-quality, #bar-time), #note.on, #menu .sounds, #menu .time, #menu button, #menu input, #settings :is(h2, dt, dd, button)')].flatMap((e) => {
    if (e.closest('[disabled]') || !e.checkVisibility({ opacityProperty: true })) return []
    /** @type {{ says: string, kind: 'text' | 'icon', glass: boolean, x: number, y: number, width: number, height: number }[]} */
    const all = []
    const keep = (/** @type {Element | Range} */ of, /** @type {'text' | 'icon'} */ kind) => {
      const { x, y, width, height } = of.getBoundingClientRect()
      if (width) all.push({ says: (e.textContent || e.getAttribute('aria-label') || e.id).trim().slice(0, 24), kind, glass: !e.closest('dialog, #note'), x, y, width, height })
    }
    if (e instanceof HTMLInputElement) keep(e, 'icon')
    for (const svg of e.querySelectorAll('svg')) keep(svg, 'icon')
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement?.checkVisibility()) continue
      const range = document.createRange()
      range.selectNodeContents(walker.currentNode)
      keep(range, 'text')
    }
    return all
  }))
  const as = await shot(page)
  await set(page, LETTERS)
  const mask = await shot(page)
  if (DARK) mask.data.forEach((v, i) => (mask.data[i] = 255 - v))
  await set(page, GLASS_ONLY)
  const bare = await shot(page)
  const ink = light(await page.evaluate(() => (getComputedStyle(document.documentElement).getPropertyValue('--cream').match(/\w\w/g) ?? []).map((v) => parseInt(v, 16))), 0)
  await set(page, '')
  return boxes.map((b) => {
    const all = []
    /** @type {number[]} */
    const behind = []
    // A panel is of one colour, and that is what its letters are read against, by the body of each and not by its edge: the picture
    // of only the letters can be a part of a point to one side of the other. Its colours, one by one, are asked by tools/look.mjs.
    /** @type {Map<number, number>} */
    const grounds = new Map()
    if (!b.glass) for (let y = Math.max(0, Math.floor(b.y)); y < Math.min(as.height, b.y + b.height); y++) for (let x = Math.max(0, Math.floor(b.x)); x < Math.min(as.width, b.x + b.width); x++) {
      const i = (y * as.width + x) * 3
      if (mask.data[i] < 8) grounds.set(light(as.data, i), (grounds.get(light(as.data, i)) ?? 0) + 1)
    }
    const ground = [...grounds].sort((a, c) => c[1] - a[1])[0]?.[0]
    for (let y = Math.max(0, Math.floor(b.y)); y < Math.min(as.height, b.y + b.height); y++) for (let x = Math.max(0, Math.floor(b.x)); x < Math.min(as.width, b.x + b.width); x++) {
      const i = (y * as.width + x) * 3
      const under = light(bare.data, i)
      behind.push((Math.max(ink, under) + 0.05) / (Math.min(ink, under) + 0.05))
      if (mask.data[i] < 245) continue
      let [round, points] = [0, 0]
      for (let v = Math.max(0, y - ROUND); v <= Math.min(as.height - 1, y + ROUND); v++) for (let u = Math.max(0, x - ROUND); u <= Math.min(as.width - 1, x + ROUND); u++) {
        const j = (v * as.width + u) * 3
        if (mask.data[j] < 8) (round += light(as.data, j), points++)
      }
      if (!points) continue // deep inside a thick letter
      const [p, q] = [light(as.data, i), ground ?? round / points]
      all.push((Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05))
    }
    all.sort((a, c) => a - c)
    behind.sort((a, c) => a - c)
    return { says: b.says, kind: b.kind, glass: b.glass, points: all.length, least: all[Math.floor(all.length * (b.glass ? 0.05 : 0.5))] ?? 0, behind: behind[Math.floor(behind.length * 0.05)] ?? 0 }
  }).filter((b) => b.points > 12)
}

/** @type {string[]} */
const unread = []
/** @param {import('puppeteer-core').Page} page @param {string} where */
async function look(page, where) {
  // And what has a ground of its own, off and on, with a hand on it: that is asked of its colours, as the picture is only of how it is now.
  for (const line of (await pillStates(page)).wrong) {
    console.log(`BAD ${where}: ${line}`)
    unread.push(`${where}: ${line}`)
  }
  const all = await contrast(page)
  assert.ok(all.length, `nothing to read: ${where}`)
  const least = (/** @type {'text' | 'icon'} */ kind) => all.filter((b) => b.kind === kind).sort((a, b) => a.least - b.least)[0]
  const said = /** @type {const} */ (['text', 'icon']).map(least).filter(Boolean).map((b) => `${b.kind} ${b.least.toFixed(2)} "${b.says}"`)
  const under = all.filter((b) => b.least < LEAST[b.kind] || (b.glass && b.behind < LEAST[b.kind]))
  const bare = all.filter((b) => b.glass && b.kind === 'text').sort((a, b) => a.behind - b.behind)[0]
  if (bare) said.push(`with no shade ${bare.behind.toFixed(2)} "${bare.says}"`)
  // What a control does to the picture round it, it does each time: a moment of the shelf that was still on its way, only once.
  let { changed, most } = await outside(page)
  for (let again = 2; again && changed; again--) ({ changed, most } = await outside(page))
  console.log(`${under.length || changed ? 'BAD' : 'ok '} ${where}: at the least ${said.join(', ')}; outside the controls ${changed} points changed${changed ? `, ${most}` : ''}`)
  if (changed) unread.push(`${where}: ${changed} points outside the controls changed, ${most}`)
  unread.push(...under.map((b) => `${where}: "${b.says}" ${b.least.toFixed(2)}${b.glass ? `, with no shade ${b.behind.toFixed(2)}` : ''}`))
}
/** Until what comes and goes has come, however busy the card is. @param {import('puppeteer-core').Page} page */
const settle = (page) => page.evaluate(async (times) => {
  const { cds } = /** @type {any} */ (window)
  cds.freeze(true)
  // The room takes a while to have its colour, and it is no control's doing.
  const from = performance.now()
  if (cds.backdrop.get() !== 'plain') {
    cds.freeze(false)
    cds.wake()
    while (!cds.backdrop.settled() && performance.now() - from < 6000) await new Promise((resolve) => setTimeout(resolve, 50))
    await new Promise((resolve) => setTimeout(resolve, 600)) // and it comes back to its place, after the shelf
    cds.freeze(true)
  }
  while (!cds.ready()) { // the covers on their way are part of the picture
    cds.render()
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  for (let i = 0; i < times; i++) {
    cds.render()
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}, values.gpu === 'none' ? 12 : 40) // drawn by the processor each is long, and they count by time

// The letters alone have to have the edges that they have on the page. There Chrome draws them in grey, and with no ground under them in
// colours, a third of a point each: half a stroke was taken for the body of its letter, and read as fainter than its ink.
const SAME_EDGES = '--disable-lcd-text'

for (const over of values.over.split(',')) {
  const { page, close } = await openPage({ query: `sharp=1&${values.query}`, width: WIDTH, height: HEIGHT, gpu: values.gpu === 'fast' ? true : values.gpu === 'none' ? false : 'integrated', collection: await collection(over), open: true, more: [SAME_EDGES], before: (page) => page.evaluateOnNewDocument(() => {
    // A controller that is plugged in here would move the shelf.
    navigator.getGamepads = () => []
  }) })
  try {
    /** @param {string} scene */
    const keep = async (scene) => {
      await settle(page)
      if (values.out) await page.screenshot({ path: join(values.out, `${over}-${scene}.png`) })
      await look(page, `${over}, ${scene}`)
    }
    await page.evaluate((view, theme, background) => {
      const { cds } = /** @type {any} */ (window)
      cds.theme.set(theme)
      cds.backdrop.set(background)
      cds.player.position = () => ({ at: 61, of: 200 })
      Object.assign(cds.now, { albumId: cds.albums[12].id, playing: true })
      cds.tutorial.skip()
      cds.hud.come(6e6)
      cds.show(view)
      // This collection has one medium: the bar of the media is put there as when there are four.
      const media = /** @type {HTMLElement} */ (document.getElementById('media'))
      media.hidden = false
      media.innerHTML = ['All', 'Music', 'Comics', 'Books'].map((name, i) => `<button aria-pressed="${!i}">${name}</button>`).join('')
    }, values.view, values.theme, values.background)
    for (const scene of values.scenes.split(',')) {
      await page.evaluate((scene) => {
        const { cds } = /** @type {any} */ (window)
        cds.freeze(false)
        if (scene === 'case') cds.choose(cds.state.goal)
        // Something went wrong, and it is said over the discs.
        const note = /** @type {HTMLElement} */ (document.getElementById('note'))
        note.textContent = 'The file is gone. Song 1'
        note.className = 'on'
      }, scene)
      await wait(1900)
      await keep(scene)
      await page.evaluate(() => (/** @type {HTMLElement} */ (document.getElementById('note')).className = ''))
      if (scene === 'bars') continue
      // With a disc in the hand the menu's button is not there.
      if (!await page.$eval('#more', (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) continue
      await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
      await page.click('#more')
      await page.mouse.move(900, 500)
      await wait(900)
      await keep(`${scene} and menu`)
      if (scene === 'view' && values.moving) await goingBy(page, over)
      await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
      await page.keyboard.press('Escape')
      await wait(500)
      if (scene === 'case') continue
      await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('controls'))
      await wait(500)
      await keep('view and keys')
      await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    }
  } finally {
    await close()
  }
}
assert.deepEqual(unread, [])
process.exit()

/** Ten moments of the discs going by behind the menu, at a hand's pace. @param {import('puppeteer-core').Page} page @param {string} over */
async function goingBy(page, over) {
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const real = performance.now.bind(performance)
    let t = real()
    performance.now = () => t
    Object.assign(window, { onward: () => (t += 1000 / 60), back: () => (performance.now = real) })
    cds.state.goal += 10
  })
  for (let i = 0; i < 10; i++) {
    await page.evaluate(async () => {
      const { cds, onward } = /** @type {any} */ (window)
      const { state } = cds
      for (let k = 0; k < 16; k++) {
        onward()
        const { goal } = state
        state.goal = Math.min(goal, state.scroll + 0.75)
        cds.step(1 / 60)
        state.goal = goal
        cds.render()
        await new Promise((resolve) => setTimeout(resolve, 4))
      }
    })
    await look(page, `${over}, moving ${i + 1}`)
  }
  await page.evaluate(() => /** @type {any} */ (window).back())
}
