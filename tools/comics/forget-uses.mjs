// Deleting what was listened to and read, as a person does it: Settings asks once, Escape or "Keep it" leave all as it was, and a yes
// takes the wear and the order by use away at once and for good. Nothing else that is kept is touched. With a made-up
// collection, on the page of the PC and on that of the Android app.
//
// Both orders by use begin again from nothing: the last used, and on the PC the most used too.
//
//   node tools/comics/forget-uses.mjs [pc|phone|most] [--shots]      the pictures of it go to shots/forget
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { comicsCome, openApp, wait } from './app.mjs'
import { makeComics } from './made.mjs'
import { addFolder } from '../folders.mjs'

const shots = process.argv.includes('--shots')
const only = process.argv.slice(2).find((a) => !a.startsWith('--'))
if (shots) await mkdir('shots/forget', { recursive: true })
const folders = [join(await makeComics(), 'Comics', 'Salt Lantern')] // three volumes: to have an order and a place no more are needed

/**
 * Nothing that was kept is gone, nor is another thing now. There may be more: the shelf in its other order brings other covers
 * into sight, and the app writes down things of its own, as that it told of a file it could not open.
 * @typedef {{ local: Record<string, unknown>, kept: Record<string, unknown>, smalls: string[], cookie: string }} Kept
 * @param {Kept} now @param {Kept} before
 */
function same(now, before) {
  // Where Settings is open is told as it opens and closes: it is of this moment, and not of the person.
  for (const its of [now, before]) delete its.local['settings-at']
  assert.deepEqual({ local: { ...now.local, ...before.local }, kept: { ...now.kept, ...before.kept }, cookie: before.cookie }, { local: now.local, kept: now.kept, cookie: now.cookie }, 'something else that is kept was touched')
  assert.deepEqual(before.smalls.filter((key) => !now.smalls.includes(key)), [], 'a cover or a mark that is kept went')
}

