import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { openApp, settled, wait } from './app.mjs'

await mkdir('shots/joined', { recursive: true })
for (const [name, width, height, mobile] of /** @type {[string, number, number, boolean][]} */ ([['phone', 360, 780, true], ['desktop', 1280, 800, false]])) {
  const app = await openApp({ discs: 4, width, height, mobile, gpu: 'integrated' })
  const { page } = app
  const state = () => page.evaluate(() => /** @type {any} */ (window).cds.comics.state())
  const until = async (/** @type {(s: any) => boolean} */ good) => {
    for (const end = Date.now() + 30000; Date.now() < end; await wait(80)) { const s = await state(); if (good(s)) return s }
    throw new Error(`comics timed out: ${JSON.stringify(await state())}`)
  }
  const shot = async (/** @type {string} */ suffix) => page.screenshot({ path: /** @type {`${string}.png`} */ (`shots/joined/comics-${name}-${suffix}.png`) })
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 60000 })
    await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.tutorial.skip(); c.showCollection('comics') })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 20000 })
    await settled(app, 60000)
    await wait(1200)
    await page.evaluate(() => document.getElementById('more')?.click())
    assert.equal(await page.$eval('.worn-block', (e) => /** @type {HTMLElement} */ (e).hidden), false)
    for (const [index, value] of [[0, 0.65], [1, 0.4]]) await page.$$eval('.reading-block input', (nodes, pair) => { const e = /** @type {HTMLInputElement} */ (nodes[pair[0]]); e.value = String(pair[1]); e.dispatchEvent(new Event('input', { bubbles: true })) }, [index, value])
    await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
    for (const [label, value] of /** @type {[string, number][]} */ ([['new', 0], ['half', 0.5], ['heavy', 1]])) {
      await page.evaluate((v) => /** @type {any} */ (window).cds.wear.set(v), value)
      await wait(350)
      await shot(`shelf-${label}`)
    }
    for (const [kind, rtl] of /** @type {[string, boolean][]} */ ([['comic', false], ['manga', true]])) {
      const picked = await page.evaluate((rtl) => { const c = /** @type {any} */ (window).cds; const slot = c.rows.row().findIndex((/** @type {any} */ item) => c.comics.rtl(item) === rtl); c.state.goal = slot; c.wake(); return { slot, id: c.rows.row()[slot]?.id } }, rtl)
      assert.ok(picked.slot >= 0 && picked.id)
      await wait(1300)
      await settled(app, 60000)
      await page.evaluate((slot) => /** @type {any} */ (window).cds.choose(slot), picked.slot)
      await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
      await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.showCollection('music'); c.show('shelf'); c.nextOrder() })
      assert.equal((await state()).holds, 'hand')
      for (const [label, value] of /** @type {[string, number][]} */ ([['new', 0], ['half', 0.5], ['heavy', 1]])) {
        await page.evaluate((v) => /** @type {any} */ (window).cds.wear.set(v), value)
        for (const [side, yaw] of /** @type {[string, number][]} */ ([['front', rtl ? -0.42 : 0.42], ['spine', rtl ? -1.2 : 1.2]])) {
          await page.evaluate((yaw) => /** @type {any} */ (window).cds.comics.hand({ yaw, pitch: 0.1 }), yaw)
          await wait(450)
          await shot(`${kind}-${side}-${label}`)
        }
      }
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.open())
      await until((s) => s.reader?.ready && s.reader.sharp && !s.reader.moves)
      const tastes = await page.$$eval('.reader-tastes input', (nodes) => nodes.map((e) => Number(/** @type {HTMLInputElement} */ (e).value)))
      assert.deepEqual(tastes, [13, 8], 'menu preferences reach the new reader')
      assert.equal(await page.evaluate((id) => /** @type {any} */ (window).cds.uses.of(id), picked.id), null, 'looking or opening alone is not reading')
      await wait(4200)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().goTo(5))
      await until((s) => s.reader?.ready && !s.reader.moves && s.reader.page >= 4)
      await shot(`${kind}-open`)
      await wait(4200)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.reader().close())
      await until((s) => s.holds === 'hand' && s.out.phase === 'held')
      const use = await page.evaluate((id) => /** @type {any} */ (window).cds.uses.of(id), picked.id)
      assert.ok(use?.pages > 0, `pages read were recorded for ${picked.id}`)
      await page.evaluate(() => /** @type {any} */ (window).cds.wear.set(null))
      const natural = await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), picked.id)
      assert.ok(natural > 0)
      await page.evaluate(() => document.getElementById('more')?.click())
      await page.$eval('.worn-switch', (e) => /** @type {HTMLElement} */ (e).click())
      assert.equal(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), picked.id), 0)
      await page.$eval('.worn-switch', (e) => /** @type {HTMLElement} */ (e).click())
      await page.$eval('.worn-block input', (e) => { const slider = /** @type {HTMLInputElement} */ (e); slider.value = '1'; slider.dispatchEvent(new Event('input', { bubbles: true })) })
      assert.ok(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), picked.id) > natural)
      await page.$eval('.worn-block input', (e) => { const slider = /** @type {HTMLInputElement} */ (e); slider.value = '0.5'; slider.dispatchEvent(new Event('input', { bubbles: true })) })
      await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).close())
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back())
      await until((s) => !s.holds && !s.going)
      await page.evaluate(() => { const c = /** @type {any} */ (window).cds; for (let i = 0; i < 5 && c.rows.by() !== 'recent'; i++) c.nextOrder() })
      await page.waitForFunction((id) => /** @type {any} */ (window).cds.rows.row()[0]?.id === id, { timeout: 10000 }, picked.id)
      await page.evaluate(() => /** @type {any} */ (window).cds.wear.set(null))
      assert.ok(await page.evaluate((id) => /** @type {any} */ (window).cds.wear.get(id), picked.id) > 0, 'recorded pages drive volume wear')
    }
    await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.wear.set(null); c.showCollection('music') })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'music' && !/** @type {any} */ (window).cds.state.then, { timeout: 20000 })
    assert.deepEqual(app.wrong, [])
    console.log(`${name}: wear, tastes, page record, last read, hand and reader passed`)
  } finally { await app.close() }
}
