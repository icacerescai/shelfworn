import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createGround } from '../desktop/ground.mjs'
import { CREAM, NIGHT } from '../src/theme.js'

/** Electron's, as far as this goes. @param {boolean} night */
const windows = (night) => ({
  themeSource: /** @type {import('../src/theme.js').Theme} */ ('system'), night,
  get shouldUseDarkColors() { return this.themeSource === 'system' ? this.night : this.themeSource === 'dark' }
})

test('the window is painted from its first moment in the theme that was chosen the last time', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'ground-'))
  t.after(() => rm(folder, { recursive: true }))
  const file = join(folder, 'theme')

  // Who never chose has it dark in a Windows of either kind, and the frame is the one Windows has.
  for (const night of [true, false]) {
    const system = windows(night)
    assert.equal(createGround(file, system).colour(), NIGHT)
    assert.equal(system.themeSource, 'system')
  }
  const ground = createGround(file, windows(true))
  assert.equal(ground.choose('light'), true)
  assert.equal(ground.choose('light'), false, 'the same again is nothing new')
  assert.equal(ground.colour(), CREAM)
  assert.equal(createGround(file, windows(true)).colour(), CREAM, 'the next start knows it')

  assert.equal(ground.choose('system'), true)
  const system = windows(false)
  const next = createGround(file, system)
  assert.equal(next.colour(), CREAM)
  system.night = true
  assert.equal(next.colour(), NIGHT, 'it goes with Windows while it is open')

  for (const wrong of ['', 'Light', '../x', null, 'undefined']) assert.equal(ground.choose(wrong), false)
  assert.equal(await readFile(file, 'utf8'), 'system')
  await writeFile(file, 'gone bad')
  assert.equal(createGround(file, windows(false)).colour(), NIGHT)
})

test('one that was just installed begins in the light, and one that was there goes on as it was', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'ground-'))
  t.after(() => rm(folder, { recursive: true }))
  for (const night of [true, false]) {
    const file = join(folder, `${night}`, 'window', 'theme') // its folder is not there yet either
    const system = windows(night)
    const ground = createGround(file, system, true)
    assert.deepEqual([ground.colour(), ground.theme(), system.themeSource], [CREAM, 'light', 'light'])
    assert.equal(createGround(file, windows(night)).theme(), 'light', 'the next start is not a new one, and knows it')
  }
  const before = join(folder, 'before')
  const never = createGround(before, windows(false))
  assert.deepEqual([never.colour(), never.theme(), existsSync(before)], [NIGHT, null, false], 'who never chose is not made to')
  await writeFile(before, 'dark')
  assert.equal(createGround(before, windows(false), true).colour(), NIGHT, 'what was chosen counts')
})
