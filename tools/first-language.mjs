// The first folder list changes language without losing its choices.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-first-language-'))
const library = await openLibrary({ data: dir, find: async () => [
  { path: 'Q:\\Made up', discs: 7, more: false },
  { path: 'Q:\\Empty', discs: 0, more: false }
] })
const { page, close } = await openPage({ width: 900, height: 700, gpu: false, query: 'light&sharp=0.4', collection: library, library, first: true })
try {
  await page.waitForFunction(() => document.querySelectorAll('#folders label').length === 2)
  const lines = () => page.$$eval('#folders label', (all) => all.map((l) => [l.querySelector('input')?.checked, l.querySelector('small')?.textContent]))
  assert.deepEqual(await lines(), [[true, '7 discs'], [false, 'No music in it']])
  await page.click('#first-languages button[lang=es]')
  assert.deepEqual(await lines(), [[true, '7 discos'], [false, 'No tiene música']])
  await page.click('#first-languages button[lang=en]')
  assert.deepEqual(await lines(), [[true, '7 discs'], [false, 'No music in it']])
  console.log('ok  found folders change language and keep their choices')
} finally {
  await close()
  await rm(dir, { recursive: true, force: true })
}
