import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { appVersion, buildIdentity, testDataName } from '../desktop/version.mjs'

test('the preload exposes the version Electron reports for the app', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const reported = appVersion({ getVersion: () => version })
  /** @type {{version?: string, build?: string}} */
  let exposed = {}
  runInNewContext(readFileSync(new URL('../desktop/preload.cjs', import.meta.url), 'utf8'), {
    require: (/** @type {string} */ name) => {
      assert.equal(name, 'electron')
      return {
        contextBridge: { exposeInMainWorld: (/** @type {string} */ key, /** @type {{version: string}} */ value) => { assert.equal(key, 'shelfworn'); exposed = value } },
        ipcRenderer: { sendSync: (/** @type {string} */ channel) => channel === 'shelfworn:version' ? reported : channel === 'shelfworn:build' ? buildIdentity('abcdef123456') : assert.fail(channel) }
      }
    }
  })
  assert.equal(exposed.version, version)
  assert.equal(exposed.build, 'abcdef123456')
  assert.equal(buildIdentity('abcdef123456'), 'abcdef123456')
  assert.equal(buildIdentity('invented'), null)
  assert.equal(testDataName({}, 'abcdef123456'), 'Shelfworn-test')
  assert.equal(testDataName({}, null), 'Shelfworn')
  assert.equal(testDataName({ SHELFWORN_DATA: 'isolated' }, 'abcdef123456'), 'isolated')
})
