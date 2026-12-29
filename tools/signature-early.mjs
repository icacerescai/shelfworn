// SAMPLE, thrown away: films the signature of today and the one that leaves as the shelf is ready, side by side, each with its clock.
// It is a film of what the page really showed, at the pace it showed it. The shelf is ready as long after the signature
// began as on a telephone that was timed; the collection is made up. No sound is filmed. Needs ffmpeg.
//
//   node tools/signature-early.mjs [--ready 2800] [--before 1400] [--theme dark|light] [--to folder]
import { execFileSync } from 'node:child_process'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const { values } = parseArgs({ options: { ready: { type: 'string', default: '2800' }, before: { type: 'string', default: '1400' }, theme: { type: 'string', default: 'dark' }, to: { type: 'string', default: 'stages/firma' } } })
const LASTS = 9.6 // seconds of film, from the touch that opens the app
const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
await mkdir(values.to, { recursive: true })

const { page, close } = await openPage({ width: 393, height: 851, scale: 2, gpu: true, mobile: true, collection: /** @type {any} */ (pretendCollection(30, { art: true })), first: false, signature: true, query: 'auto' })
/** @type {Record<string, any>} */
const told = {}
try {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }, { name: 'prefers-color-scheme', value: values.theme }])
  await page.evaluate((theme) => { localStorage.setItem('theme', theme); localStorage.setItem('tutorial', 'done'); localStorage.setItem('seen', '1') }, values.theme)
  const cdp = await page.createCDPSession()
  const home = new URL(page.url())
  // Once unseen, for what is only made the first time.
  await page.reload()
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && !document.getElementById('signature'), { timeout: 60000 })
  for (const which of ['today', 'early']) {
    /** @type {{ at: number, data: string }[]} */
    const frames = []
    const keep = (/** @type {any} */ { data, metadata, sessionId }) => {
      frames.push({ at: metadata.timestamp * 1000, data })
      void cdp.send('Page.screencastFrameAck', { sessionId })
    }
    await page.evaluate(() => sessionStorage.clear())
    home.searchParams.set('ready', values.ready)
    if (which === 'today') home.searchParams.set('whole', '')
    else home.searchParams.delete('whole')
    cdp.on('Page.screencastFrame', keep)
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, everyNthFrame: 1 })
    await page.goto(String(home))
    await page.waitForFunction(() => performance.getEntriesByName('signature begins').length, { timeout: 60000 })
    await wait(LASTS * 1000)
    await cdp.send('Page.stopScreencast')
    cdp.off('Page.screencastFrame', keep)
    const [began, ready, went, begun] = await page.evaluate(() => {
      const mark = (/** @type {string} */ name) => /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName(name)[0])
      return [performance.timeOrigin + mark('signature begins')?.detail, performance.timeOrigin + (mark('signature ready')?.startTime ?? NaN), mark('signature')?.detail, Math.round(performance.getEntriesByType('mark').find((m) => m.name.includes('can be seen'))?.startTime ?? 0)]
    })
    const zero = began - Number(values.before)
    told[which] = { begun, ready: Math.round(ready - zero), went, frames: frames.length }
    const folder = join(values.to, which)
    await rm(folder, { recursive: true, force: true })
    await mkdir(folder)
    const of = frames.filter((f) => f.at >= began - 60 && f.at < zero + LASTS * 1000)
    let list = ''
    for (const [i, f] of of.entries()) {
      await writeFile(join(folder, `${i}.jpg`), Buffer.from(f.data, 'base64'))
      const next = of[i + 1]?.at ?? zero + LASTS * 1000
      list += `file '${i}.jpg'\nduration ${((next - (i ? f.at : zero)) / 1000).toFixed(4)}\n`
    }
    await writeFile(join(folder, 'list.txt'), list)
    const says = which === 'today' ? 'Today' : 'New'
    const text = (/** @type {string} */ what, /** @type {number} */ y, /** @type {number} */ size) => `drawtext=fontfile='C\\:/Windows/Fonts/segoeui.ttf':text='${what}':x=(w-tw)/2:y=${y}:fontsize=${size}:fontcolor=white`
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(folder, 'list.txt'), '-vf', `fps=60,scale=590:1278,pad=610:1390:10:102:0x303030,${text(says, 12, 34)},${text('%{eif\\:trunc(t)\\:d}.%{eif\\:trunc(mod(t*10\\,10))\\:d} s', 54, 34)},format=yuv420p`, '-t', String(LASTS), '-c:v', 'libx264', '-crf', '17', '-preset', 'veryfast', join(values.to, `${which}-${values.theme}.mp4`)], { windowsHide: true, stdio: 'inherit' })
    await rm(folder, { recursive: true, force: true })
  }
  const both = join(values.to, `side-by-side-${values.theme}.mp4`)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', join(values.to, `today-${values.theme}.mp4`), '-i', join(values.to, `early-${values.theme}.mp4`), '-filter_complex', 'hstack', '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', both], { windowsHide: true, stdio: 'inherit' })
  console.log(both, JSON.stringify(told))
} finally {
  await close()
}
process.exit()
