// How evenly the shelf moves under a finger on a real telephone. It asks the page of an app that is open there, through the
// WebView's own door for developers (a debug or a trial build), and drags with touches. It installs nothing and changes no
// setting. With --page, that app runs another page's program and models until it is next started, so a change to what is
// drawn can be tried with no APK. Its workers and its styles are still the app's.
//
//   node tools/android-smooth.mjs [--serial id] [--app dev.shelfworn.app.trial] [--page folder] [--runs 5] [--most 20] [--open] [--plastic 2]
//
// `--page`: a folder made with `node android/web/build.mjs <folder>`. It fails if the discs take more than `--most`
// milliseconds a picture, the middle one of the runs. `--open`: also with the case in front taken out and open, turned by the
// finger; `--plastic`: with that sample of the case's plastic, while there are samples. The phone has to be unlocked, with discs on its shelf.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { openLine, wait } from './android-line.mjs'

const { values } = parseArgs({ options: { serial: { type: 'string' }, app: { type: 'string', default: 'dev.shelfworn.app.trial' }, page: { type: 'string' }, runs: { type: 'string', default: '5' }, most: { type: 'string', default: '20' }, open: { type: 'boolean' }, plastic: { type: 'string' } } })
const { adb, call, page, until, close } = await openLine(values)

/**
 * Starts the page again with the program and the models of a folder. The app answers for its own files before anybody else
 * can, so its program is kept from starting, and this one is given to the page as text. @param {string} folder
 */
async function load(folder) {
  const read = (/** @type {string} */ file) => readFileSync(join(folder, file)).toString('base64')
  await call('Page.enable')
  await call('Network.enable')
  await call('Page.setBypassCSP', { enabled: true })
  await call('Network.setBlockedURLs', { urls: ['*/src/main.js'] })
  const { identifier } = await call('Page.addScriptToEvaluateOnNewDocument', { source: `(${(/** @type {Record<string, string>} */ models) => {
    const asked = window.fetch
    window.fetch = (what, how) => {
      const { pathname } = new URL(what instanceof Request ? what.url : String(what), location.href)
      return models[pathname] ? asked(`data:model/gltf-binary;base64,${models[pathname]}`) : asked(what, how)
    }
  }})(${JSON.stringify(Object.fromEntries(['case', 'double'].map((name) => [`/models/${name}.glb`, read(`models/${name}.glb`)])))})` })
  await call('Page.reload')
  await wait(1500)
  assert.equal(await page(() => 'cds' in window), false, "the app's own program started")
  await page(async (/** @type {string} */ text) => {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
    await import(URL.createObjectURL(new Blob([bytes], { type: 'text/javascript' })))
  }, read('src/main.js'))
  await call('Page.removeScriptToEvaluateOnNewDocument', { identifier })
  await call('Network.setBlockedURLs', { urls: [] })
  await until(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.shown(), 'the shelf')
  await wait(3000)
}

/** A finger that goes along a line at an even pace, whether or not the page keeps up. @param {[number, number][]} way @param {number} ms */
async function drag(way, ms) {
  const touch = (/** @type {string} */ type, /** @type {[number, number][]} */ ...points) => call('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) })
  const at = (/** @type {number} */ k) => {
    const n = Math.min(way.length - 2, Math.floor(k * (way.length - 1)))
    const part = k * (way.length - 1) - n
    return /** @type {[number, number]} */ ([0, 1].map((i) => way[n][i] + (way[n + 1][i] - way[n][i]) * part))
  }
  await touch('touchStart', way[0])
  const moves = []
  for (let from = performance.now(), k = 0; k < 1;) {
    await wait(12)
    k = Math.min(1, (performance.now() - from) / ms)
    moves.push(touch('touchMove', at(k)))
  }
  await Promise.all(moves)
  const took = await page(() => {
    const { ticks, moves } = /** @type {any} */ (window).smooth
    return { gaps: ticks.slice(1).map((/** @type {number} */ t, /** @type {number} */ i) => t - ticks[i]), moves }
  })
  await touch('touchEnd')
  return took
}
const middle = (/** @type {number[]} */ list) => [...list].sort((a, b) => a - b)[list.length >> 1]
/** @param {'music' | 'comics' | 'open'} what `open`: the case that is out, as it is @param {number} runs */
async function measure(what, runs) {
  if (what !== 'open') {
    await page((/** @type {string} */ w) => /** @type {any} */ (window).cds.showCollection(w), what)
    await wait(2500)
  }
  const means = []
  for (let run = 1; run <= runs; run++) {
    adb('shell', 'input keyevent KEYCODE_WAKEUP') // or it goes to sleep: these touches are not a hand to it
    await page(() => { const { smooth } = /** @type {any} */ (window); smooth.ticks = []; smooth.moves = 0 })
    const { gaps, moves } = await drag([[300, 400], [120, 440], [300, 400]], 1800)
    assert.ok(moves > 20, 'the page heard no finger')
    means.push(gaps.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0) / gaps.length)
    const late = gaps.filter((/** @type {number} */ g) => g > 25).length
    const { level, calls, triangles } = await page(() => { const { cds } = /** @type {any} */ (window); const { render } = cds.stage.renderer.info; return { level: cds.quality.level(), calls: render.calls, triangles: render.triangles } })
    console.log(`${what.padEnd(7)} ${run}  ${means[run - 1].toFixed(1)} ms a picture, ${String(Math.round((100 * late) / gaps.length)).padStart(2)} % over 25 ms, the worst ${Math.round(Math.max(...gaps))} ms; level ${level}, ${calls} draws, ${triangles} triangles`)
    await wait(1200)
  }
  return middle(means)
}

try {
  if (values.page) await load(values.page)
  await page(() => {
    const w = /** @type {any} */ (window)
    if (w.smooth) return
    w.smooth = { ticks: [], moves: 0 }
    addEventListener('pointermove', () => w.smooth.moves++, true)
    const tick = (/** @type {number} */ t) => {
      w.smooth.ticks.push(t)
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  const { discs, volumes, was } = await page(() => { const { cds } = /** @type {any} */ (window); return { discs: cds.albums.length, volumes: cds.comics?.state().volumes ?? 0, was: cds.collection } })
  assert.ok(discs, 'there are no discs on this phone')
  if (values.plastic) await page((/** @type {number} */ n) => /** @type {any} */ (window).cds.stage.sample(n), Number(values.plastic))
  const took = await measure('music', Number(values.runs))
  if (values.open) {
    await page(() => { const { cds } = /** @type {any} */ (window); cds.choose(Math.round(cds.state.goal)) })
    await until(() => /** @type {any} */ (window).cds.state.near === 1, 'the case in the hand')
    await page(() => /** @type {any} */ (window).cds.toggleLid())
    await until(() => { const { chosen } = /** @type {any} */ (window).cds.state; return chosen?.open === 1 && chosen.list }, 'the open case and its list')
    await wait(2000)
    const open = await measure('open', Number(values.runs))
    await page(() => /** @type {any} */ (window).cds.leave())
    await wait(1500)
    console.log(`an open case, turned: ${open.toFixed(1)} ms a picture, the middle of ${values.runs}`)
  }
  if (volumes > 1) await measure('comics', 2)
  await page((/** @type {string} */ w) => /** @type {any} */ (window).cds.showCollection(w), was)
  console.log(`discs: ${took.toFixed(1)} ms a picture, the middle of ${values.runs}`)
  assert.ok(took <= Number(values.most), `the discs take more than ${values.most} ms a picture`)
} finally {
  close()
}
