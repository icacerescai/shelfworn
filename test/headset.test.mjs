// What the system is told of the music, when the names of the songs come slowly. Fake system, no sound.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { headset } from '../src/players/headset.js'

test('a name that comes late is not written over what has come since', async (t) => {
  const mediaSession = { metadata: /** @type {any} */ (null), playbackState: 'none', setActionHandler() {} }
  /** @type {(() => void)[]} */
  const asked = []
  const fakes = {
    navigator: { mediaSession },
    Audio: class { loop = false; src = ''; addEventListener() {} async play() {} pause() {} removeAttribute() {} load() {} },
    MediaMetadata: class { constructor(/** @type {object} */ about) { Object.assign(this, about) } },
    fetch: (/** @type {string} */ address) => new Promise((resolve) => asked.push(() => resolve({ json: async () => [{ id: 'song', title: `of ${address}` }] })))
  }
  for (const [name, value] of Object.entries(fakes)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete /** @type {any} */ (globalThis)[name]))
  }
  const told = headset(/** @type {any} */ ({}), (id) => ({ title: `Disc ${id}`, artist: 'Nobody', cover: null }))
  const settle = () => new Promise((resolve) => setImmediate(resolve))

  const first = told.tell({ playing: true, albumId: 'a', trackId: 'song' })
  const second = told.tell({ playing: true, albumId: 'b', trackId: 'song' })
  asked[1]()
  asked[0]()
  await Promise.all([first, second])
  assert.equal(mediaSession.metadata.title, 'of /api/tracks/b')

  const third = told.tell({ playing: true, albumId: 'c', trackId: 'song' })
  await told.tell({ playing: false, albumId: null, trackId: null })
  asked[2]()
  await third
  await settle()
  assert.equal(mediaSession.metadata, null)
  assert.equal(mediaSession.playbackState, 'none')
})
