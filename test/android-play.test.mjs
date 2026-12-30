import assert from 'node:assert/strict'
import { test } from 'node:test'

test('a press on play or pause is what the page shows from then on, until Android has done it or has not', async () => {
  const song = { trackId: 'a', albumId: 'disc', at: 5, of: 200 }
  /** @type {string[]} */
  const asked = []
  /** @type {any} */
  const android = { postMessage(/** @type {string} */ text) {
    const { id, do: what } = JSON.parse(text)
    asked.push(what)
    setTimeout(() => android.onmessage({ data: JSON.stringify({ id, ok: what === 'hello' ? { version: '0', android: '15', formats: [], now: { ...song, playing: true, loading: false }, volume: 1, insets: {} } : {} }) }))
  } }
  Object.assign(globalThis, { android, Worker: class {}, BroadcastChannel: class { postMessage() {} addEventListener() {} }, document: { addEventListener() {}, documentElement: { style: { setProperty() {} }, dataset: {}, classList: { toggle() {} } }, querySelector: () => null }, matchMedia: () => ({ matches: false, addEventListener() {} }) })
  const { createPlayer } = await import('../android/web/player.js')
  const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const says = (/** @type {object} */ what) => android.onmessage({ data: JSON.stringify({ event: 'now', ...song, loading: false, ...what }) })
  let sounds = false
  let told = 0
  const player = createPlayer('', { changed: ({ playing }) => { sounds = playing }, waits: () => void told++, trouble: () => {} })
  await wait(5)
  /** What a button shows, as `plays` in src/main.js has it. */
  const shows = () => { const coming = player.coming?.(); return coming ? !coming.held : sounds }

  assert.equal(shows(), true)
  void player.pause()
  assert.equal(shows(), false, 'at once')
  assert.equal(told, 1, 'and whoever shows it is told')
  await wait(5)
  assert.equal(shows(), false, 'Android has the order, and has not said yet that it is quiet')
  says({ playing: true })
  assert.equal(shows(), false, 'a word from before the press does not take the sign back')
  says({ playing: false })
  assert.equal(shows(), false)
  assert.equal(player.coming?.(), null, 'nothing is waited for any more')

  void player.resume()
  assert.equal(shows(), true)
  void player.pause()
  assert.equal(shows(), false, 'a second press is about the first, not about what sounds')
  says({ playing: true })
  says({ playing: false })
  assert.equal(shows(), false)
  assert.deepEqual(asked.filter((a) => a === 'pause' || a === 'resume'), ['pause', 'resume', 'pause'])

  // The song ends, or another app has the sound: Android never does what was asked.
  void player.resume()
  assert.equal(shows(), true)
  await wait(2300)
  assert.equal(shows(), false, 'what Android says is what is shown in the end')

  says({ playing: true })
  void player.pause()
  await wait(5)
  says({ playing: false })
  says({ playing: true })
  assert.equal(shows(), true, 'from another place, such as the notification, it is followed at once')
})
