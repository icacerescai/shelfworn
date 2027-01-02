// Collections from Japan: names and tags written in Shift_JIS, as Windows and the programs of its time left them, volumes
// numbered as they are there, and names with their voiced marks apart, as macOS leaves them. Every title is made up.
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import sharp from 'sharp'
import { openVolume, folderSays, namesOf } from '../server/library/comics/volume.mjs'
import { parseCue } from '../server/library/cue.mjs'
import { usltOf } from '../server/library/lyrics.mjs'
import { readTags } from '../server/library/tags.mjs'
import { textOf } from '../server/library/written.mjs'
import { wrapped } from '../src/book-cover.js'
import { groups, ordered } from '../src/order.js'
import { search, searchIndex } from '../src/search.js'
import { zipOf } from '../tools/reader/zip.mjs'

/** Node reads Shift_JIS and does not write it. @type {Map<string, number[]>} */
const SHIFT_JIS = new Map()
for (let lead = 0x81; lead <= 0xfc; lead++) for (let trail = 0x40; trail <= 0xfc; trail++) {
  const [letter, more] = new TextDecoder('shift_jis').decode(Uint8Array.of(lead, trail))
  if (more === undefined && letter !== '\ufffd' && !SHIFT_JIS.has(letter)) SHIFT_JIS.set(letter, [lead, trail])
}
const sjis = (/** @type {string} */ text) => Buffer.from([...text].flatMap((c) => (c < '\x80' ? [c.charCodeAt(0)] : SHIFT_JIS.get(c) ?? assert.fail(c))))

/** @type {string} */
let root
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'shelfworn-japanese-'))
})
after(() => rm(root, { recursive: true, force: true }))
/** @param {string} name @param {Buffer | string} what */
async function put(name, what) {
  const path = join(root, name)
  await writeFile(path, what)
  return path
}

/** An ID3 tag as the programs of then wrote it: it says Latin, and it is not. @param {Record<string, Buffer>} says */
function oldTag(says) {
  const body = Buffer.concat(Object.entries(says).map(([id, text]) => {
    const head = Buffer.alloc(11)
    head.write(id, 'latin1')
    head.writeUInt32BE(text.length + 1, 4)
    return Buffer.concat([head, text])
  }))
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0, ...[21, 14, 7, 0].map((s) => (body.length >> s) & 127)]), body, Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(413)])
}

/** Windows does not say how it wrote the names of a ZIP. @param {Buffer} zip */
function unsaid(zip) {
  for (const [mark, flags] of [['PK\x03\x04', 6], ['PK\x01\x02', 8]]) for (let at = 0; (at = zip.indexOf(mark, at, 'latin1')) >= 0; at += 4) zip.writeUInt16LE(0, at + Number(flags))
  return zip
}

test('the pages of a ZIP made in Japan are in order, in Shift_JIS, in UTF-8 and with the marks apart', async () => {
  const names = ['第2話/ガラスの森 ２.png', '第2話/ガラスの森 １０.png', '第10話/ソ能表.png']
  for (const [how, written] of /** @type {[string, (name: string) => Buffer][]} */ ([['shift_jis', sjis], ['utf-8', (name) => Buffer.from(name)], ['macos', (name) => Buffer.from(name.normalize('NFD'))]])) {
    const sizes = names.map((_, i) => i + 1)
    const pages = await Promise.all(sizes.map((n) => sharp({ create: { width: 40 + n, height: 60, channels: 3, background: '#e8e0cc' } }).png().toBuffer()))
    // Put in backwards, so that the order is not the file's own.
    const path = await put(`星屑喫茶 第${how.length}巻.cbz`, unsaid(zipOf(names.map((name, i) => /** @type {[any, Buffer]} */ ([written(name), pages[i]])).reverse())))
    const volume = await openVolume(path, how)
    const widths = []
    for (let i = 0; i < volume.volume.pages; i++) widths.push((await volume.page(i)).width - 40)
    assert.deepEqual(widths, sizes, how)
    assert.deepEqual([volume.volume.series, volume.volume.number], ['星屑喫茶', how.length], how)
  }
})

