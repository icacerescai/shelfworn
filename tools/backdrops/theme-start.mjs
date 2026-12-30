// node tools/backdrops/theme-start.mjs [--without]: whether the light page starts light. Every picture that the browser shows is looked at, from the
// first one until the collection is there, with the signature and all, as somebody opens it; and how dark each is.
// `--without`: as it would be if public/theme-start.js did not come, which has to fail.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import { openBoth, wait } from './app.mjs'

const { page, close } = await openBoth({ gpu: process.argv.includes('--integrated') ? 'integrated' : true, query: 'full', theme: 'light', width: 1280, height: 720 })
const OUT = 'stages/claro-052/start'
await mkdir(OUT, { recursive: true })
/** @type {{ at: number, light: number, bytes: Buffer }[]} */
const seen = []
try {
  const address = page.url()
  const browser = page.browser()
  const fresh = await browser.newPage()
  await fresh.setViewport({ width: 1280, height: 720 })
  const cdp = await fresh.createCDPSession()
  cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
    seen.push({ at: metadata.timestamp ?? 0, light: 0, bytes: Buffer.from(data, 'base64') })
    void cdp.send('Page.screencastFrameAck', { sessionId })
  })
  if (process.argv.includes('--without')) {
    await cdp.send('Network.enable')
    await cdp.send('Network.setBlockedURLs', { urls: ['*theme-start.js*'] })
  }
  // Before this there is only an empty tab, which is the browser's.
  await cdp.send('Page.enable')
  cdp.on('Page.frameNavigated', () => (seen.length = 0))
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: 640, maxHeight: 360, everyNthFrame: 1 })
  // The empty tab is seen in white first: its own picture, dark where Windows is, came late and passed for the first one of the page.
  await fresh.evaluate(() => { document.documentElement.style.background = '#fff' })
  while (!seen.length || (await sharp(seen[seen.length - 1].bytes).stats()).channels[0].mean < 250) await wait(50)
  await fresh.goto(address)
  await fresh.waitForFunction(() => /** @type {any} */ (window).cds?.begun && !document.getElementById('signature'), { timeout: 40000 })
  await wait(600)
  await cdp.send('Page.stopScreencast')
} finally {
  await close()
}
for (const s of seen) {
  const { channels: [r, g, b] } = await sharp(s.bytes).stats()
  s.light = 0.2126 * r.mean + 0.7152 * g.mean + 0.0722 * b.mean
}
const from = seen[0].at
const steps = seen.filter((s, i) => i === 0 || Math.abs(s.light - seen[i - 1].light) > 2 || i === seen.length - 1)
for (const s of steps) console.log(`${((s.at - from) * 1000).toFixed(0).padStart(6)} ms  ${s.light.toFixed(0)} of 255`)
const darkest = seen.reduce((a, b) => (b.light < a.light ? b : a))
for (const [name, s] of Object.entries({ darkest, middle: seen[seen.length >> 1] })) await writeFile(`${OUT}/${name}.jpg`, s.bytes)
console.log(`${seen.length} pictures, the darkest ${darkest.light.toFixed(0)} of 255`)
assert.ok(darkest.light > 120, 'the start goes dark')
process.exit()
