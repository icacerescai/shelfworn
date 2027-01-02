import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WORDS } from '../src/words.js'

// The page's own modules look for its elements as they are read: here one that takes whatever is done to it stands for all.
/** @type {any} */
const any = new Proxy(function () {}, { get: (_, key) => (key === Symbol.iterator ? [][Symbol.iterator].bind([]) : key === Symbol.toPrimitive ? () => '' : any), set: () => true, apply: () => any })
Object.assign(globalThis, { document: any, window: any, requestAnimationFrame: () => 0 })
const { folderSays, leftOut, placeSays } = await import('../src/comics-folders.js')
const { itemOf, kindOf } = await import('../src/comics.js')

const volume = { id: 'a', series: 'Night Tram', number: /** @type {number | null} */ (3), title: 'Last Car', pages: 180, rtl: /** @type {boolean | null} */ (true), at: 0, mark: '1', kind: /** @type {'comic' | 'book'} */ ('comic') }

test('a volume is named by its series and its number, or by its title when it has none', () => {
  assert.equal(itemOf(volume).title, 'Night Tram 3')
  assert.equal(itemOf(volume).artist, 'Night Tram')
  assert.equal(itemOf({ ...volume, number: 0 }).title, 'Night Tram 0')
  assert.equal(itemOf({ ...volume, number: null }).title, 'Last Car')
  assert.equal(itemOf({ ...volume, number: null, title: '' }).title, 'Night Tram')
})

test('its shape goes by the direction and the pages, and one that does not say is never taken for a comic when it is thick', () => {
  assert.equal(kindOf(volume, true), 'manga')
  assert.equal(kindOf({ ...volume, pages: 4 }, true), 'manga')
  assert.equal(kindOf({ ...volume, pages: 20 }, true), 'manga')
  assert.equal(kindOf(volume, null), 'manga')
  assert.equal(kindOf({ ...volume, pages: 24 }, null), 'comic')
  assert.equal(kindOf({ ...volume, pages: 24 }, false), 'comic')
  assert.equal(kindOf({ ...volume, pages: 60 }, false), 'book')
  assert.equal(kindOf(volume, false), 'book')
  assert.equal(kindOf({ ...volume, pages: 0 }, true), 'manga')
  assert.equal(kindOf({ ...volume, pages: 0 }, false), 'comic')
})

test('what could not be opened is told by its reason, of all the folders together, and what is not named is counted', () => {
  const folder = { path: 'C:/x', trouble: null, others: 0, broken: 0, cloud: 0 }
  assert.deepEqual(leftOut([folder]), [])
  const broken = /** @type {const} */ ('broken'), others = /** @type {const} */ ('others')
  assert.deepEqual(leftOut([
    { ...folder, broken: 1, others: 1, left: [{ name: 'Books/One.pdf', why: broken }, { name: 'Two.mobi', why: others }] },
    { ...folder, path: 'D:/y', broken: 9, tooLarge: 1, left: [{ name: 'Three.cbz', why: broken }] }
  ]), [
    { why: 'broken', names: ['Books/One.pdf', 'Three.cbz'], more: 8 },
    { why: 'others', names: ['Two.mobi'], more: 0 },
    { why: 'tooLarge', names: [], more: 1 }
  ])
})

test('what was left out of a folder is said in a line, in every language, and nothing when nothing was', () => {
  const folder = { path: 'C:/x', trouble: null, others: 0, broken: 0, cloud: 0 }
  for (const words of Object.values(WORDS)) {
    assert.equal(folderSays(words, folder), '')
    assert.equal(folderSays(words, { ...folder, closed: 2 }), words.folders_closed.replace('{n}', '2'))
    assert.equal(folderSays(words, { ...folder, others: 1 }), words.comics_other)
    const all = folderSays(words, { ...folder, others: 4, broken: 5, cloud: 6, protected: 2 })
    for (const n of ['2', '4', '5', '6']) assert.ok(all.includes(n), all)
    assert.doesNotMatch(all, /[{}]|undefined/)
  }
  assert.equal(folderSays(WORDS.en, { ...folder, broken: 1 }), 'Could not be read: 1.')
  assert.equal(folderSays(WORDS.es, { ...folder, broken: 1 }), 'No se pudieron leer: 1.')
  // And which they are, each with its reason, without filling the panel.
  const left = [{ name: 'Books/One.pdf', why: /** @type {const} */ ('broken') }, { name: 'Two.djvu', why: /** @type {const} */ ('others') }]
  assert.equal(folderSays(WORDS.es, { ...folder, broken: 1, others: 1, left }), '1 archivo de un formato no compatible (Two.djvu). No se pudieron leer: 1 (Books/One.pdf).')
  const many = Array.from({ length: 8 }, (_, i) => ({ name: `${i}.pdf`, why: /** @type {const} */ ('broken') }))
  assert.equal(folderSays(WORDS.en, { ...folder, broken: 40, left: many }), 'Could not be read: 40 (0.pdf, 1.pdf, 2.pdf, 3.pdf, 4.pdf, 5.pdf, 6.pdf, 7.pdf and 32 more).')
})

test('what a folder has and what was left out are two sentences, each ended as its language ends them', () => {
  const comics = /** @type {any} */ ({ phase: 'ready', folders: [{ path: 'C:/x', trouble: null, volumes: 3, books: 0, others: 0, broken: 2, cloud: 0 }] })
  const says = (/** @type {'en' | 'ja'} */ language) => placeSays(WORDS[language], /** @type {any} */ ({ path: 'C:/x', comics: true }), { music: /** @type {any} */ ({ phase: 'ready', folders: [] }), comics }).says
  assert.equal(says('ja'), 'コミック 3 冊。読み取れなかったファイル: 2 個。')
  assert.match(says('en'), /^3 comics\. Could not be read: 2/)
  comics.folders[0].closed = 2
  assert.equal(says('ja'), 'コミック 3 冊。中のフォルダー 2 個を読み取れませんでした。読み取れなかったファイル: 2 個。')
})
