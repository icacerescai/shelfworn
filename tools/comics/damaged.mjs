// node tools/comics/damaged.mjs: comics.json was damaged, and there is no music. Whatever is in that file the program opens
// at the shelf or at a panel, and choosing the folder again there, as it asks, brings the comics back for good.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { openComics } from '../../server/library/comics/shelf.mjs'
import { openLibrary } from '../../server/library/library.mjs'
import { openPage } from '../browser.mjs'
import { writeReading } from '../update-reading.mjs'

const root = await mkdtemp(join(tmpdir(), 'shelfworn-damaged-'))
const reading = join(root, 'reading')
await writeReading(reading)
let people = 0
/** Somebody new, with what is in their comics.json. @param {string | null} settings null: it cannot be read @param {string[]} [music] the folders that their music has */
async function person(settings, music) {
  const data = join(root, `data-${++people}`)
  await mkdir(data)
  if (settings === null) await mkdir(join(data, 'comics.json'))
  else await writeFile(join(data, 'comics.json'), settings)
  if (music) {
    const library = await openLibrary({ data, before: '', find: async () => [] })
    await library.setFolders(music)
    await library.refresh()
    await library.settle()
  }
  return data
}
/** Opens the program as it does by itself, and says where it ends. @param {string} data @param {(page: import('puppeteer-core').Page) => Promise<unknown>} [then] */
async function start(data, then) {
  const library = await openLibrary({ data, before: '', find: async () => [] })
  await library.refresh()
  const comics = await openComics({ data })
  await comics.refresh()
  const { page, close } = await openPage({ width: 1000, height: 700, gpu: false, query: 'light', library, comics, first: true })
  const look = () => {
    const { cds } = /** @type {any} */ (window)
    if (cds?.begun) return 'the shelf'
    const says = document.getElementById('music-says')?.textContent
    if (says?.endsWith('…')) return '' // it is still looking: that is not where it ends
    return /** @type {HTMLDialogElement} */ (document.getElementById('music')).open && says ? `the panel: ${says}` : ''
  }
  const ends = async (most = 20000) => {
    await page.waitForFunction(look, { timeout: most }).catch(() => {})
    return await page.evaluate(look) || 'nowhere'
  }
  try {
    const at = await ends()
    if (!then || at === 'nowhere') return at
    await then(page)
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun, { timeout: 20000 }).catch(() => {})
    return await ends(1000)
  } finally {
    await close()
    await library.settle()
  }
}
/** @type {string[]} */
const wrong = []
const see = (/** @type {string} */ who, /** @type {unknown} */ at, /** @type {RegExp} */ wanted) => {
  const good = wanted.test(String(at))
  console.log(`${good ? 'ok ' : 'BAD'} ${who}: ${at}`)
  if (!good) wrong.push(who)
}
const ASKS = /^the panel: .*settings could not be read/
const add = async (/** @type {import('puppeteer-core').Page} */ page) => {
  await page.type('#path', reading)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('#folders li').length === 1)
  await page.click('#done')
}
try {
  for (const [who, settings] of /** @type {[string, string | null][]} */ ([
    ['it is empty', ''], ['it is cut in the middle', '{"folders":["C:\\\\Comi'], ['it is something else', '{"folders":5}'],
    ['its folder was told, and nobody was asked', JSON.stringify({ folders: [reading], recovering: true })],
    ['it cannot be read', null]
  ])) see(who, await start(await person(settings)), ASKS)

  const chooses = await person('')
  see('the folder is chosen again', await start(chooses, add), /^the shelf$/)
  see('and the next day', await start(chooses), /^the shelf$/)

  // Whoever chose it in the first panel has it there already, ticked: there is only one button to press.
  const ticked = await person('', [reading])
  see('the folder is there, and is said to be right', await start(ticked, (page) => page.click('#done')), /^the shelf$/)
  see('and the next day', await start(ticked), /^the shelf$/)
  assert.deepEqual(wrong, [])
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
}
process.exit()
