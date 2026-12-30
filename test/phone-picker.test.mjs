import assert from 'node:assert/strict'
import { test } from 'node:test'

const until = async (/** @type {() => boolean} */ ready, /** @type {string} */ what) => {
  for (let i = 0; i < 100 && !ready(); i++) await new Promise((resolve) => setTimeout(resolve, 10))
  assert.ok(ready(), what)
}

test('a folder chosen while Android had ended the app joins the others, and its permission is kept', async () => {
  const saved = { BroadcastChannel: globalThis.BroadcastChannel, Worker: globalThis.Worker, document: globalThis.document, android: /** @type {any} */ (globalThis).android }
  /** @type {BroadcastChannel[]} */ const channels = []
  /** @type {string[][]} */ const kept = []
  /** @type {Record<string, string[]>} */ const folders = { '/api/library': ['/Music'], '/api/comics': ['/Books'] }
  let recovering = false, unavailable = false, musicRecovering = false
  /** @type {any} */ const android = {
    postMessage(/** @type {string} */ text) {
      const { id, do: order, paths } = JSON.parse(text)
      if (order === 'keep') kept.push(paths)
      queueMicrotask(() => android.onmessage({ data: JSON.stringify({ id, ok: order === 'hello' ? { version: '0', android: '15', formats: [], volume: 1, insets: { top: 0, right: 0, bottom: 0, left: 0 }, chosen: '/Behind' } : order === 'roots' ? { paths: ['/Books', '/Music'] } : {} }) }))
    }
  }
  Object.assign(globalThis, { android, Worker: class {}, document: { documentElement: { lang: 'en', style: { setProperty() {} } }, addEventListener() {} }, BroadcastChannel: class extends saved.BroadcastChannel { constructor(/** @type {string} */ name) { super(name); channels.push(this) } } })
  try {
    const calls = '../android/web/calls.js'
    const library = await import(`${calls}?picker-library`)
    library.serve(async (/** @type {{ url: string, body: string }} */ { url, body }) => {
      const list = url.replace(/\/(folders|refresh)$/, '')
      if (url.endsWith('/folders')) {
        const said = JSON.parse(body)
        folders[list] = said.folders
        if (list === '/api/comics' && said.recovered) recovering = false
        if (list === '/api/library' && said.recovered) musicRecovering = false
      }
      return { body: JSON.stringify({ folders: folders[list].map((path) => ({ path })), ...((list === '/api/comics' ? recovering : musicRecovering) ? { recovering: true } : {}), ...(list === '/api/comics' && unavailable ? { settingsUnavailable: true } : {}) }) }
    })
    await import('../android/web/hello.js')
    const about = (await import('../src/settings-list.js')).SECTIONS.flatMap((section) => section.groups.flatMap((group) => group.rows)).find((row) => row.id === 'version')
    assert.equal(/** @type {any} */ (about).says({ words: {} }), '0', 'the settings say which version it is, to be told with a problem')
    assert.deepEqual(folders, { '/api/library': ['/Music', '/Behind'], '/api/comics': ['/Books', '/Behind'] }, 'before the page asks for its discs')
    assert.deepEqual(new Set(kept.at(-1)), new Set(['/Music', '/Books', '/Behind']))

    // Only the page had ended, and it was back before the folder was chosen.
    android.onmessage({ data: JSON.stringify({ event: 'chosen', path: '/Later' }) })
    await until(() => Boolean(kept.at(-1)?.includes('/Later')), 'its permission is kept')
    assert.deepEqual(folders['/api/library'], ['/Music', '/Behind', '/Later'])
    await new Promise((resolve) => setTimeout(resolve, 20))

    // A damaged comics list does not surrender the old tree grants while the person chooses again.
    const fetch = (await import('../android/web/fetch.js')).fetch
    const count = kept.length
    unavailable = true
    await fetch('/api/library/folders', { method: 'POST', body: JSON.stringify({ folders: ['/Music'] }) })
    assert.equal(kept.length, count)
    unavailable = false
    recovering = true
    await fetch('/api/library/folders', { method: 'POST', body: JSON.stringify({ folders: ['/Music'] }) })
    assert.equal(kept.length, count)
    assert.deepEqual(await (await fetch('/api/library/known')).json(), { paths: ['/Books', '/Music'] })
    await fetch('/api/comics/folders', { method: 'POST', body: JSON.stringify({ folders: ['/Books'], recovered: true }) })
    assert.deepEqual(new Set(kept.at(-1)), new Set(['/Music', '/Books']))

    // Nor does a damaged music list, whoever saves: the comics, or a folder that joins by itself.
    const before = kept.length
    musicRecovering = true
    folders['/api/library'] = []
    await fetch('/api/comics/folders', { method: 'POST', body: JSON.stringify({ folders: ['/Books'] }) })
    android.onmessage({ data: JSON.stringify({ event: 'chosen', path: '/New' }) })
    await until(() => folders['/api/comics'].includes('/New'), 'the folder joined')
    await new Promise((resolve) => setTimeout(resolve, 50))
    assert.equal(kept.length, before)
    await fetch('/api/library/folders', { method: 'POST', body: JSON.stringify({ folders: ['/Music'], recovered: true }) })
    assert.deepEqual(new Set(kept.at(-1)), new Set(['/Music', '/Books', '/New']))
    await new Promise((resolve) => setTimeout(resolve, 20))
  } finally {
    for (const channel of channels) channel.close()
    Object.assign(globalThis, saved)
  }
})