test('an MP3 whose tag is in Shift_JIS says its names', async () => {
  const path = await put('old.mp3', oldTag({ TIT2: sjis('夜のソーダ水'), TPE1: sjis('星屑楽団'), TALB: sjis('Blue ガラス'), TRCK: Buffer.from('3') }))
  const { title, artist, album, number } = await readTags(path)
  assert.deepEqual([title, artist, album, number], ['夜のソーダ水', '星屑楽団', 'Blue ガラス', 3])

  // The oldest tag has room for 30 bytes, and cuts a letter in two.
  const cut = Buffer.concat([Buffer.from('TAG'), sjis('あいうえおかきくけこさしすせそ').subarray(0, 30), Buffer.concat([Buffer.from('A'), sjis('かきくけこさしすせそたちつてと')]).subarray(0, 30), Buffer.concat([sjis('星屑'), Buffer.alloc(30)]).subarray(0, 30), Buffer.alloc(35)])
  const last = await readTags(await put('v1.mp3', Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(413), cut])))
  assert.deepEqual([last.title, last.artist, last.album], ['あいうえおかきくけこさしすせそ', 'Aかきくけこさしすせそたちつて', '星屑'])
})

test('Latin and other tags stay as they are', async () => {
  const western = ['Canción', 'Hélène', 'Été à la mer', 'élan', 'Beyoncé', 'Ágætis byrjun', 'AÇÃO', 'ÄÖÜ', 'Ñandú', 'Motörhead', '¡Hola!', '«Où»', 'naïve café', 'Dvořák'.replace('ř', 'r')]
  for (const name of western) assert.equal((await readTags(await put('west.mp3', oldTag({ TIT2: Buffer.from(name, 'latin1') })))).title, name)
  // The curly apostrophe of Windows and the letter after it are a kanji in Shift_JIS. And so are some pairs of Russian letters.
  for (const bytes of [Buffer.from('Don\x92t Stop', 'latin1'), Buffer.from('\x93Live\x94', 'latin1'), Buffer.from([0xcc, 0xe0, 0xec, 0xe0]), Buffer.from([0xe8, 0xe9, 0xe8, 0xe9])]) {
    assert.equal((await readTags(await put('west.mp3', oldTag({ TIT2: bytes })))).title, bytes.toString('latin1'))
  }
})

test('a CUE sheet and the words of a song in Shift_JIS are read', () => {
  const sheet = parseCue(textOf(sjis('PERFORMER "星屑楽団"\r\nTITLE "ガラスの森"\r\nFILE "ガラスの森.flac" WAVE\r\n  TRACK 01 AUDIO\r\n    TITLE "夜のソーダ水"\r\n    INDEX 01 00:00:00\r\n')))
  assert.deepEqual([sheet.performer, sheet.title, sheet.files[0].name, sheet.files[0].tracks[0].title], ['星屑楽団', 'ガラスの森', 'ガラスの森.flac', '夜のソーダ水'])
  assert.equal(textOf(Buffer.from('Canci\xf3n', 'latin1')), 'Canción')
  assert.deepEqual(usltOf(Buffer.concat([Buffer.from('\0jpn\0', 'latin1'), sjis('夜の窓に\n星がひとつ')])), { text: '夜の窓に\n星がひとつ' })
})

test('a volume says its number as it is written in Japan', () => {
  for (const [name, series, number] of /** @type {const} */ ([
    ['星屑喫茶 第1巻', '星屑喫茶', 1], ['星屑喫茶 第１２巻', '星屑喫茶', 12], ['星屑喫茶第3巻', '星屑喫茶', 3], ['星屑喫茶 4巻', '星屑喫茶', 4], ['星屑喫茶　第05巻', '星屑喫茶', 5],
    ['星屑喫茶 第十二巻', '星屑喫茶', 12], ['星屑喫茶 第二十巻', '星屑喫茶', 20], ['星屑喫茶（６）', '星屑喫茶', 6], ['星屑喫茶07', '星屑喫茶', 7], ['星屑喫茶 第8話', '星屑喫茶', 8],
    ['星屑喫茶 第9巻 夜の窓', '星屑喫茶', 9], ['星屑喫茶 第10巻（紙の本から）', '星屑喫茶', 10], ['ガラスの森 第1巻'.normalize('NFD'), 'ガラスの森', 1],
    // None of these is a number of its volume.
    ['星屑喫茶 第1-3巻', '星屑喫茶 第1-3巻', null], ['星屑喫茶 全3巻', '星屑喫茶 全3巻', null], ['十二の月', '十二の月', null], ['星屑喫茶2020', '星屑喫茶2020', null], ['星屑喫茶（下）', '星屑喫茶（下）', null]
  ])) assert.deepEqual(namesOf(`/本/${name}.cbz`), { series, number }, name)
  assert.deepEqual(namesOf('/本/星屑喫茶/第2巻.cbz'), { series: '星屑喫茶', number: 2 })
})

