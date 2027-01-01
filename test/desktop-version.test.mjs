import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { appVersion, buildIdentity, sameOrigin, testDataName } from '../desktop/version.mjs'

test('the preload exposes the version Electron reports for the app', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const reported = appVersion({ getVersion: () => version })
  /** @type {{version?: string, build?: string, theme?: string}} */
  let exposed = {}
  runInNewContext(readFileSync(new URL('../desktop/preload.cjs', import.meta.url), 'utf8'), {
    require: (/** @type {string} */ name) => {
      assert.equal(name, 'electron')
      return {
        contextBridge: { exposeInMainWorld: (/** @type {string} */ key, /** @type {{version: string}} */ value) => { assert.equal(key, 'shelfworn'); exposed = value } },
        ipcRenderer: { sendSync: (/** @type {string} */ channel) => channel === 'shelfworn:version' ? reported : channel === 'shelfworn:build' ? buildIdentity('abcdef123456') : channel === 'shelfworn:updates' ? false : channel === 'shelfworn:usage' ? null : channel === 'shelfworn:theme:now' ? 'light' : assert.fail(channel) }
      }
    }
  })
  assert.equal(exposed.version, version)
  assert.equal(exposed.build, 'abcdef123456')
  assert.equal(exposed.theme, 'light')
  assert.ok(!('updates' in exposed), 'one that does not update itself says nothing of it')
  assert.ok(!('usage' in exposed), 'with nowhere to send its numbers, the page does not hear of them')
  assert.equal(buildIdentity('abcdef123456'), 'abcdef123456')
  assert.equal(buildIdentity('invented'), null)
  assert.equal(testDataName({}, 'abcdef123456'), 'Shelfworn-test')
  assert.equal(testDataName({}, null), 'Shelfworn')
  assert.equal(testDataName({ SHELFWORN_DATA: 'isolated' }, 'abcdef123456'), 'isolated')
})

test('sameOrigin accepts only the local server origin and never throws on malformed URLs', () => {
  const address = 'http://127.0.0.1:47810'
  assert.equal(sameOrigin(`${address}/`, address), true)
  assert.equal(sameOrigin(`${address}/api/albums`, address), true)
  assert.equal(sameOrigin('https://example.com/', address), false)
  assert.equal(sameOrigin('http://127.0.0.1:47811/', address), false)
  assert.equal(sameOrigin('about:blank', address), false)
  assert.equal(sameOrigin('not a url', address), false)
  assert.equal(sameOrigin('http://[bad', address), false)
})
