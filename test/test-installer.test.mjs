import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { identity, shared, testConfig } from '../tools/test-installer-config.mjs'

const read = (/** @type {string} */ file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')

test('the test installer is another program: its own folder, identity, shortcuts and uninstaller, never those of Shelfworn', async () => {
  const config = await read('electron-builder.yml')
  const { name } = JSON.parse(await read('package.json'))
  // Where 0.1.0 is installed, so the comparison is with the real place.
  assert.equal(identity(config, name).folder, 'shelfworn')
  assert.deepEqual(shared(config, testConfig(config, 'abcdef123456', 'stages/test-installer/abcdef123456'), name), [])
  // Without a name of its own, as the tool was until now, it went into the folder of Shelfworn, and this sees it.
  const old = testConfig(config, 'abcdef123456', 'out').replace(/^ {2}name: .*\n/m, '')
  assert.deepEqual(shared(config, old, name), ['folder shelfworn'])
})

test('the test config says which commit it was built from, and gives up rather than guess at a changed electron-builder.yml', async () => {
  const config = await read('electron-builder.yml')
  assert.match(testConfig(config, 'abcdef123456', 'out'), /^extraMetadata:\n(?: {2}.*\n)* {2}shelfwornBuild: abcdef123456\n/m)
  assert.throws(() => testConfig(config.replace(/^appId: .*$/m, ''), 'abcdef123456', 'out'), /appId/)
  assert.throws(() => testConfig(`${config}extraMetadata:\n  x: 1\n`, 'abcdef123456', 'out'), /extraMetadata/)
})
