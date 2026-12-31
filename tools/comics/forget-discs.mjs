// The pictures kept of the discs, finished ones and on a telephone small ones too, when all the music is taken out and the
// comics stay: they are deleted. While the music's folder only cannot be reached, they stay. With a made-up collection, on
// the page of the PC and on that of the Android app.
//
//   node tools/comics/forget-discs.mjs [pc|phone]
import assert from 'node:assert/strict'
import { mkdtemp, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addFolder } from '../folders.mjs'
import { askLibrary, comicsCome, makeMusic, openApp, wait } from './app.mjs'
import { makeComics } from './made.mjs'

/** Windows refuses while something in the folder is being read. @param {string} from @param {string} to */
async function move(from, to) {
  for (let again = 40; ; again--) {
    try { return await rename(from, to) } catch (error) { if (!again) throw error }
    await wait(250)
  }
}
const only = process.argv[2]
const folders = [join(await makeComics(), 'Comics', 'Salt Lantern')] // three volumes: comics that stay

for (const where of ['pc', 'phone'].filter((one) => !only || one === only)) {
  const phone = where === 'phone'
  const root = await mkdtemp(join(tmpdir(), 'shelfworn-forget-discs-'))
  // The made-up telephone's music is a folder of this PC that can be moved away; the PC's page makes its own.
  if (phone) await makeMusic(join(root, 'Music'), 8)
  const it = await openApp({ phone, discs: 8, folders, query: 'sharp=0.2', ...(phone ? { songs: join(root, 'Music') } : {}) })
  const { page } = it
  let moved = null
  try {
    const ready = () => page.waitForFunction("window.cds?.begun && cds.shown() && !document.getElementById('signature')", { timeout: 90000 })
    /** How many are kept of each: the finished pictures, and the small ones. */
    const kept = () => page.evaluate(async () => {
      const there = (await indexedDB.databases()).map(({ name }) => name)
      const count = async (/** @type {string} */ name) => {
        if (!there.includes(name)) return 0
        const db = /** @type {IDBDatabase} */ (await new Promise((done) => { const asked = indexedDB.open(name); asked.onsuccess = () => done(asked.result) }))
        const many = await new Promise((done) => { const asked = db.transaction(name).objectStore(name).count(); asked.onsuccess = () => done(asked.result) })
        db.close()
        return /** @type {number} */ (many)
      }
      return { finished: await count('prints'), small: await count('glimpses') }
    })
    /** @param {(now: { finished: number, small: number }) => boolean} right @param {string} what */
    const until = async (right, what) => {
      const from = performance.now()
      for (let now = await kept(); !right(now); now = await kept()) {
        assert.ok(performance.now() - from < 60000, `${where}: ${what}: ${JSON.stringify(now)}`)
        await wait(250)
      }
      return kept()
    }
    /** Waits for the library to have looked, and says what it found. @param {(status: any) => boolean} right */
    const library = async (right) => {
      const from = performance.now()
      for (;;) {
        const status = await askLibrary(page, '/api/library')
        if (right(status)) return status
        assert.ok(performance.now() - from < 60000, `${where}: the library says ${JSON.stringify(status)}`)
        await wait(250)
      }
    }

    await ready()
    if (phone) await addFolder(page) // a telephone starts with no folder of comics
    await comicsCome(page, where, 3)
    await page.evaluate(() => /** @type {any} */ (window).cds.settings.close())
    await ready()
    // A folder of comics that was added takes a telephone to them.
    if (phone) await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('music'))
    const had = await until((now) => now.finished > 0 && (!phone || now.small === 8), 'no picture of the discs is kept')

    const [music] = (await library((s) => s.phase === 'ready' && s.discs === 8)).folders
    const at = phone ? join(root, 'Music') : music.path
    await move(at, `${at}-unplugged`)
    moved = at
    await askLibrary(page, '/api/library/refresh')
    await library((s) => s.phase === 'ready' && s.folders[0]?.trouble === 'away')
    await page.reload()
    await ready()
    await wait(5000) // the library is asked again every three seconds
    const away = await kept()
    assert.ok(away.finished > 0 && away.small === had.small, `${where}: pictures went while the folder was only away: ${JSON.stringify({ had, away })}`)
    console.log(`ok  ${where}: with the music's folder away, the pictures of its discs stay`)

    await move(`${at}-unplugged`, at)
    moved = null
    await askLibrary(page, '/api/library/folders', { folders: [] })
    await library((s) => !s.folders.length && !s.discs)
    await page.reload()
    await ready()
    await comicsCome(page, where, 3) // the comics are still there
    await until((now) => !now.finished && !now.small, 'pictures of discs stay though all the music was taken out')
    console.log(`ok  ${where}: with all the music taken out and the comics kept, no picture of a disc stays`)
    // A cover that cannot be had while the folder is away is said by the browser, or on a telephone by its library, and is as
    // it should be.
    assert.deepEqual(it.wrong.filter((line) => !line.startsWith('Failed to load resource') && !/^Error: ENOENT: .*\/cover\./.test(line)), [])
  } finally {
    if (moved) await move(`${moved}-unplugged`, moved).catch(() => {})
    await it.close()
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
}
