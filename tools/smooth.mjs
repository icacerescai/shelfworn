// What a person feels: one view after another before the last has settled, a case opened, and the row
// run through in every view. Each picture is timed, and a late one says what
// the page was doing. It fails when the card or the processor goes past its part of a picture's time.
//
//   node tools/smooth.mjs [--screen 4K|1080p] [--scene floor] [--shared [--load 60]] [--hz 60] [--why] [--light | --full] [--integrated]     needs the card
//
// --shared draws an animated wallpaper at the same time, on the same card; --why says what each late picture waited for.
// --light draws the simpler way telephones get; --integrated uses the processor's own graphics, if there are any,
// and draws as the page chooses by itself on such a PC, or whole with --full.
import { parseArgs } from 'node:util'
import { openBackdrop } from './backdrop.mjs'
import { openPage } from './browser.mjs'
import { driverErrors, watchCard } from './card.mjs'

const { values } = parseArgs({ options: { screen: { type: 'string', default: '4K' }, scene: { type: 'string' }, why: { type: 'boolean' }, shared: { type: 'boolean' }, rounds: { type: 'string', default: '1' }, hz: { type: 'string', default: '60' }, load: { type: 'string', default: '60' }, light: { type: 'boolean' }, full: { type: 'boolean' }, integrated: { type: 'boolean' }, n: { type: 'string', default: 'all' } } })
const SCREENS = { '1080p': { width: 1536, height: 864, scale: 1.25 }, '4K': { width: 1280, height: 720, scale: 3 } }
/** Sixty pictures a second are 16.7 ms each: the card keeps almost four for the other programs. The processor works at the same time. `over`: the share of pictures the card may take longer than that for, whatever its clock: on a screen of sixty it slows down, and that is what a person sees. */
const BUDGET = { card: 13, processor: 6, worst: 50, slow: 50, mean: 60, late: 0.01, over: 0.01 }

/** The card's state from which it is asleep. Beside another program that never stops drawing it may not get there. */
const ASLEEP = 5

