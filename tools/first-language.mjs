// The first screen changes language with its folders and their ticks as they were.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { addFolder } from './folders.mjs'
import { flacFile } from './made.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-first-language-'))
const picks = ['Music', 'Empty'].map((name) => join(dir, name))
for (const at of picks) await mkdir(at)
await writeFile(join(picks[0], '01.flac'), flacFile({ artist: 'Example', album: 'Paper Moon', title: 'One', number: 1 }))
const library = await openLibrary({ data: join(dir, 'data'), before: '', find: async () => [] })
const { page, close } = await openPage({ width: 900, height: 700, gpu: false, query: 'light&sharp=0.4', collection: library, library, choose: async () => picks.shift() ?? null, first: true })
try {
  await addFolder(page, { go: false })
  await addFolder(page, { go: false })
  await page.click('#folders li:nth-child(2) input')
  const lines = () => page.$$eval('#folders label', (all) => all.map((l) => [l.querySelector('input')?.checked, l.querySelector('small')?.textContent]))
  assert.deepEqual(await lines(), [[true, '1 disc'], [false, 'No music in it']])
  await page.click('#first-languages button[lang=es]')
  assert.deepEqual(await lines(), [[true, '1 disco'], [false, 'No tiene música']])
  await page.click('#first-languages button[lang=en]')
  assert.deepEqual(await lines(), [[true, '1 disc'], [false, 'No music in it']])
  console.log('ok  the folders change language and keep their ticks')
} finally {
  await close()
  await rm(dir, { recursive: true, force: true })
}
