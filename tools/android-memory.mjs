// What the app takes of a real telephone's memory with the comics that are on it: on the shelf, with a volume in the hand,
// after some pages, and once all its small pages are made, which reads the whole of its file. It asks an app that is open
// there, a debug or a trial build with comics among its folders. It installs nothing, writes no file and changes no setting.
//
//   node tools/android-memory.mjs [--serial id] [--app dev.shelfworn.app.trial] [--volume 1] [--pages 10] [--most 150]
//
// `--volume`: which of the first of the shelf, from 1. It fails if the app is no longer the same process at the end, or if its own
// process, which has the graphics card's memory too, takes more than `--most` megabytes over the shelf's while it reads.
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { openLine, wait } from './android-line.mjs'

const { values } = parseArgs({ options: { serial: { type: 'string' }, app: { type: 'string', default: 'dev.shelfworn.app.trial' }, volume: { type: 'string', default: '1' }, pages: { type: 'string', default: '10' }, most: { type: 'string', default: '150' } } })
const { adb, pid, call, page, until, close } = await openLine(values)

/** Megabytes that a process has for itself and its part of what is shared, and how much of it is graphics. @param {string} id */
function of(id) {
  const says = adb('shell', `dumpsys meminfo ${id} || true`)
  const mb = (/** @type {RegExp} */ what) => Math.round(Number(what.exec(says)?.[1] ?? 0) / 1024)
  return { all: mb(/TOTAL PSS:\s+(\d+)/) || mb(/^\s*TOTAL\s+(\d+)/m), graphics: mb(/Graphics:\s+(\d+)/) }
}
/** The page's own process is Android's and not the app's: of those of any WebView, the largest is the one that is in front. */
function pageOf() {
  const ids = adb('shell', 'ps -A -o PID,NAME | grep sandboxed_process || true').split('\n').flatMap((line) => /^\s*(\d+)/.exec(line)?.[1] ?? [])
  return Math.max(0, ...ids.map((id) => of(id).all))
}
/** @type {Record<string, { app: number, graphics: number, page: number, free: number }>} */
const seen = {}
function look(/** @type {string} */ when) {
  const { all, graphics } = of(pid)
  seen[when] = { app: all, graphics, page: pageOf(), free: Math.round(Number(/MemAvailable:\s+(\d+)/.exec(adb('shell', 'cat /proc/meminfo'))?.[1]) / 1024) }
  console.log(when.padEnd(24), Object.entries(seen[when]).map(([what, mb]) => `${what} ${String(mb).padStart(5)} MB`).join('   '))
}

try {
  await until(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length > 0, 'the comics')
  const from = performance.now()
  await page(() => /** @type {any} */ (window).cds.showCollection('comics'))
  await until(() => {
    const { cds } = /** @type {any} */ (window)
    const s = cds.comics.state()
    return cds.collection === 'comics' && s.ready && !s.coming
  }, 'the covers in sight')
  const { volumes, made } = await page(() => /** @type {any} */ (window).cds.comics.state())
  console.log(`${volumes} volumes; those in sight have their covers ${((performance.now() - from) / 1000).toFixed(1)} s after they are asked for, ${made} made since the app began`)
  await wait(3000)
  look('the shelf')
  await until(() => {
    const s = /** @type {any} */ (window).cds.comics.state()
    return s.settled >= s.volumes
  }, 'the covers of the rest', 600000)
  look('with all the covers')
  await page((/** @type {number} */ n) => {
    const { comics } = /** @type {any} */ (window).cds
    comics.take(comics.items[n], n)
  }, Number(values.volume) - 1)
  await until(() => /** @type {any} */ (window).cds.comics.state().out?.phase === 'held', 'the volume in the hand')
  await wait(2000)
  look('in the hand')
  await page(() => /** @type {any} */ (window).cds.comics.open())
  await until(() => {
    // Which way it is read may have to be said, and a person would.
    if (document.querySelector('.comic-ask')) throw new Error('say on the phone which way it is read')
    return /** @type {any} */ (window).cds.comics.state().holds === 'reading'
  }, 'the reader: if the phone asks which way the volume is read, answer it there')
  await wait(1500)
  look('open')
  const key = await page(() => (/** @type {any} */ (window).cds.comics.reader().state().rtl ? 'ArrowLeft' : 'ArrowRight'))
  for (let n = 0; n < Number(values.pages); n++) {
    for (const type of ['keyDown', 'keyUp']) await call('Input.dispatchKeyEvent', { type, key, code: key })
    await wait(900)
  }
  look(`after ${values.pages} pages`)
  for (let was = -1, n = 0; n !== was;) {
    was = n
    adb('shell', 'input keyevent KEYCODE_WAKEUP')
    await wait(8000)
    n = await page(() => /** @type {any} */ (window).cds.comics.reader().state().memory.small)
  }
  look('all its small pages')
  assert.equal(adb('shell', `pidof ${values.app} || true`).trim(), pid, 'the app was closed on the way')
  const more = Math.max(...Object.values(seen).map((s) => s.app)) - seen['with all the covers'].app
  assert.ok(more <= Number(values.most), `reading took ${more} MB more of the app's own process`)
  console.log(`ok: the app was never closed, and reading took ${more} MB more of its own process`)
} finally {
  close()
}
process.exit()
