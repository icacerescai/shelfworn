// The first time somebody opens it: with made-up music in a folder of its own, from «where is your
// music?» to the discs, and then everything that can be wrong with a folder. Nothing sounds.
//
//   node tools/first.mjs [--gpu] [--shots folder]
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { openLibrary } from '../server/library/library.mjs'
import { findFolders } from '../server/library/scan.mjs'
import { readTags } from '../server/library/tags.mjs'
import { openPage } from './browser.mjs'
import { apeFile, dsfFile, flacFile } from './made.mjs'
import { cover } from './pretend.mjs'

const { values } = parseArgs({ options: { gpu: { type: 'boolean' }, shots: { type: 'string' } } })
const dir = await mkdtemp(join(tmpdir(), 'shelfworn-first-'))
const music = join(dir, 'Music')
const put = async (/** @type {string} */ name, /** @type {Buffer | string} */ body) => {
  await mkdir(dirname(join(music, name)), { recursive: true })
  await writeFile(join(music, name), body)
}
const step = (/** @type {string} */ text) => console.log(`ok  ${text}`)
const many = async (/** @type {number} */ n, /** @type {(i: number) => [string, Buffer]} */ file) => {
  for (let i = 1; i <= n; i++) await put(...file(i))
}
await many(8, (i) => [`Nadia Vale/1998 - Paper Boats/0${i} Song ${i}.flac`, flacFile({ title: `Song ${i}`, artist: 'Nadia Vale', album: 'Paper Boats', number: i, year: 1998 })])
await put('Nadia Vale/1998 - Paper Boats/cover.png', cover(1))
await many(5, (i) => [`Nadia Vale/Untagged Evenings/0${i} - Evening ${i}.flac`, flacFile({})])
await many(4, (i) => [`Various/Harbour Mix/0${i}.flac`, flacFile({ title: `Harbour ${i}`, artist: `Singer ${i}`, album: 'Harbour Mix', number: i })])
await many(3, (i) => [`Glass Hours - Deep Field/0${i} Deep ${i}.dsf`, dsfFile({})])
await many(2, (i) => [`Two Moons/Half and Half/0${i} Half ${i}.${i === 1 ? 'flac' : 'dsf'}`, i === 1 ? flacFile({}) : dsfFile({})])
await many(1, () => ['Ana Ruiz/Whole Night/night.ape', apeFile({ artist: 'Ana Ruiz', album: 'Whole Night' }, { seconds: 600 })])
await put('Ana Ruiz/Whole Night/night.cue', 'FILE "night.ape" WAVE\nTRACK 01 AUDIO\nTITLE "Dusk"\nINDEX 01 00:00:00\nTRACK 02 AUDIO\nTITLE "Dawn"\nINDEX 01 05:00:00\n')
await put('a loose one.flac', flacFile({}))
const none = join(dir, 'Empty')
await mkdir(none)

// What is found while somebody writes a folder does not take the keyboard away from them.
{
  /** @type {(found: { path: string, discs: number, more: boolean }[]) => void} */
  let find = () => {}
  const found = new Promise((resolve) => (find = resolve))
  const fresh = await openLibrary({ data: join(dir, 'fresh data'), find: () => /** @type {Promise<any>} */ (found) })
  const { page, close } = await openPage({ width: 900, height: 700, gpu: Boolean(values.gpu), query: values.gpu ? '' : 'light&sharp=0.4', collection: fresh, library: fresh, first: true })
  try {
    await page.waitForSelector('#music[open]')
    await page.type('#path', music.slice(0, 9))
    find([{ path: none, discs: 3, more: false }])
    await page.waitForFunction(() => document.querySelectorAll('#folders label').length)
    await page.keyboard.type(music.slice(9))
    await page.keyboard.press('Enter')
    assert.deepEqual(await page.$$eval('#folders label span', (all) => all.map((e) => e.textContent)), [none, music])
    step('a folder can be written while others are being looked for')
  } finally {
    await close()
  }
}

