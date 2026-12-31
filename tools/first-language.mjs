// The first screen of a new installation is light, and changes theme and language with its folders and their ticks as they were.
//
//   node tools/first-language.mjs
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openLibrary } from '../server/library/library.mjs'
import { openPage } from './browser.mjs'
import { addFolder } from './folders.mjs'
import { flacFile } from './made.mjs'
import { CREAM, NIGHT } from '../src/theme.js'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-first-language-'))
const picks = ['Music', 'Empty'].map((name) => join(dir, name))
for (const at of picks) await mkdir(at)
await writeFile(join(picks[0], '01.flac'), flacFile({ artist: 'Example', album: 'Paper Moon', title: 'One', number: 1 }))
const library = await openLibrary({ data: join(dir, 'data'), before: '', find: async () => [] })
const { page, close } = await openPage({ width: 900, height: 700, gpu: false, query: 'light&sharp=0.4', collection: library, library, choose: async () => picks.shift() ?? null, first: true, fresh: true })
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

  const looks = () => page.evaluate(() => {
    const [r, g, b] = (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []).map(Number)
    return { ground: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, pressed: [...document.querySelectorAll('#first-themes [aria-pressed="true"]')].map((e) => e.textContent), kept: localStorage.getItem('theme') }
  })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]) // it is light also in a dark Windows
  assert.deepEqual(await looks(), { ground: CREAM, pressed: ['Light'], kept: 'light' })
  await page.click('#first-themes button[value=dark]')
  assert.deepEqual(await looks(), { ground: NIGHT, pressed: ['Dark'], kept: 'dark' })
  assert.deepEqual(await lines(), [[true, '1 disc'], [false, 'No music in it']])
  await page.click('#first-themes button[value=system]')
  assert.deepEqual(await looks(), { ground: NIGHT, pressed: ['Follow the system'], kept: 'system' })
  await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }])
  await page.waitForFunction('document.documentElement.dataset.theme === "light"', { timeout: 10000 }) // the page is told a moment later
  assert.equal((await looks()).ground, CREAM)
  await page.click('#first-themes button[value=dark]')
  await page.reload()
  const { ground, kept } = await looks()
  assert.deepEqual([ground, kept], [NIGHT, 'dark'], 'the next start')
  console.log('ok  it begins light, and can be dark or as the system from its first screen')
} finally {
  await close()
  await rm(dir, { recursive: true, force: true })
}