for (const { name, where, order } of [{ name: 'pc', where: 'pc', order: 'recent' }, { name: 'phone', where: 'phone', order: 'recent' }, { name: 'most', where: 'pc', order: 'most' }].filter((one) => !only || one.name === only)) {
  const it = await openApp({ phone: where === 'phone', discs: 8, folders, query: shots ? 'sharp=0.4' : 'sharp=0.2' })
  const { page } = it
  try {
    const cds = (/** @type {string} */ what) => page.evaluate(`(() => { const { cds } = window; return ${what} })()`)
    const ready = async () => {
      await page.waitForFunction("window.cds?.begun && cds.shown() && cds.comics?.state().ready && !document.getElementById('signature')", { timeout: 90000 })
      await wait(600)
    }
    /** All that is kept in the browser but the count itself, and `begun`: the cover that is being made at this moment, which goes once it is made. */
    const others = () => page.evaluate(async () => {
      const db = await new Promise((done, failed) => { const asked = indexedDB.open('shelfworn-reader'); asked.onsuccess = () => done(asked.result); asked.onerror = failed })
      const all = async (/** @type {string} */ store, /** @type {'getAll' | 'getAllKeys'} */ how) => new Promise((done) => { const asked = db.transaction(store).objectStore(store)[how](); asked.onsuccess = () => done(asked.result) })
      const [keys, values, smalls] = [await all('kept', 'getAllKeys'), await all('kept', 'getAll'), await all('smalls', 'getAllKeys')]
      db.close()
      return {
        local: Object.fromEntries(Object.entries(localStorage).filter(([key]) => key !== 'uses').sort()),
        kept: Object.fromEntries(keys.map((/** @type {string} */ key, /** @type {number} */ i) => [key, values[i]]).filter((/** @type {[string]} */ [key]) => !['uses-forgotten', 'begun'].includes(key))),
        smalls: smalls.map(String).sort(), cookie: document.cookie
      }
    })
    const uses = () => page.evaluate(() => JSON.parse(localStorage.getItem('uses') ?? '[]'))
    const front = () => cds('cds.rows.row()[0].id')

    await page.waitForFunction('window.cds?.begun && cds.shown()', { timeout: 90000 })
    if (where === 'phone') {
      // A telephone starts with no folder of comics: it is chosen as a person does.
      await addFolder(page)
    }
    await comicsCome(page, where, 3)
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await ready()
    // A folder of comics that was added takes a telephone to them.
    if (where === 'phone') await cds("cds.showCollection('music')")
    // Used for a long time, and a volume left at a page.
    const [last, volume] = /** @type {[string, string]} */ (await page.evaluate(async (order) => {
      const { cds } = /** @type {any} */ (window)
      const [album, volume] = [cds.albums.at(-1).id, cds.comics.items[0].id]
      const now = Date.now()
      const all = [...cds.albums.map((/** @type {any} */ a, /** @type {number} */ i) => [a.id, now - 100000 + i, 400000 + i, 0]), [volume, now, 0, 9000]]
      const set = { uses: JSON.stringify(all), order, worn: '{"on":true,"level":1}', language: 'es', tutorial: 'existing', theme: 'dark', volume: '0.5' }
      for (const [key, value] of Object.entries(set)) localStorage.setItem(key, value)
      const db = await new Promise((done) => { const asked = indexedDB.open('shelfworn-reader'); asked.onsuccess = () => done(asked.result) })
      await new Promise((done) => { const change = db.transaction('kept', 'readwrite'); change.objectStore('kept').put(3, `place:${volume.replace('comic:', '')}`); change.oncomplete = done })
      db.close()
      return [album, volume]
    }, order))
    await page.reload()
    await ready()
    assert.equal(await cds('cds.wear.active()'), true, 'it starts worn')
    assert.equal(await front(), last, 'and in the order of use')
    const worn = await page.screenshot({ encoding: 'base64' })

    // It asks, and a no is a no.
    const ask = async () => {
      await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('general'))
      await page.waitForSelector('#settings [data-set=forgetUses]', { timeout: 5000 })
      await wait(300)
      await page.click('#settings [data-set=forgetUses]')
      await page.waitForSelector('#forget-uses[open]', { timeout: 5000 })
      await wait(200)
    }
    const had = await uses()
    for (const no of ['Escape', 'button']) {
      await ask()
      assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('#forget-uses .main')), true, 'the focus is on the answer that keeps it')
      if (no === 'Escape') await page.keyboard.press('Escape')
      else await page.click('#forget-uses .main')
      await wait(300)
      assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('dialog[open]')].map((e) => e.id)), ['settings'], `${no}: only the question goes`)
      assert.deepEqual(await uses(), had, `${no}: nothing is deleted`)
    }
    if (shots) for (const theme of ['dark', 'light']) {
      await page.evaluate((theme) => { const { cds } = /** @type {any} */ (window); cds.settings.close(); localStorage.setItem('theme', theme) }, theme)
      await page.reload()
      await ready()
      await page.evaluate(() => /** @type {any} */ (window).cds.settings.open('general'))
      await wait(900)
      await page.screenshot({ path: `shots/forget/${name}-${theme}-setting.png` })
      await ask()
      await wait(400)
      await page.screenshot({ path: `shots/forget/${name}-${theme}-question.png` })
      await page.keyboard.press('Escape')
      await wait(300)
    }

    const before = await others()
    await ask()
    await page.click('#forget-uses button:not(.main)')
    await page.waitForFunction("!document.querySelector('#forget-uses').open", { timeout: 5000 })
    assert.deepEqual(await uses(), [])
    assert.equal(await cds('cds.wear.active()'), false, 'no wear is left, with nothing started again')
    same(await others(), before)
    assert.equal(before.kept[`place:${volume.replace('comic:', '')}`], 3)
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await page.waitForFunction((/** @type {string} */ last) => /** @type {any} */ (window).cds.rows.row()[0].id !== last, { timeout: 10000 }, last)
    await wait(1500)
    if (shots) await page.screenshot({ path: `shots/forget/${name}-after.png` })
    assert.notEqual(await page.screenshot({ encoding: 'base64' }), worn)
    console.log(`ok  ${where}, by ${order}: it asks once, and a yes takes the wear and the order away at once, and nothing else`)

    for (let n = 0; n < 2; n++) {
      await page.reload()
      await ready()
      assert.deepEqual([await uses(), await cds('cds.wear.active()')], [[], false], 'it stays deleted')
    }
    assert.notEqual(await front(), last)
    same(await others(), before)
    console.log(`ok  ${where}, by ${order}: started again twice, it is still gone, and the rest is still there`)
    assert.deepEqual(it.wrong, [])
  } finally { await it.close() }
}
