// node tools/backdrops/moving.mjs [one|three] [--card fast|integrated] [--until 5]: films without sound of the room as the shelf goes by, discs, comics and books one after another.
// `one`: with medium strength, along five covers of each, with one taken out and put back and a run along the shelf. `three`: a shorter way, with the
// three strengths one above another, for a phone held upright. The page's clock is moved by hand, picture by picture, as on a PC that is never late. Needs ffmpeg.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { card: { type: 'string', default: 'fast' }, until: { type: 'string', default: '999' } } })
const three = positionals.includes('three')
const HZ = 60
const OUT = join(STAGE, 'movimiento')
/** @typedef {'music' | 'comics' | 'books'} Medium */
/** What is done, and how many seconds are given to it. @typedef {{ medium: Medium, name: string, for: number, how?: 'out' | 'back' }} Step */
const SAID = { music: 'Discos', comics: 'Cómics', books: 'Libros' }
/** Four that are gone to one by one, and the last one from the other end of the shelf. @param {Medium} medium @param {string[]} names @returns {Step[]} */
const along = (medium, names) => [
  ...names.slice(0, 4).map((name) => ({ medium, name, for: 2.4 })),
  { medium, name: names[3], for: 1.75, how: /** @type {const} */ ('out') }, { medium, name: names[3], for: 1, how: /** @type {const} */ ('back') },
  { medium, name: names[4], for: 2.5 }
]
/** @type {Step[]} */
const WAY = three
  ? [['music', 'Greenhouse'], ['music', 'Take One Out'], ['comics', 'Breakwater'], ['comics', 'Noon at Pillar Nine'], ['books', 'Moth Season'], ['books', 'The Green Atlas']].map(([medium, name]) => ({ medium: /** @type {Medium} */ (medium), name, for: 3.35 }))
  : [
      ...along('music', ['Waltz for Wires', 'Greenhouse', 'Grey Weather', 'Coast Road', 'Take One Out']),
      ...along('comics', ['Rain on Pier Four', 'Breakwater', 'Last Car South', 'Bloom Circuit', 'Rain on Pier Four']),
      ...along('books', ['North by Rain', 'Letters to a Bridge', 'Violet Hours', 'The Green Atlas', 'Salt and Thread'])
    ]
