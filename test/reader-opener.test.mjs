// Who opens the pictures of the pages: how many are open at once, and for how long their files are held.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOpener } from '../src/reader/opener.js'

const later = () => new Promise((resolve) => setTimeout(resolve, 1))

/** Workers that take a moment for each picture, and what they were given and never let go of. */
function made() {
  const seen = { open: 0, most: 0, held: 0, mostHeld: 0, workers: 0 }
  const another = () => {
    let own = 0
    seen.workers++
    const worker = {
      onmessage: /** @type {any} */ (null), onerror: /** @type {any} */ (null),
      async postMessage(/** @type {any} */ { job, data }) {
        const says = new TextDecoder().decode(data).trim()
        own += data.byteLength
        seen.held += data.byteLength
        seen.mostHeld = Math.max(seen.mostHeld, seen.held)
        seen.most = Math.max(seen.most, ++seen.open)
        await later()
        seen.open--
        if (says === 'dies') return worker.onerror()
        worker.onmessage({ data: { job, says, width: 1, height: 1, ...(says === 'broken' ? { error: 'no picture' } : {}) } })
      },
      terminate() {
        seen.held -= own
        own = 0
      }
    }
    return /** @type {any} */ (worker)
  }
  return { seen, another }
}
const what = (/** @type {string} */ says) => ({ one: null, double: null, small: null, keep: false, data: /** @type {ArrayBuffer} */ (new TextEncoder().encode(says.padEnd(10)).buffer) })

test('of all that is asked at once one is open at a time, and one that is broken or takes the worker with it does not stop the others', async () => {
  const { seen, another } = made()
  const opener = createOpener(another)
  const done = await Promise.all(['a', 'broken', 'b', 'dies', 'c'].map((says) => opener.open(what(says))))
  assert.equal(seen.most, 1)
  assert.deepEqual(done.map((d) => d.error ?? /** @type {any} */ (d).says), ['a', 'no picture', 'b', 'worker', 'c'])
})

test('a whole volume goes through it, and only a few of its files are held', async () => {
  const { seen, another } = made()
  const opener = createOpener(another, 50)
  for (let n = 0; n < 220; n++) await opener.open(what(`page ${n}`))
  assert.ok(seen.mostHeld <= 50, `it held ${seen.mostHeld} of ${220 * 10} bytes`)
  assert.ok(seen.workers <= 45, `${seen.workers} workers for 220 pages`)
  opener.end()
  assert.equal(seen.held, 0)
  assert.equal((await opener.open(what('late'))).error, 'ended')
})

test('what is ready before the rest is given at once, and the next picture waits for all of this one', async () => {
  /** @type {any} */
  const worker = { postMessage() {}, terminate() {} }
  const opener = createOpener(() => worker)
  /** @type {any[]} */
  const said = []
  const first = opener.open(what('cover'), (done) => said.push(done))
  await later()
  worker.onmessage({ data: { job: 1, small: 'a picture', more: true } })
  assert.equal(said[0].small, 'a picture')
  let over = false
  void first.then(() => { over = true })
  await later()
  assert.equal(over, false)
  worker.onmessage({ data: { job: 1, file: 'to be kept' } })
  assert.equal(/** @type {any} */ (await first).file, 'to be kept')
})

test('who does not ask for what is ready first has it with the rest', async () => {
  /** @type {any} */
  const worker = { postMessage() {}, terminate() {} }
  const opener = createOpener(() => worker)
  const cover = opener.open(what('cover'))
  await later()
  worker.onmessage({ data: { job: 1, width: 3, small: 'a picture', more: true } })
  worker.onmessage({ data: { job: 1, width: 3, file: 'to be kept' } })
  const { small, file } = /** @type {any} */ (await cover)
  assert.deepEqual([small, file], ['a picture', 'to be kept'])
})
