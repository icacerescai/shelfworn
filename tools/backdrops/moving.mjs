// node tools/backdrops/moving.mjs [--card fast|integrated] [--until 5] [--to film.mp4]: a film without sound of the room as each of its lamps lights up. A disc, a comic
// and a book, each first with all the room in its colour and then with the standing lamp as warm as at rest; and a disc that sounds, with the small lights breathing.
// The page's clock is moved by hand, picture by picture, as on a PC that is never late. Needs ffmpeg.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values } = parseArgs({ options: { card: { type: 'string', default: 'fast' }, until: { type: 'string', default: '999' }, to: { type: 'string', default: join(STAGE, 'movimiento/luces.mp4') } } })
const HZ = 60
const ALL = 'Todo el cuarto toma el color', WARM = 'La lámpara de pie se queda cálida', BREATH = 'Suena la música: las luces pequeñas respiran'
/** What is done, and how many seconds are given to it. @typedef {{ medium: 'music' | 'comics' | 'books', name: string, for: number, says: string, how?: 'warm' | 'plays' }} Step */
/** @type {Step[]} */
const WAY = [
  { medium: 'music', name: 'Grey Weather', for: 0.9, says: 'En reposo' },
  { medium: 'music', name: 'Greenhouse', for: 3.4, says: ALL }, { medium: 'music', name: 'Greenhouse', for: 2, says: WARM, how: 'warm' },
  { medium: 'comics', name: 'Rain on Pier Four', for: 3.4, says: ALL }, { medium: 'comics', name: 'Rain on Pier Four', for: 2, says: WARM, how: 'warm' },
  { medium: 'books', name: 'Letters to a Bridge', for: 3.4, says: ALL }, { medium: 'books', name: 'Letters to a Bridge', for: 2, says: WARM, how: 'warm' },
  { medium: 'music', name: 'Take One Out', for: 9.5, says: BREATH, how: 'plays' }
]
const { page, close, wrong } = await openBoth({ gpu: values.card === 'integrated' ? 'integrated' : true, query: 'sharp=1', width: 1920, height: 1080 })
await mkdir(join(STAGE, 'movimiento'), { recursive: true })
await mkdir(join(STAGE, 'work'), { recursive: true })
const part = join(STAGE, 'work/part-lights.mp4')
try {
  // All of it has been seen once, and each kind is left at the first of its own.
  for (const { medium, name } of [...WAY].reverse()) await goTo(page, { medium, view: 'crate', name, backdrop: 'room' })
  await page.evaluate(() => {
    let clock = performance.now()
    /** @type {FrameRequestCallback[]} */
    let waiting = []
    performance.now = () => clock
    window.requestAnimationFrame = (then) => waiting.push(then)
    window.cancelAnimationFrame = () => void (waiting = [])
    const label = Object.assign(document.createElement('div'), { id: 'film-label' })
    label.style.cssText = 'position:fixed;left:2.6vw;top:4.2vh;z-index:99;font:600 1.7vw "Schibsted Grotesk",sans-serif;letter-spacing:-0.01em;color:#f5ebdd;opacity:.9;text-shadow:0 0 1em #000a'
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
        ;/** @type {any} */ (window).arrives?.()
      }
    })
  })
  await wait(500)
  const film = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(HZ), '-i', '-', '-an', '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', part], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true })
  let pictures = 0
  let owed = 0
  const began = performance.now()
  for (const step of WAY) {
    if (pictures / HZ >= Number(values.until)) break
    await page.evaluate(({ medium, name, how, says }) => {
      const { cds } = /** @type {any} */ (window)
      const label = /** @type {HTMLElement} */ (document.getElementById('film-label'))
      label.textContent = says
      if (how === 'warm') {
        // As it was before anything was chosen, and it goes there as slowly as to any other colour.
        const lamp = cds.backdrop.lamps().find((/** @type {any} */ l) => l.light.name === 'lamp')
        lamp.goal.set(...lamp.light.rest)
        lamp.ownGoal = 1
        return cds.wake()
      }
      if (cds.collection !== medium) cds.showCollection(medium)
      // The shelf goes dark between one kind and another, and only then is the other there.
      Object.assign(window, { arrives() {
        if (cds.collection !== medium) return
        Object.assign(window, { arrives: null })
        const slot = cds.rows.row().findIndex((/** @type {any} */ a) => a.title === name || a.volume?.title === name)
        if (slot < 0) throw new Error(`no ${name}`)
        cds.state.goal = slot
        if (how === 'plays') Object.assign(cds.now, { playing: true, albumId: cds.rows.album(slot).id, trackId: 'made-up' })
        cds.wake()
      } })
    }, step)
    console.log(`${(pictures / HZ).toFixed(2)} s: ${step.medium}, ${step.name}: ${step.says}`)
    for (owed += step.for * HZ; owed >= 1; owed--, pictures++) {
      await page.evaluate((ms) => /** @type {any} */ (window).tick(ms), 1000 / HZ)
      if (!film.stdin.write(await page.screenshot({ type: 'jpeg', quality: 96, optimizeForSpeed: true }))) await once(film.stdin, 'drain')
    }
  }
  film.stdin.end()
  await once(film, 'close')
  console.log(`${pictures} pictures, ${(pictures / HZ).toFixed(1)} s, taken in ${Math.round((performance.now() - began) / 1000)} s`)
  // In two goes, so that what the size allows is given to the dark, where bands would be seen.
  const log = join(STAGE, 'work/two-goes')
  const rate = `${Math.floor(Math.min(6000, (14 * 8 * 1000) / (pictures / HZ)))}k`
  for (const go of [1, 2]) execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', part, '-an', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.2', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-b:v', rate, '-maxrate', '9M', '-bufsize', '12M', '-aq-mode', '3', '-pass', String(go), '-passlogfile', log, ...(go === 1 ? ['-f', 'null', '-'] : ['-movflags', '+faststart', values.to])], { windowsHide: true })
  console.log(`${values.to}: ${((await stat(values.to)).size / 1e6).toFixed(1)} MB`)
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
await rm(join(STAGE, 'work/two-goes-0.log'), { force: true })
await rm(join(STAGE, 'work/two-goes-0.log.mbtree'), { force: true })
process.exit()
