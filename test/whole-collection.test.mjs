import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openLibrary } from '../server/library/library.mjs'
import { createLrclib } from '../server/library/lrclib.mjs'
import { createOnline } from '../server/library/online.mjs'
import { tidy } from '../tools/tidy.mjs'
import { createServices, idOf, rip } from './fixtures/services.mjs'

const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))
const COLLECTION = [{ artist: '10cc', title: 'The Original Soundtrack' }, { artist: 'Ana', title: 'Hours' }, { artist: 'Beto', title: 'Mine' }, { artist: 'Caro', title: 'Half' }]

/** A collection, made-up services, and the lookups going on. @param {import('node:test').TestContext} t @param {import('./fixtures/services.mjs').Made[]} made */
async function started(t, made, { prepare = (/** @type {ReturnType<typeof createServices>} */ _) => {} } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'shelfworn-whole-'))
  const running = tidy(t, dir)
  const [music, data] = [join(dir, 'music'), join(dir, 'data')]
  for (const m of made) await rip(music, m)
  const services = createServices(made)
  prepare(services)
  const quick = { get: services.get, wait: async () => {} }
  const open = async () => {
    const library = await openLibrary({ data })
    await library.setFolders([music])
    await library.setOnline(true)
    while (library.status().phase !== 'ready') await pause()
    const stop = running(library.complete(createOnline(quick), { wait: () => pause() }))
    library.useLyrics(createLrclib(quick))
    return { library, stop, of: (/** @type {string} */ title) => /** @type {import('../server/library/library.mjs').Album} */ (library.albums.find((a) => a.title === title)) }
  }
  return { ...(await open()), open, services, music, data }
}
/** @param {() => unknown} what */
async function until(what, ms = 4000) {
  for (const end = performance.now() + ms; performance.now() < end; await pause()) if (await what()) return true
  return false
}

test('a disc whose picture never arrives does not hold the others', async (t) => {
  const { library, of } = await started(t, COLLECTION, { prepare: (s) => { s.now.stuck = new RegExp(`${idOf('The Original Soundtrack')}/1`) } })
  for (const a of library.albums) await library.discArt(a.id)
  assert.equal(library.albums[0].title, 'The Original Soundtrack', 'it is the first')
  await until(() => ['Hours', 'Mine', 'Half'].every((title) => of(title).hasDiscArt), 2000)
  assert.deepEqual(['Hours', 'Mine', 'Half'].map((title) => of(title).hasDiscArt), [true, true, true])
  assert.equal(of('The Original Soundtrack').hasDiscArt, false)
})
