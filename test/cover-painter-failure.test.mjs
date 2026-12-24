import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

test('painter closes its input and answers even when painting fails', async () => {
  const source = (await readFile(new URL('../src/painter.js', import.meta.url), 'utf8'))
    .replace(/import \{ discLook \} from '\.\/skin\.js'/, "const discLook = () => 'cover'")
    .replace(/import \{ blankCover, discArtPrint, discPrint, frontPrint, silverDisc, spineLabel, trackList \} from '\.\/art\.js'/, 'const { blankCover, discArtPrint, discPrint, frontPrint, silverDisc, spineLabel, trackList } = globalThis.__art')
  /** @type {((event: any) => Promise<void>) | undefined} */
  let handler
  let closed = 0
  /** @type {any[]} */
  const replies = []
  const canvas = { width: 1, height: 1, getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }) }) }
  const image = { width: 512, height: 512, close: () => closed++ }
  const globals = /** @type {any} */ (globalThis)
  let broken = true
  const prior = Object.fromEntries(['__art', 'addEventListener', 'postMessage', 'fetch', 'createImageBitmap'].map(k => [k, globals[k]]))
  try {
    globals.__art = { blankCover: () => canvas, discArtPrint: () => canvas, discPrint: () => { if (broken) throw new Error('bad art'); return canvas }, frontPrint: () => canvas, silverDisc: () => canvas, spineLabel: () => canvas, trackList: () => ({ list: canvas, lengths: [], vivid: [0, 0, 0] }) }
    globals.addEventListener = (/** @type {string} */ _name, /** @type {(event: any) => Promise<void>} */ callback) => { handler = callback }
    globals.postMessage = (/** @type {any} */ value) => replies.push(value)
    globals.fetch = async () => ({ ok: true, blob: async () => new Blob() })
    globals.createImageBitmap = async () => image
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)
    assert.ok(handler)
    await (/** @type {(event: any) => Promise<void>} */ (handler))({ data: { job: 12, album: { id: 'a', hasCover: true }, least: 512, most: 512, label: 128 } }).catch(() => {})
    assert.equal(closed, 1, 'the input bitmap is closed on failure')
    assert.equal(replies.length, 1, 'the page gets a reply')
    assert.equal(replies[0].job, 12)
    assert.ok(replies[0].error)
    broken = false
    await (/** @type {(event: any) => Promise<void>} */ (handler))({ data: { job: 13, album: { id: 'b', hasCover: true }, least: 512, most: 512, label: 128 } })
    assert.equal(closed, 2, 'the input bitmap is also closed after success')
    assert.equal(replies[1].job, 13)
    assert.ok(replies[1].print)
    await (/** @type {(event: any) => Promise<void>} */ (handler))({ data: { job: 14, album: { id: 'b', hasCover: true }, least: 512, most: 512, label: 0, titles: ['Song'] } })
    assert.equal(closed, 3, 'the track-list path closes its bitmap too')
    assert.ok(replies[2].ink)
    globals.createImageBitmap = async () => { throw new Error('bad image') }
    await (/** @type {(event: any) => Promise<void>} */ (handler))({ data: { job: 15, album: { id: 'c', hasCover: true }, least: 512, most: 512, label: 128 } })
    assert.equal(replies[3].job, 15)
    assert.ok(replies[3].error, 'a decode failure uses the plain-case error path')
  } finally { for (const [key, value] of Object.entries(prior)) { if (value === undefined) delete globals[key]; else globals[key] = value } }
})

test('a failed skin releases both the normal and zoomed queue slots', async () => {
  const source = await readFile(new URL('../src/main.js', import.meta.url), 'utf8')
  const normal = source.match(/async function makeNext\(\) \{[\s\S]*?\r?\n\}\r?\n\r?\n\/\/ The person's choice/)?.[0].replace(/\r?\n\r?\n\/\/ The person's choice$/, '')
  const zoom = source.match(/async function lookNear\(\) \{[\s\S]*?\r?\n\}\r?\n\r?\nconst skinOf/)?.[0].replace(/\r?\n\r?\nconst skinOf$/, '')
  assert.ok(normal && zoom, 'the queue functions are found')
  const album = { id: 'bad' }
  const state = { chosen: null }
  const queue = [album, { id: 'bad2' }, { id: 'good' }]
  const context = { making: 0, nextToPaint: () => queue.shift(), getSkin: () => 'translucent', LIST_PRINT: 512, skins: new Map(), performance, makeSkin: async (/** @type {{id: string}} */ item) => { if (item.id !== 'good') throw new Error('bad art'); return { id: 'good' } }, freeSkin: () => {}, KEEP: 20, wanted: [], wake: () => {}, zoom: { toZ: 2 }, state, NEAR: { print: 1024, spine: 384, most: 4 }, CLOSE_PRINT: 512, placed: [{ album: 'bad' }], stage: { discAt: () => ({ x: 0, y: 0 }) }, dropNear: () => {}, near: new Map(), albums: [album] }
  const functions = runInNewContext(`${normal}\n${zoom}\n;({ makeNext, lookNear })`, context)
  await functions.makeNext().catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.equal(context.making, 0, 'the normal queue turn is released')
  assert.equal(context.skins.get('bad').busy, false, 'the failed cover is not left busy')
  assert.equal(context.skins.get('bad2').busy, false, 'a second failure also releases its turn')
  assert.ok(context.skins.get('good').skin, 'later covers still load')
  await functions.lookNear().catch(() => {})
  assert.ok(!context.near.get('bad') || context.near.get('bad').failed, 'the zoom queue is no longer busy and does not retry forever')
})
