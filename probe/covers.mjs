// The covers as the app opens, on the page of the Android app with a made-up Android half that takes its time: how many of
// the cases in sight are still waiting for their own when the signature leaves, and when all have it. The first start, with
// nothing kept, and the second.
//
//   node tools/first-covers.mjs [--shots]                    the check: on the second start none is waiting, and
//                                                       a print that was kept wrong is made right; nor after
//                                                       another order and another look
//   node tools/first-covers.mjs [--stages] --lookups                  the same with the lookups on, which start with the app
//   node tools/first-covers.mjs --stages [--runs 5] [--page folder] [--undrawn] [--each]
//        measures, and says where the time goes. `--undrawn`: no pictures once the cases are known, since here the processor
//        draws them, a few each second, and what goes to the card goes with them; a phone has a card for that. First starts only
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: { shots: { type: 'boolean' }, stages: { type: 'boolean' }, runs: { type: 'string', default: '1' }, page: { type: 'string' }, skin: { type: 'string', default: 'translucent' }, undrawn: { type: 'boolean' }, lookups: { type: 'boolean' }, each: { type: 'boolean' } } })
if (values.stages) process.env.STAGES = '1' // before the page is built, so that it has its log
const { openPhone } = await import('../tools/made-phone.mjs')
if (values.shots) await mkdir('shots/first-covers', { recursive: true })
const { page, port, wrong, lookups, close } = await openPhone({ discs: 45, cover: 1400, reading: 40, internet: 600, given: values.page })
const middle = (/** @type {number[]} */ all) => all.sort((a, b) => a - b)[all.length >> 1]
try {
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector('#folders input')
  if (values.lookups) await page.$eval('#online', (box) => /** @type {HTMLInputElement} */ (box).click())
  await page.tap('#done')
  await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds), { timeout: 60000 })
  await page.evaluate((skin) => {
    localStorage.setItem('skin', skin)
    localStorage.setItem('tutorial', 'done')
  }, values.skin)
  // Each start: the signature again, and a look at the cases at the very moment it leaves.
  await page.evaluateOnNewDocument((undrawn) => {
    sessionStorage.removeItem('signed')
    const w = /** @type {any} */ (window)
    w.seen = { left: 0, waiting: -1, all: 0, cases: 0, kept: new Set(), worn: new Map() }
    let still = false
    const look = () => {
      const cover = document.getElementById('signature')
      const { cds } = w
      // The first print each had: one that is made again is another.
      for (const [id, { skin }] of cds?.skins ?? []) if (skin && !w.seen.worn.has(id)) w.seen.worn.set(id, skin)
      // Only one kept from before has a sum to be looked at again.
      for (const [id, { sum }] of cds?.skins ?? []) if (sum !== undefined) w.seen.kept.add(id)
      if (undrawn && !still && cds?.inSight().cases > 4) cds.freeze(still = true)
      // Where it is cut short, as on a computer without a card, it can leave a moment before the first picture: that is the one to look at.
      if (cds && !w.seen.left && (!cover || cover.style.pointerEvents === 'none') && cds.inSight().cases) {
        const { own, cases } = cds.inSight()
        Object.assign(w.seen, { left: performance.now(), waiting: cases - own, cases })
      }
      if (cds && !w.seen.all && cds.shown()) w.seen.all = performance.now()
      if (!w.seen.left || !w.seen.all) setTimeout(look, 4)
    }
    look()
  }, Boolean(values.undrawn))
  /** Whose first print is not the one they have now. @returns {Promise<string[]>} */
  const madeAgain = () => page.evaluate(() => {
    const { seen, cds } = /** @type {any} */ (window)
    return [...seen.worn].filter(([id, skin]) => cds.skins.has(id) && cds.skins.get(id).skin !== skin).map(([id]) => id)
  })
  const start = async (/** @type {string} */ name) => {
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => /** @type {any} */ (window).seen.left, { timeout: 60000 })
    if (values.shots) await page.screenshot({ path: `shots/first-covers/${name}-as-it-leaves.png` })
    await page.waitForFunction((undrawn) => /** @type {any} */ (window).seen.all && (undrawn || /** @type {any} */ (window).cds.ready()), { timeout: 30000 }, Boolean(values.undrawn))
    if (!values.undrawn) await new Promise((resolve) => setTimeout(resolve, 1500)) // what it keeps is kept once it rests
    return page.evaluate(() => {
      const { seen, stages } = /** @type {any} */ (window)
      return { ...seen, kept: [...seen.kept], worn: undefined, stages, early: /** @type {PerformanceMark | undefined} */ (performance.getEntriesByName('signature')[0])?.detail.early ?? null }
    }).then(async (said) => ({ ...said, again: await madeAgain() }))
  }
  /**
   * A start with what was kept before it. Chrome can take over three seconds to open it on a machine of GitHub's: the page then
   * goes on with what was read by then, as it should, and what is looked at here may not be in it. It is started again, up to a
   * minute in all. @param {string} name @param {() => Promise<string | void>} [before] each time, before it starts: whose print has
   * to be there, or those of all in sight
   */
  const startKept = async (name, before = async () => {}) => {
    for (const until = Date.now() + 60000; ;) {
      const whose = await before()
      const said = await start(name)
      if (whose ? said.kept.includes(whose) : said.kept.length >= said.cases) return said
      console.log(`${name} start: ${said.kept.length} of those kept were read in time, and not all that are looked at`)
      assert.ok(Date.now() < until, `the ${name} start never had the prints that were kept`)
    }
  }
  const forget = () => page.evaluate(async () => {
    if (!(await indexedDB.databases()).some(({ name }) => name === 'prints')) return
    // Emptied, and not taken away: the page has it open.
    const db = await new Promise((resolve) => { const asked = indexedDB.open('prints'); asked.onsuccess = () => resolve(asked.result) })
    await new Promise((resolve) => { db.transaction('prints', 'readwrite').objectStore('prints').clear().onsuccess = resolve })
    db.close()
  })
  /** Turns black the disc of one of those kept, as if its cover had changed since. @returns {Promise<string>} whose it is */
  const spoil = () => page.evaluate(async () => {
    const db = await new Promise((resolve) => { const asked = indexedDB.open('prints'); asked.onsuccess = () => resolve(asked.result) })
    const answer = (/** @type {IDBRequest} */ asked) => new Promise((resolve) => { asked.onsuccess = () => resolve(asked.result) })
    const from = db.transaction('prints', 'readwrite').objectStore('prints')
    const id = (await answer(from.getAllKeys())).find((/** @type {string} */ id) => /** @type {any} */ (window).cds.placed().some((/** @type {any} */ p) => p.seen && p.album === id))
    const kept = await answer(from.get(id))
    kept.print.data.fill(0)
    await answer(from.put({ ...kept, sum: 1 }, id))
    db.close()
    return id
  })
  /** @type {Record<string, any[]>} */
  const all = { first: [], second: [] }
  for (let run = 0; run < Number(values.runs); run++) {
    await forget()
    all.first.push(await start('first'))
    if (!values.undrawn) all.second.push(await startKept('second'))
  }
  for (const [name, runs] of Object.entries(all)) {
    if (!runs.length) continue
    const of = (/** @type {(r: any) => number} */ what) => Math.round(middle(runs.map(what)))
    console.log(`${name} start: the signature leaves at ${of((r) => r.left)} ms with ${of((r) => r.waiting)} of ${of((r) => r.cases)} cases waiting (each run: ${runs.map((r) => r.waiting).join(' ')}); all have their own at ${of((r) => r.all)} ms (${runs.map((r) => Math.round(r.all)).join(' ')})`)
    if (!values.stages) continue
    console.log(`  ${Object.entries(runs.at(-1).stages.at).map(([what, ms]) => `${what} ${ms}`).join(', ')}`)
    if (values.each) for (const p of runs.at(-1).stages.prints) console.log(`    ${JSON.stringify(p)}`)
    const prints = runs.flatMap((r) => r.stages.prints.filter((/** @type {any} */ p) => p.in))
    const parts = [...new Set(prints.flatMap((p) => Object.keys(p)))].filter((k) => !['asked', 'painted', 'sent', 'in'].includes(k))
    console.log(`  a print, in the middle: ${parts.map((k) => `${k} ${middle(prints.map((p) => p[k] ?? 0))}`).join(', ')}; painted ${middle(prints.map((p) => p.painted - p.asked))} after being asked for, on the card ${middle(prints.map((p) => p.sent - p.painted))} after that`)
  }
  if (values.lookups) console.log(`${lookups.length} lookups went out meanwhile`)
  assert.equal(lookups.length > 0, Boolean(values.lookups), 'lookups')
  assert.deepEqual(wrong, [], 'the page complained')
  assert.ok(all.second.every((r) => r.cases > 4), 'nothing in sight')
  // One that plays whole has given them all the time there is.
  if (!values.stages) assert.deepEqual(all.first.filter((r) => r.early !== null && r.waiting), [], 'on the first start the signature ended early with cases waiting for their covers')
  if (!values.stages) assert.deepEqual(all.second.map((r) => r.waiting), all.second.map(() => 0), 'on the second start there are cases waiting for their covers')
  if (!values.stages) {
    assert.deepEqual(all.second.map((r) => r.again), all.second.map(() => []), 'prints that were right were made again')
    let id = ''
    await startKept('third', async () => (id = await spoil()))
    // It is made again when nobody waits for anything.
    await page.waitForFunction((id) => { const { cds, seen } = /** @type {any} */ (window); return cds.ready() && cds.skins.get(id)?.skin !== seen.worn.get(id) }, { timeout: 20000 }, id)
      .catch(async (error) => {
        console.log('WHY', String(error).slice(0, 200), JSON.stringify(await page.evaluate(async (id) => {
          const { cds, seen } = window
          const db = await new Promise((resolve) => { const asked = indexedDB.open('prints'); asked.onsuccess = () => resolve(asked.result) })
          const kept = await new Promise((resolve) => { const asked = db.transaction('prints').objectStore('prints').get(id); asked.onsuccess = () => resolve(asked.result) })
          const lit = (data) => data ? data.some((v) => v > 0) : 'no pixels'
          const entry = cds.skins.get(id)
          return { id, ready: cds.ready(), inSight: cds.inSight(), sum: kept?.sum, keptLit: lit(kept?.print.data), entry: entry && { ...entry, skin: Boolean(entry.skin) }, wornLit: lit(entry?.skin?.print.image.data), firstLit: lit(seen.worn.get(id)?.print.image.data), kept: seen.kept.size, worn: seen.worn.size, all: seen.all, left: seen.left, changed: [...seen.worn].filter(([k, v]) => cds.skins.get(k)?.skin !== v).length }
        }, id)))
        assert.fail('the print kept wrong was not made again in 20 s')
      })
    const again = await madeAgain()
    assert.deepEqual(again, [id], 'the print kept wrong, and only that one, had to be made again')
    const lit = await page.evaluate((id) => /** @type {any} */ (window).cds.skins.get(id).skin.print.image.data.some((/** @type {number} */ v) => v > 0), id)
    assert.ok(lit, 'and it is still black')
    console.log('third start: a print kept wrong was made right, and no other was touched')
    await page.evaluate(() => {
      const { cds } = /** @type {any} */ (window)
      cds.nextOrder()
      cds.skin.set('classic')
    })
    // Until what is kept is all of the new look, and no more comes.
    let had = ''
    for (let left = 30; left; left--) {
      await new Promise((resolve) => setTimeout(resolve, 700))
      const now = await page.evaluate(async () => {
        const db = await new Promise((resolve) => { const asked = indexedDB.open('prints'); asked.onsuccess = () => resolve(asked.result) })
        const all = await new Promise((resolve) => { const asked = db.transaction('prints').objectStore('prints').getAll(); asked.onsuccess = () => resolve(asked.result) })
        db.close()
        return /** @type {any} */ (window).cds.ready() && all.every((/** @type {any} */ kept) => kept.skin === 'classic') ? all.map((/** @type {any} */ kept) => kept.sum).join() : ''
      })
      if (now && now === had) break
      had = now
    }
    const { waiting, cases } = await startKept('fourth')
    assert.equal(waiting, 0, `after another order and look, ${waiting} of ${cases} cases are waiting`)
    console.log(`fourth start: after another order and look, none of ${cases} cases waiting`)
  }
} finally {
  await close()
}
process.exit()