// The discs may be read while the signature plays.
{
  const fresh = await openLibrary({ data: join(dir, 'signed data'), find: async () => [] })
  const { page, close } = await openPage({ width: 900, height: 700, gpu: Boolean(values.gpu), query: values.gpu ? '' : 'light&sharp=0.4', collection: fresh, library: fresh, first: true, signature: true })
  try {
    await fresh.setFolders([music])
    while (fresh.status().phase !== 'ready') await new Promise((resolve) => setTimeout(resolve, 20))
    assert.ok(!(await page.$('#music[open]')), 'the signature was over too soon for this to be tried')
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.ready(), { timeout: 30000 })
    step('discs read while the signature plays are there when it is over')
  } finally {
    await close()
  }
}

const library = await openLibrary({ data: join(dir, 'data'), find: () => findFolders(async () => [none, music]) })
const { page, close } = await openPage({ width: 1302, height: 882, gpu: Boolean(values.gpu), query: values.gpu ? '' : 'light&sharp=0.4', collection: library, library, choose: async () => join(dir, 'Elsewhere'), first: true })
const says = () => page.$eval('#music-says', (e) => e.textContent ?? '')
const picture = async (/** @type {string} */ name) => void (values.shots && (await mkdir(values.shots, { recursive: true }), await page.screenshot({ path: join(values.shots, `${name}.png`) })))
const lines = () => page.$$eval('#folders label', (all) => all.map((l) => [l.querySelector('input')?.checked, l.querySelector('small')?.textContent]))
const ready = async () => {
  await page.waitForFunction(() => /** @type {any} */ (window).cds?.ready(), { timeout: 60000 })
  await new Promise((resolve) => setTimeout(resolve, 1200))
}
/** Brings a disc close and opens it. @param {string} title */
const open = async (title) => {
  await page.evaluate(async (title) => {
    const { cds } = /** @type {any} */ (window)
    const a = cds.albums.find((/** @type {any} */ a) => a.title === title)
    if (!a) throw new Error(`no ${title}`)
    cds.leave()
    while (cds.state.chosen || cds.state.then) await new Promise((resolve) => setTimeout(resolve, 20))
    await cds.bringClose(a)
    cds.toggleLid()
  }, title)
  await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.list, { timeout: 60000 })
  await new Promise((resolve) => setTimeout(resolve, 300))
  return page.$eval('#note', (e) => (e.classList.contains('on') ? e.textContent : ''))
}
try {
  await page.waitForFunction(() => document.querySelectorAll('#folders label').length === 2 && !document.getElementById('done')?.hasAttribute('disabled'))
  await picture('1-first')
  assert.deepEqual(await lines(), [[true, '7 discs'], [false, 'No music in it']])
  step('the first time it says which folders have music, and how many discs')
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'done')
  await page.keyboard.press('Enter')
  await ready()
  const albums = await page.evaluate(() => /** @type {any} */ (window).cds.albums.map((/** @type {any} */ a) => `${a.artist} | ${a.title} | ${a.year}`))
  assert.deepEqual(albums.sort(), ['Ana Ruiz | Whole Night | null', 'Glass Hours | Deep Field | null', 'Nadia Vale | Paper Boats | 1998', 'Nadia Vale | Untagged Evenings | null', 'Two Moons | Half and Half | null', 'Unknown artist | Loose tracks | null', 'Various Artists | Harbour Mix | null'])
  await picture('2-discs')
  step('Enter shows the collection: with tags or without them, by one or by several')
  assert.equal(await open('Paper Boats'), '')
  await picture('3-tagged')
  assert.equal(await open('Harbour Mix'), '')
  await picture('4-several')
  assert.equal(await open('Deep Field'), 'Shelfworn cannot play DSD yet')
  await picture('5-dsd')
  assert.equal(await open('Half and Half'), '1 of 2 tracks will not play: Shelfworn cannot play DSD yet')
  assert.equal(await open('Whole Night'), 'Shelfworn cannot play APE yet')
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.tracks.length), 2)
  await picture('6-cue')
  step('a disc that cannot be played is there, and says why as it opens')

  // From the help: another folder, that is not there.
  await page.evaluate(() => /** @type {any} */ (window).cds.leave())
  await new Promise((resolve) => setTimeout(resolve, 500))
  await page.keyboard.press('?')
  await picture('7-help')
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click()) // as the menu does
  await page.waitForSelector('#music[open] #again:not([disabled])')
  await page.click('#choose')
  await page.waitForFunction(() => document.querySelectorAll('#folders label').length === 2)
  await page.type('#path', 'nonsense')
  await page.keyboard.press('Enter')
  assert.match(await says(), /whole place/)
  await page.type('#path', none)
  await page.keyboard.press('Enter')
  assert.equal((await lines()).length, 3)
  await picture('8-folders')
  const asked = performance.now()
  await page.click('#done')
  // These files are so small that Windows is asked about each, and on a busy PC its answer can take a minute.
  while (!library.status().folders.some((f) => f.trouble === 'away')) await new Promise((resolve) => setTimeout(resolve, 50))
  console.log(`    read in ${Math.round(performance.now() - asked)} ms`)
  await page.waitForFunction(() => document.getElementById('fresh') && /** @type {any} */ (window).cds?.ready() && !document.querySelector('#music[open]'), { timeout: 60000 })
  await page.waitForFunction(() => /Elsewhere is not connected/.test(document.getElementById('note')?.textContent ?? ''))
  await page.keyboard.press('?')
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#settings [data-set=folders]')).click()) // as the menu does
  await page.waitForFunction(() => document.querySelectorAll('#folders small.wrong').length === 2)
  await picture('9-wrong')
  step('folders are added by choosing or by writing, and each says what is wrong with it')

  // Read again: nothing new; and then something.
  await page.click('#again')
  await page.waitForFunction(() => /nothing new/.test(document.getElementById('music-says')?.textContent ?? ''))
  await page.keyboard.press('Escape')
  await put('New One/Late Arrival/01 Late.flac', flacFile({}))
  await library.refresh()
  await page.reload()
  await ready()
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.albums.length), 8)
  step('what is added later is there after reading again')

  await rename(music, `${music} gone`)
  await library.refresh()
  await page.reload()
  await ready()
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.albums.length), 8)
  assert.match(await open('Paper Boats'), /not connected/)
  await picture('10-away')
  step('with its disk away every disc is still there, and says why it does not sound')
} catch (error) {
  await mkdir('shots', { recursive: true })
  await page.screenshot({ path: 'shots/first-broke.png' }).catch(() => {})
  console.error('As it was:', await page.evaluate(async () => ({
    note: document.getElementById('note')?.textContent, says: document.getElementById('music-says')?.textContent, panel: Boolean(document.querySelector('#music[open]')),
    folders: (await (await fetch('/api/library', { method: 'POST' })).json()).folders.map((/** @type {{ trouble: string | null }} */ f) => f.trouble)
  })).catch(String))
  throw error
} finally {
  await close()
}