/** Of the medium strength, how much each is (LIT in src/backdrop.js). */
const STRENGTHS = three ? [['Suave', 0.3 / 0.6], ['Media', 1], ['Fuerte', 1.05 / 0.6]] : [['', 1]]
const [width, height] = three ? [1280, 720] : [1920, 1080]
const { page, close, wrong } = await openBoth({ gpu: values.card === 'integrated' ? 'integrated' : true, query: 'sharp=1', width, height })
await mkdir(OUT, { recursive: true })
const parts = STRENGTHS.map((_, i) => join(STAGE, `work/part-${three ? i : 'one'}.mp4`))
try {
  // All of it has been seen once, and each kind is left at the first of its own.
  for (const medium of /** @type {const} */ (['books', 'comics', 'music'])) for (const { name } of WAY.filter((s) => s.medium === medium && !s.how).reverse()) await goTo(page, { medium, view: 'arc', name, backdrop: 'room' })
  await page.evaluate(() => {
    let clock = performance.now()
    /** @type {FrameRequestCallback[]} */
    let waiting = []
    performance.now = () => clock
    window.requestAnimationFrame = (then) => waiting.push(then)
    window.cancelAnimationFrame = () => void (waiting = [])
    const label = Object.assign(document.createElement('div'), { id: 'film-label' })
    label.style.cssText = 'position:fixed;left:2.6vw;top:4.2vh;z-index:99;font:600 2vw "Schibsted Grotesk",sans-serif;letter-spacing:-0.01em;color:#f5ebdd;opacity:.86;text-shadow:0 0 1em #000a'
    document.body.append(label)
    const quiet = new CSSStyleSheet()
    document.adoptedStyleSheets.push(quiet)
    quiet.replaceSync(':is(#views, #media, #close-up, #fresh, #more, #help-button, #surprise, #note, #guides) { opacity: 0 !important; transition: none !important }')
    Object.assign(window, {
      tick(/** @type {number} */ ms) {
        clock += ms
        const now = waiting
        waiting = []
        for (const then of now) then(clock)
      },
      /** The same picture with another strength; the light it has is given back. @param {string} said @param {number} much */
      shine(said, much) {
        const { cds } = /** @type {any} */ (window)
        label.textContent = said
        const light = cds.backdrop.scene().children[0].material.uniforms.uLeft.value
        const was = light.clone()
        light.multiplyScalar(much)
        cds.stage.draw(...cds.last)
        light.copy(was)
      }
    })
    const { cds } = /** @type {any} */ (window)
    const { draw } = cds.stage
    cds.stage.draw = (/** @type {any[]} */ ...what) => draw(...(cds.last = what))
  })
  await wait(500)
  const films = parts.map((to) => spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(HZ), '-i', '-', '-an', '-vf', `${three ? 'scale=1080:608:flags=lanczos:' : 'scale='}in_range=pc:out_range=tv,format=yuv420p`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', to], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true }))
  let pictures = 0
  let owed = 0
  const began = performance.now()
  for (const step of WAY) {
    if (pictures / HZ >= Number(values.until)) break
    const done = await page.evaluate(async ({ medium, name, how }) => {
      const { cds } = /** @type {any} */ (window)
      if (how === 'out') return cds.choose(cds.state.goal), 'out'
      if (how === 'back') return (cds.comics.holds() ? cds.comics.back() : cds.leave()), 'back'
      if (cds.collection !== medium) return cds.showCollection(medium), 'other'
      const slot = cds.rows.row().findIndex((/** @type {any} */ a) => a.title === name || a.volume?.title === name)
      if (slot < 0) throw new Error(`no ${name}`)
      cds.state.goal = slot
      cds.wake()
      return `slot ${slot}`
    }, step)
    console.log(`${(pictures / HZ).toFixed(2)} s: ${step.medium}, ${step.name}, ${done}`)
    for (owed += step.for * HZ; owed >= 1; owed--, pictures++) {
      await page.evaluate((ms) => /** @type {any} */ (window).tick(ms), 1000 / HZ)
      for (const [i, [said, much]] of STRENGTHS.entries()) {
        // The word changes with the shelf, and not while the one before is still there.
        await page.evaluate((said, names, much, three) => {
          const { cds } = /** @type {any} */ (window)
          const kind = names[/** @type {Medium} */ (cds.collection)]
          const page = /** @type {any} */ (window)
          if (three) page.shine(`${said} · ${kind}`, much)
          else /** @type {HTMLElement} */ (document.getElementById('film-label')).textContent = kind
        }, said, SAID, much, three)
        const { stdin } = films[i]
        if (!stdin.write(await page.screenshot({ type: 'jpeg', quality: 96, optimizeForSpeed: true }))) await once(stdin, 'drain')
      }
    }
  }
  for (const film of films) film.stdin.end()
  await Promise.all(films.map((film) => once(film, 'close')))
  console.log(`${pictures} pictures, ${(pictures / HZ).toFixed(1)} s, taken in ${Math.round((performance.now() - began) / 1000)} s`)
  // In two goes, so that what the size allows is given to the dark, where bands would be seen.
  const to = join(OUT, three ? 'tres-fuerzas.mp4' : 'noche-en-movimiento.mp4')
  const rate = `${Math.floor(Math.min(6000, (three ? 13.5 : 14) * 8 * 1000 / (pictures / HZ)))}k`
  const joined = three ? ['-filter_complex', `${parts.map((_, i) => `[${i}:v]pad=1080:640:0:16:0x0b0a0c[p${i}]`).join(';')};${parts.map((_, i) => `[p${i}]`).join('')}vstack=inputs=3[v]`, '-map', '[v]'] : []
  const log = join(STAGE, 'work/two-goes')
  for (const go of [1, 2]) execFileSync('ffmpeg', ['-v', 'error', '-y', ...parts.flatMap((p) => ['-i', p]), ...joined, '-an', '-c:v', 'libx264', '-profile:v', 'high', '-level', three ? '4.2' : '4.2', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-b:v', rate, '-maxrate', '9M', '-bufsize', '12M', '-aq-mode', '3', '-pass', String(go), '-passlogfile', log, ...(go === 1 ? ['-f', 'null', '-'] : ['-movflags', '+faststart', to])], { windowsHide: true })
  console.log(`${to}: ${((await stat(to)).size / 1e6).toFixed(1)} MB`)
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
await rm(join(STAGE, 'work/two-goes-0.log'), { force: true })
process.exit()
