import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { codeIn, goesOver } from '../tools/android-code.mjs'

test('a new version of the Android app needs a code above that of the last one published', () => {
  const last = { version: '0.5.1', code: 8 }
  assert.equal(goesOver({ version: '0.5.2', code: 8 }, last), false)
  assert.equal(goesOver({ version: '0.5.2', code: 7 }, last), false)
  assert.equal(goesOver({ version: '0.5.2', code: 9 }, last), true)
  // Between one release and the next, main has the version that is out.
  assert.equal(goesOver({ version: '0.5.1', code: 8 }, last), true)
})

test('the code is found where Gradle has it, as it is now and as it was', async () => {
  assert.ok(codeIn(await readFile(new URL('../android/app/build.gradle', import.meta.url), 'utf8')) >= 8)
  assert.equal(codeIn("        versionCode((findProperty('trialCode') ?: 12) as int) // another only for tools/android-update.mjs"), 12)
  assert.equal(codeIn('        versionCode 7\n'), 7)
  assert.throws(() => codeIn('        versionCode next()'), /versionCode/)
})
