// node tools/backdrops/moving.mjs [--card fast|integrated] [--theme light] [--background plain] [--phone] [--size 1280x720] [--until 5] [--to film.mp4]: a film without sound of the room as it takes the colour of a disc, a
// comic and a book. The page's clock is moved by hand, picture by picture, as on a PC that is never late: two films of the same way go together. Needs ffmpeg.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values } = parseArgs({ options: { card: { type: 'string', default: 'fast' }, theme: { type: 'string', default: 'dark' }, background: { type: 'string', default: 'room' }, phone: { type: 'boolean' }, size: { type: 'string', default: '1920x1080' }, until: { type: 'string', default: '999' }, to: { type: 'string', default: join(STAGE, 'movimiento/luces.mp4') } } })
const HZ = 60
/** Where it goes, and how many seconds are given to it. @type {{ medium: 'music' | 'comics' | 'books', name: string, for: number }[]} */
const WAY = [
  { medium: 'music', name: 'Grey Weather', for: 0.9 }, { medium: 'music', name: 'Greenhouse', for: 2.6 }, { medium: 'comics', name: 'Rain on Pier Four', for: 2.6 },
  { medium: 'books', name: values.phone ? 'Violet Hours' : 'Letters to a Bridge', for: 2.6 }, { medium: 'music', name: 'Take One Out', for: 2.6 }
]
const [width, height] = values.size.split('x').map(Number)
const { page, close, wrong } = await openBoth({ gpu: values.card === 'integrated' ? 'integrated' : true, query: values.phone ? '' : 'sharp=1', width, height, phone: values.phone, theme: values.theme })
await mkdir(join(STAGE, 'movimiento'), { recursive: true })
await mkdir(join(STAGE, 'work'), { recursive: true })
const part = join(STAGE, 'work/part-lights.mp4')
try {
  // All of it has been seen once, and each kind is left at the first of its own.
  for (const { medium, name } of [...WAY].reverse()) await goTo(page, { medium, view: 'crate', name, backdrop: values.background })
  // Their glass is part of the picture, and only goes with them.
  await page.waitForFunction(() => { const { hud, glass } = /** @type {any} */ (window).cds; return !hud.shown() && !glass.changing() }, { timeout: 30000 })
  await page.evaluate(() => {
    let clock = performance.now()
    /** @type {FrameRequestCallback[]} */
    let waiting = []
    performance.now = () => clock
    window.requestAnimationFrame = (then) => waiting.push(then)
    window.cancelAnimationFrame = () => void (waiting = [])
    const quiet = new CSSStyleSheet()
    document.adoptedStyleSheets.push(quiet)
    quiet.replaceSync(':is(#views, #media, #close-up, #fresh, #more, #help-button, #surprise, #note, #guides, #hint) { opacity: 0 !important; transition: none !important }')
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
  const film = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(HZ), '-i', '-', '-an', '-vf', 'crop=trunc(iw/2)*2:trunc(ih/2)*2,scale=in_range=pc:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', part], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true })
  let pictures = 0
  let owed = 0
  const began = performance.now()
  for (const step of WAY) {
    if (pictures / HZ >= Number(values.until)) break
    await page.evaluate(({ medium, name }) => {
      const { cds } = /** @type {any} */ (window)
      if (cds.collection !== medium) cds.showCollection(medium)
      // The shelf goes dark between one kind and another, and only then is the other there.
      Object.assign(window, { arrives() {
        if (cds.collection !== medium) return
        Object.assign(window, { arrives: null })
        const slot = cds.rows.row().findIndex((/** @type {any} */ a) => a.title === name || a.volume?.title === name)
        if (slot < 0) throw new Error(`no ${name}`)
        cds.state.goal = slot
        cds.wake()
      } })
    }, step)
    console.log(`${(pictures / HZ).toFixed(2)} s: ${step.medium}, ${step.name}`)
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