test('a folder of manga named in Japanese is read from right to left', () => {
  for (const name of ['マンガ', '漫画', 'まんが', 'コミック', 'マンガ'.normalize('NFD')]) assert.equal(folderSays(`/${name}/星屑喫茶/1.cbz`), true, name)
  assert.equal(folderSays('/本/星屑喫茶/1.cbz'), null)
})

const named = (/** @type {string[]} */ names) => names.map((name, i) => ({ id: String(i), title: name, artist: name, year: null }))
test('first, middle and last go in that order, and each group says its row of kana', () => {
  const inOrder = (/** @type {string[]} */ names) => ordered(named(names), 'album').map((a) => a.title)
  for (const names of [['星屑 上', '星屑 中', '星屑 下'], ['星屑（上）', '星屑（下）'], ['星屑 上巻', '星屑 中巻', '星屑 下巻'], ['星屑 前編', '星屑 中編', '星屑 後編'], ['星屑 第2巻', '星屑 第１０巻']]) assert.deepEqual(inOrder([...names].reverse()), names)
  // What only ends with one of those letters is a word.
  assert.deepEqual(inOrder(['地下', '海上']).length, 2)
  const row = ordered(named(['星屑', 'かもめ', 'Zebra', 'ガラス', 'あおい', 'ｻｸﾗ', 'やまびこ', '愛の歌', 'Ａｂｃ']), 'album')
  assert.deepEqual(row.map((a) => a.title), ['Ａｂｃ', 'Zebra', 'あおい', 'かもめ', 'ガラス', 'ｻｸﾗ', 'やまびこ', '愛の歌', '星屑'])
  assert.deepEqual(groups(row, 'album').map((g) => g && 'letter' in g && g.letter), ['A', 'Z', 'あ', 'か', null, 'さ', 'や', '漢', null])
})

test('a name is found in either kana and either width, and カラス is not ガラス', () => {
  const index = searchIndex(['ガラスの森', 'カラスの森', 'ｶﾞﾗｽ', 'ＡＢＣ 第１夜', 'がらす'.normalize('NFD')].map((name, i) => ({ id: String(i), medium: /** @type {const} */ ('books'), names: [name] })))
  const found = (/** @type {string} */ what) => search(index, what).map(({ id }) => Number(id)).sort()
  for (const what of ['ガラス', 'がらす', 'ｶﾞﾗｽ', 'ガラス'.normalize('NFD')]) assert.deepEqual(found(what), [0, 2, 4], what)
  assert.deepEqual(found('カラス'), [1])
  assert.deepEqual(found('abc 1'), [3])
})

test('a book written downwards, laid here across, turns its pages to that side and keeps its readings', async () => {
  const book = (/** @type {string} */ language) => zipOf([
    ['mimetype', Buffer.from('application/epub+zip')],
    ['META-INF/container.xml', Buffer.from('<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf"/></rootfiles></container>')],
    ['c.opf', Buffer.from(`<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>夜の窓</dc:title><dc:language>${language}</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="s" href="s.css" media-type="text/css"/></manifest><spine page-progression-direction="rtl"><itemref idref="a"/></spine></package>`)],
    ['s.css', Buffer.from('html { writing-mode: vertical-rl; }')],
    ['a.xhtml', Buffer.from('<html xmlns="http://www.w3.org/1999/xhtml"><head><link rel="stylesheet" href="s.css"/></head><body><p><ruby>星屑<rt>ほしくず</rt></ruby>が降る。</p></body></html>')]
  ])
  const volume = await openVolume(await put('夜の窓.epub', book('ja')), 'down')
  assert.deepEqual([volume.mode, volume.volume.series, volume.volume.rtl], ['text', '夜の窓', false])
  assert.match((await volume.chapter?.(0))?.html ?? '', /<ruby>星屑<rt>ほしくず<\/rt><\/ruby>が降る。/)
  // Arabic does run that way.
  assert.equal((await openVolume(await put('other.epub', book('ar')), 'other')).volume.rtl, true)
})

test('a title with no spaces is cut in lines that do not begin with what cannot begin one', () => {
  const lines = (/** @type {string} */ title) => wrapped(title, (line) => [...line].length, 5)
  assert.deepEqual(lines('夜を歩くキャラバンの歌'), ['夜を歩く', 'キャラバン', 'の歌'])
  assert.deepEqual(lines('水色の窓辺、雨「二人の庭」の話'), ['水色の窓', '辺、雨「二', '人の庭」の', '話'])
  assert.deepEqual(lines('雨の降る「庭」の話'), ['雨の降る', '「庭」の話'], 'nor end in what opens')
  assert.deepEqual(lines('Supercalifragil'), ['Super', 'calif', 'ragil'])
})