// A disk so slow that reading takes a while: what is ready can be seen, and the rest joins it.
for (let i = 1; i <= 160; i++) await put(`../Slow/Somebody ${i}/Record ${i}/1.flac`, flacFile({ title: 'One' }))
const slow = await openLibrary({ data: join(dir, 'slow data'), find: async () => [], read: async (path) => (await new Promise((resolve) => setTimeout(resolve, 900)), readTags(path)) })
await slow.setFolders([join(dir, 'Slow')])
while (!slow.albums.length) await new Promise((resolve) => setTimeout(resolve, 50))
const late = await openPage({ width: 900, height: 700, gpu: Boolean(values.gpu), query: values.gpu ? '' : 'light&sharp=0.4', collection: slow, library: slow, first: true })
try {
  await late.page.evaluate(() => /** @type {any} */ (window).cds?.freeze(false))
  await late.page.waitForFunction(() => /** @type {any} */ (window).cds?.shown(), { timeout: 30000 })
  assert.notEqual(slow.status().phase, 'ready')
  await late.page.waitForFunction(() => /^Reading your music: \d+ ?%$/.test(document.getElementById('fresh')?.textContent ?? ''), { timeout: 10000 })
  await late.page.waitForFunction(() => document.getElementById('fresh')?.textContent === 'Show the changes', { timeout: 40000 })
  step('while a slow disk is read the discs can be looked at, and it says when there is more to show')
} finally {
  await late.close()
  await rm(dir, { recursive: true, force: true })
}
process.exit()
