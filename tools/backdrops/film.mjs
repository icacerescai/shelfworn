// node tools/backdrops/film.mjs [--with room] [--to file.mp4] [--hz 60]: a film without sound of the shelf going from cover to cover, to see how the
// light behind it changes. The page's clock is moved by hand, picture by picture, so it goes as on a PC that is never late. Needs ffmpeg.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { goTo, openBoth, STAGE, wait } from './app.mjs'

const { values } = parseArgs({ options: { with: { type: 'string', default: 'room' }, to: { type: 'string', default: join(STAGE, 'room/room.mp4') }, hz: { type: 'string', default: '60' } } })
const HZ = Number(values.hz)
/** What is in front, and for how many seconds. From the grey one to the pink one the shelf runs: the room waits for where it stops. @type {[string, number][]} */
const WAY = [['Waltz for Wires', 1.5], ['Greenhouse', 2.7], ['Grey Weather', 2.6], ['Take One Out', 4]]
const { page, close, wrong } = await openBoth({ query: 'sharp=1' })
try {
  for (const [name] of [...WAY].reverse()) await goTo(page, { medium: 'music', view: 'arc', name, backdrop: values.with })
  await page.evaluate(() => /** @type {any} */ (window).cds.hud.come(6e6))
  await page.evaluate(() => {
    let clock = performance.now()
    /** @type {FrameRequestCallback[]} */
    let waiting = []
    performance.now = () => clock
    window.requestAnimationFrame = (then) => waiting.push(then)
    window.cancelAnimationFrame = () => void (waiting = [])
    Object.assign(window, {
      tick(/** @type {number} */ ms) {
        clock += ms
        document.body.classList.remove('quiet')
        const now = waiting
        waiting = []
        for (const then of now) then(clock)
      }
    })
  })
  await wait(700) // the controls have come
  const film = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(HZ), '-i', '-', '-an', '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-maxrate', '10M', '-bufsize', '20M', '-aq-mode', '3', '-movflags', '+faststart', values.to], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true })
  let pictures = 0
  for (const [name, seconds] of WAY) {
    await page.evaluate((name) => {
      const { cds } = /** @type {any} */ (window)
      cds.state.goal = cds.rows.row().findIndex((/** @type {any} */ a) => a.title === name)
      cds.wake()
    }, name)
    for (let i = 0; i < seconds * HZ; i++, pictures++) {
      await page.evaluate((ms) => /** @type {any} */ (window).tick(ms), 1000 / HZ)
      if (!film.stdin.write(await page.screenshot({ type: 'jpeg', quality: 97, optimizeForSpeed: true }))) await once(film.stdin, 'drain')
    }
  }
  film.stdin.end()
  await once(film, 'close')
  console.log(`${values.to}: ${pictures} pictures, ${(pictures / HZ).toFixed(1)} s`)
} finally {
  await close()
  if (wrong.length) console.error('the page complained:', wrong)
}
process.exit(wrong.length ? 1 : 0)