const began = new Date()
const { page, close, pid } = await openPage({ ...SCREENS[/** @type {keyof typeof SCREENS} */ (values.screen)], gpu: values.integrated ? 'integrated' : true, hz: Number(values.hz), query: `n=${values.n}${values.light ? '&light' : values.integrated && !values.full ? '&auto' : ''}`, more: ['--enable-precise-memory-info', '--enable-webgl-developer-extensions', '--enable-privileged-webgl-extension'] })
const watch = watchCard(pid)
await page.exposeFunction('cardState', () => Math.min(...(watch.seen.state.length < 5 ? [0] : watch.seen.state.slice(-5))))
/** @type {string[]} */
const bad = []
const backdrop = values.shared ? await openBackdrop(Number(values.load)) : null
try {
  await page.evaluate(() => {
    const { cds } = /** @type {any} */ (window)
    const gl = cds.stage.renderer.getContext()
    const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
    /** @type {{ at: number, what: string, ms: number }[]} */
    const did = []
    for (const what of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'generateMipmap', 'linkProgram', 'getProgramParameter', 'renderbufferStorageMultisample', 'getError', 'deleteTexture']) {
      const was = gl[what].bind(gl)
      gl[what] = (/** @type {any[]} */ ...a) => {
        const at = performance.now()
        const out = was(...a)
        did.push({ at, what, ms: performance.now() - at })
        return out
      }
    }
    /** @type {{ at: number, cpu: number, card: number, query: any }[]} */
    const pictures = []
    const draw = cds.stage.draw
    let quiet = false
    cds.stage.draw = (/** @type {any[]} */ ...a) => {
      const from = performance.now()
      const query = !quiet && timer ? gl.createQuery() : null
      if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query)
      draw(...a)
      ends = () => {
        if (query) gl.endQuery(timer.TIME_ELAPSED_EXT)
        pictures.push({ at: performance.now(), cpu: performance.now() - from, card: 0, query })
      }
    }
    // The glass of the controls is drawn on the finished picture, right after.
    let ends = () => {}
    const overIt = cds.glass.draw
    cds.glass.draw = (/** @type {any[]} */ ...a) => {
      overIt(...a)
      ends()
      ends = () => {}
    }
    // The whole of the page's work for a picture, not only the drawing.
    const ask = window.requestAnimationFrame.bind(window)
    /** @type {number[]} */
    const work = []
    /** @type {{ at: number, ms: number, heap: number }[]} */
    const turns = []
    window.requestAnimationFrame = (then) => ask((t) => {
      const from = performance.now()
      then(t)
      work.push(performance.now() - from)
      turns.push({ at: from, ms: performance.now() - from, heap: /** @type {any} */ (performance).memory.usedJSHeapSize })
    })
    const read = () => {
      for (const p of pictures) if (p.query && gl.getQueryParameter(p.query, gl.QUERY_RESULT_AVAILABLE)) {
        p.card = gl.getQueryParameter(p.query, gl.QUERY_RESULT) / 1e6
        gl.deleteQuery(p.query)
        p.query = null
      }
    }
    Object.assign(window, { bench: { did, pictures, work, turns, read, timer: Boolean(timer), hush: (/** @type {boolean} */ v) => (quiet = v) } })
    cds.freeze(false)
  })
  console.log(`    ${await page.evaluate(() => {
    const gl = /** @type {any} */ (window).cds.stage.renderer.getContext()
    return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
  })}`)
  const opening = await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    while (!cds.ready()) await new Promise((resolve) => setTimeout(resolve, 20))
    return performance.now()
  })
  // On a screen of 60 a second the card has time to spare and slows its clock to save power: how much room it leaves then says nothing, only whether it is in time.
  const pace = await page.evaluate(async () => {
    const next = () => /** @type {Promise<number>} */ (new Promise(requestAnimationFrame))
    const from = await next()
    for (let i = 0; i < 29; i++) await next()
    return 30000 / ((await next()) - from)
  })
  const unhurried = pace < 100
  if (unhurried) console.log(`    the screen shows ${Math.round(pace)} a second: the card slows its clock, so only its late pictures are judged`)
  console.log(`    ${await page.evaluate(() => /** @type {any} */ (window).cds.stage.modest) ? 'light' : 'full'} drawing, ${values.screen}: all ready after ${Math.round(opening)} ms`)
  const views = await page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))
  const scenes = Array.from({ length: Number(values.rounds) }, () => ['views', 'open', ...views.map((v) => `run ${v}`), 'rest floor']).flat().filter((scene) => !values.scene || scene.includes(values.scene))
  /** A picture late once can be any program's doing: the scene is seen again, and what is ours comes back. */
  const again = new Set()
  for (const scene of scenes) {
    watch.seen.clock.length = 0
    const r = await page.evaluate(async (scene, views, ASLEEP) => {
      const { cds, bench } = /** @type {any} */ (window)
      const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
      const [what, view] = scene.split(' ')
      cds.still({ view: view ?? 'skewed', since: 99, scroll: 0, goal: 0 })
      cds.wake()
      await wait(700)
      cds.frames.length = bench.did.length = bench.pictures.length = bench.work.length = bench.turns.length = 0
      performance.clearResourceTimings()
      /** @type {number[]} */
      const late = []
      const start = performance.now()
      let last = 0
      let slept = 0
      let go = true
      /** @type {{ from: number, ms: number, level: number, when: string }[]} */
      const gaps = []
      // By the screen's turns, and not by when the page got to it.
      const tick = (/** @type {number} */ t) => {
        if (last < 0) return void (go && requestAnimationFrame(tick))
        if (last) late.push(t - last)
        if (last && t - last > 20) gaps.push({ from: last, ms: t - last, level: cds.quality.level(), when: `${Math.round(last - start)} ms in${cds.state.chosen ? `, a case out, its lid ${cds.state.chosen.open.toFixed(2)} open, list ${cds.state.chosen.list ? 'printed' : 'to come'}` : ''}` })
        last = t
        if (go) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
      if (what === 'views') {
        for (let i = 0; i < 18; i++) {
          cds.show(views[(i * 5) % views.length])
          await wait(i % 3 ? 160 : 420)
        }
      } else if (what === 'open') {
        for (let i = 0; i < 3; i++) {
          cds.choose(i + 1)
          await wait(650)
          cds.toggleLid()
          await wait(700)
          cds.leave()
          await wait(350)
        }
      } else if (what === 'rest') {
        // As a person does: still for a while, and then a few turns of the wheel. Nothing is drawn while
        // nothing moves, so the card has gone to sleep and each time starts at its slowest.
        for (let i = 0; i < 4; i++) {
          last = -1 // nothing is drawn: there is nothing to be late
          await wait(4000)
          const state = () => /** @type {any} */ (window).cardState()
          for (let k = 0; k < 24 && (await state()) < ASLEEP; k++) await wait(250)
          if ((await state()) >= ASLEEP) slept++
          last = 0
          for (let k = 0; k < 6; k++) {
            cds.state.goal += 1
            cds.wake()
            await wait(90)
          }
          await wait(500)
        }
      } else {
        for (let i = 0; i < 26; i++) {
          cds.state.goal += 1
          cds.wake()
          await wait(90)
        }
      }
      go = false
      await wait(350)
      bench.read()
      const card = bench.pictures.filter((/** @type {any} */ p) => p.card > 0).map((/** @type {any} */ p) => p.card)
      return {
        late, slept, card, work: [...bench.work], gaps: gaps.map((g) => {
          const near = (/** @type {{ at: number }} */ d) => d.at >= g.from - 20 && d.at <= g.from + g.ms
          const turns = bench.turns.filter(near)
          return {
            ...g, did: bench.did.filter(near),
            card: Math.max(0, ...bench.pictures.filter(near).map((/** @type {any} */ p) => p.card)), page: Math.max(0, ...turns.map((/** @type {any} */ t) => t.ms)),
            // What was thrown away: the memory the page takes goes down only then.
            freed: Math.max(0, ...turns.slice(1).map((/** @type {any} */ t, /** @type {number} */ i) => turns[i].heap - t.heap)) / 1e6,
            asked: performance.getEntriesByName(`${location.origin}/api/card`).some((e) => e.startTime < g.from + g.ms && e.startTime + e.duration > g.from - 20)
          }
        }),
        level: cds.quality.level(), drawn: [cds.stage.size.x, cds.stage.size.y], uploads: bench.did.filter((/** @type {any} */ d) => d.what.startsWith('tex')).length
      }
    }, scene, views, ASLEEP)
    const at = (/** @type {number[]} */ list, /** @type {number} */ part) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0
    const worst = [...r.late].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(r.late.length / 100)))
    const slow = 1000 / (worst.reduce((a, b) => a + b, 0) / worst.length)
    const mean = 1000 / (r.late.reduce((a, b) => a + b, 0) / r.late.length)
    const [card, cpu] = [at(r.card, 0.95), at(r.work, 0.95)]
    const late = r.late.filter((ms) => ms > 1500 / pace).length / r.late.length
    const over = r.card.filter((/** @type {number} */ ms) => ms > 1000 / 60).length / Math.max(1, r.card.length)
    const good = late <= BUDGET.late && over <= BUDGET.over && (unhurried || card <= BUDGET.card) && cpu <= BUDGET.processor && worst[0] <= BUDGET.worst && slow >= BUDGET.slow * 0.97 && mean >= Math.min(BUDGET.mean, pace) * 0.97
    if (!good && (again.has(scene) || worst[0] > BUDGET.worst)) bad.push(scene)
    else if (!good) {
      again.add(scene)
      scenes.push(scene)
    }
    console.log(`${good ? 'ok ' : again.has(scene) && !bad.includes(scene) ? '?? ' : 'BAD'} ${scene.padEnd(12)} ${mean.toFixed(0).padStart(4)} fps, worst 1% ${slow.toFixed(0).padStart(4)}, longest ${worst[0].toFixed(0).padStart(4)} ms; card ${at(r.card, 0.5).toFixed(1)} ms, 95% ${card.toFixed(1)}, most ${at(r.card, 1).toFixed(1)}, ${Math.round(over * r.card.length)} of ${r.card.length} over 16.7, at ${at(watch.seen.clock, 0.5)} MHz; processor 95% ${cpu.toFixed(1)}, most ${at(r.work, 1).toFixed(1)}; ${r.late.length} pictures, ${(late * 100).toFixed(1)}% late, level ${r.level}, ${r.drawn.join('x')}${scene.startsWith('rest') ? `, the card asleep ${r.slept} times of 4` : ''}`)
    if (scene.startsWith('rest') && !r.slept) console.log('    another program kept the card awake: this says nothing of how it wakes')
    if (values.why) for (const g of r.gaps.sort((a, b) => b.ms - a.ms).slice(0, 4)) {
      /** @type {Record<string, [number, number]>} */
      const sum = {}
      for (const d of g.did) sum[d.what] = [(sum[d.what]?.[0] ?? 0) + 1, (sum[d.what]?.[1] ?? 0) + d.ms]
      console.log(`      ${g.ms.toFixed(0)} ms at level ${g.level}, ${g.when}: the card ${g.card.toFixed(1)} ms, the page ${g.page.toFixed(1)}${g.freed > 1 ? `, ${g.freed.toFixed(1)} MB thrown away` : ''}${g.asked ? ', asking how much of the card is free' : ''}; ${Object.entries(sum).map(([k, [n, ms]]) => `${k} x${n} ${ms.toFixed(1)} ms`).join(', ') || 'nothing but drawing'}`)
    }
  }
  if (backdrop) console.log(`    the wallpaper drew ${(await backdrop.pace()).toFixed(0)} pictures a second`)
  console.log(`    the whole card, with everyone's: ${watch.seen.most} MB at most`)
} finally {
  watch.stop()
  await backdrop?.close()
  await close()
}
const errors = driverErrors(began)
if (errors) bad.push(`${errors} errors written down by the card's driver`)
console.log(bad.length ? `NOT SMOOTH: ${bad.join('; ')}` : 'smooth, and the driver has no complaint')
process.exit(bad.length ? 1 : 0)
