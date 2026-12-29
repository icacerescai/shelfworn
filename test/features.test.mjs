// docs/features.md protects what there is: a function of the code with no row fails here, and so does a row with a key, a
// button, a name or a format that the code no longer has. Whoever takes a function away on purpose takes its row away too.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { GESTURES } from '../src/gestures.js'
import { WORDS as READS } from '../src/reader/words.js'
import { SECTIONS, rowsOf } from '../src/settings-list.js'
import { VIEWS } from '../src/views/index.js'
import { WORDS } from '../src/words.js'
import { OWN } from '../android/web/words.js'
import { PLAYS } from '../server/library/same.mjs'

const at = (/** @type {string} */ path) => new URL(`../${path}`, import.meta.url)
const read = (/** @type {string} */ path) => readFileSync(at(path), 'utf8').replaceAll('\r', '')
/** Every first group of it. @param {string} text @param {RegExp} what */
const all = (text, what) => [...text.matchAll(what)].map((m) => m[1] ?? m[2])
/** What is between two marks of a file: without them, whoever moved it has to say here where it is now. @param {string} path @param {string} from @param {string} to */
const piece = (path, from, to) => {
  const text = read(path)
  const start = text.indexOf(from)
  const end = text.indexOf(to, start + from.length)
  assert.ok(start >= 0 && end > start, `${path} has '${from}'`)
  return text.slice(start + from.length, end)
}

/** Each function: its section, its name, how it is used, Windows, portable, Android, website, and its check. */
const page = read('docs/features.md')
const [tables, ends] = page.split('\n## How many\n')
const rows = tables.split('\n## ').slice(1).flatMap((part) => part.split('\n').filter((line) => /^\| (?!Function|---)/.test(line)).map((line) => [part.split('\n')[0], ...line.slice(2, -2).split(' | ')]))
const nameOf = (/** @type {string[]} */ row) => row[1].replace(/\.? ?\*\*New\*\*.*$/, '')
const reading = rows.filter(([part]) => part === 'Read')
const shelf = rows.filter(([part]) => part !== 'Read')

/** Both ways. @param {string} what @param {Iterable<string>} code @param {Iterable<string>} doc */
function same(what, code, doc) {
  const [has, says] = [new Set(code), new Set(doc)]
  assert.ok(has.size, `${what}: found in the code`)
  assert.deepEqual([...has].filter((one) => !says.has(one)), [], `${what}: in the code, and in no row of docs/features.md`)
  assert.deepEqual([...says].filter((one) => !has.has(one)), [], `${what}: in docs/features.md, and no longer in the code`)
}

const SHOWN = /** @type {Record<string, string>} */ ({
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ' ': 'Space', Escape: 'Esc', PageUp: 'PgUp', PageDown: 'PgDn', '-': '−',
  MediaPlayPause: 'Play/Pause', MediaTrackNext: 'Next track', MediaTrackPrevious: 'Previous track'
})
const shown = (/** @type {string} */ key) => key.split(/(?<=^Shift|^Ctrl) /).map((one) => SHOWN[one] ?? (one.length === 1 ? one.toUpperCase() : one)).join(' ')
const KEY = /^(?:.|[A-Z][a-z]+|Pg(?:Up|Dn)|(?:Shift|Ctrl) .+|\d – \d|Play\/Pause|(?:Next|Previous) track)$/
/** The keys of a row, one by one: `1 – 6` are six, and `Shift ← →` two. @param {string[]} row */
const keysOf = (row) => all(row[2], /`([^`]+)`/g).filter((one) => KEY.test(one) && one !== 'Shift' && one !== 'Ctrl').flatMap((one) => {
  const [, first, last] = /^(\d) – (\d)$/.exec(one) ?? []
  if (first) return Array.from({ length: Number(last) - Number(first) + 1 }, (_, i) => String(Number(first) + i))
  const [, held, arrows] = /^(Shift|Ctrl) (.+)$/.exec(one) ?? []
  return held ? arrows.split(' ').map((arrow) => `${held} ${arrow}`) : [one]
})

const BUTTONS = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'View', 'Options', 'L3', 'R3', 'D-pad', 'D-pad', 'D-pad', 'D-pad']
const buttonsOf = (/** @type {string[]} */ row) => all(row[2], /([✕○□△]|\b[LR][123]\b|\bView\b|\bOptions\b|D-pad)/g)
const pressed = (/** @type {string} */ text) => all(text, /(?:hit\(|buttons\[)(\d+)/g).map((i) => BUTTONS[Number(i)])

const words = /** @type {Record<string, string>} */ (/** @type {unknown} */ (WORDS.en))
const settings = SECTIONS.flatMap(rowsOf).flatMap((row) => {
  if (row.kind === 'own' || row.kind === 'text') return []
  const name = row.name(/** @type {any} */ ({ words, pad: '', now: { language: 'en', media: ['music', 'comics', 'books'], unopened: 2 } }))
  return [name.replace(/^\d+ f/, 'F')]
})
const gestures = GESTURES.map(([gesture]) => words[gesture])
const menu = [
  ...all(read('src/menu.js'), /button\('(\w+)'|dataset\.act = '(\w+)'/g).flatMap((act) => /** @type {Record<string, string[]>} */ ({ play: [words.play], surprise: [words.surprise_all], move: [words.move_to_books, words.move_to_comics] })[act] ?? [words[`menu_${act}`]]),
  ...all(read('src/menu.js'), /words\.(menu_order|menu_shuffle|views|settings|menu)\b/g).map((key) => words[key])
]
const italics = (/** @type {string[]} */ row) => all(row[2], /(?<!\*)\*([^*]+)\*(?!\*)/g)

const keyMap = piece('src/main.js', '\nconst KEY = {', '\n}\n')
const shelfKeys = [
  ...all(keyMap, /^ {2}(?:'([^']+)'|(\w+)): \{/gm).map(shown),
  ...(keyMap.includes('VIEWS.map') ? VIEWS.map((_, i) => String(i + 1)) : []),
  ...(read('src/main.js').includes("e.key === 'Tab'") ? ['Tab'] : [])
]
const readerKeys = [
  ...all(piece('src/reader/reader.js', '\n  const keys = ', '\n  })'), /(?:'([^']+)'|\b(\w+)): (?:\(\) =>|back|nearer)/g),
  ...all(read('src/reader/text-reader.js'), /e\.key === '([^']+)'/g)
].filter((key) => !key.endsWith('Back')).map(shown) // those are the Back of a telephone and of a remote

/** What each file's ending is, of the music. */
const codecs = [...piece('server/library/tags.mjs', '\nconst CODECS = {', '\n}').matchAll(/(\w+): '([^']+)'/g)].map(([, ending, codec]) => ({ ending: `.${ending}`, codec }))
const formats = read('server/library/comics/formats.mjs')
const opens = all(formats, /extensions: \[([^\]]*)\]/g).flatMap((list) => all(list, /'([^']+)'/g))
const known = all(piece('server/library/comics/formats.mjs', 'const KNOWN_OTHER = new Set([', '])'), /'([^']+)'/g).filter((ending) => !opens.includes(ending))
const endingsOf = (/** @type {string[]} */ row) => (row[0] === 'Sources' ? all(row[2], /`(\.\w+)`/g) : [])

test('the keys, both ways', () => {
  same('keys', shelfKeys, shelf.flatMap(keysOf))
  same('keys of the readers', readerKeys, reading.flatMap(keysOf))
})

test('the buttons of the gamepad, both ways', () => {
  same('gamepad', pressed(piece('src/menu.js', 'function pollGamepad', 'watchControllers(')), shelf.flatMap(buttonsOf))
  const reader = piece('src/reader/reader.js', 'const unwatch = watchControllers(', 'let thumb')
  same('gamepad of the reader', [...pressed(reader), ...(reader.includes('repeater.read(') ? ['D-pad'] : [])], reading.flatMap(buttonsOf))
})

test('the views, and what the menu, Settings and the gestures have, both ways', () => {
  const views = rows.map(nameOf).find((name) => /^See the shelf in \w+ views: /.test(name)) ?? ''
  same('views', VIEWS.map(({ id }) => words[id]), views.replace(/^.*: /, '').split(/, | and /))
  const named = rows.flatMap(italics)
  const code = [...settings, ...menu, ...gestures]
  assert.ok(settings.length > 25 && menu.length > 15 && code.every(Boolean), 'they are found in the code')
  // A row may name something else of the page, as a button of a panel, while something that is not a text still asks for it.
  const files = ['src', 'src/reader', 'android/web', 'web/app'].flatMap((folder) => readdirSync(at(folder)).filter((file) => file.endsWith('.js') && file !== 'words.js').map((file) => read(`${folder}/${file}`))).join('\n')
  const texts = [WORDS.en, OWN.en, READS.en].flatMap((some) => Object.entries(some))
  const asked = named.filter((name) => files.includes(`'${name}'`) || texts.some(([key, text]) => text === name && new RegExp(`\\b${key}\\b`).test(files)))
  same('names', [...code, ...asked], named)
})

test('the formats, both ways', () => {
  same('formats', [...codecs.map(({ ending }) => ending), ...opens, ...known], rows.flatMap(endingsOf))
  // A protected .m4p is AAC, which plays, and still does not.
  const silent = codecs.filter(({ ending, codec }) => ending === '.m4p' || !PLAYS.has(codec)).map(({ ending }) => ending)
  same('formats that are only shown', silent, rows.filter((row) => nameOf(row).includes('shown and not played')).flatMap(endingsOf))
  same('formats that are only named', known, rows.filter((row) => nameOf(row).includes('named and not opened')).flatMap(endingsOf))
})

test('every cell answers, every check that is named is there, and the end of the page is that of its rows', () => {
  const ANSWERS = ['yes', 'different', 'no, on purpose', 'no, missing', 'not settled']
  const answer = (/** @type {string} */ cell) => ANSWERS.find((one) => (one === 'yes' ? cell === one : cell.startsWith(`${one}: `)))
  const kotlin = ['test', 'androidTest'].flatMap((kind) => readdirSync(at(`android/app/src/${kind}/java/dev/shelfworn/android/`)))
  assert.equal(new Set(rows.map(nameOf)).size, rows.length, 'no function is twice')
  for (const row of rows) {
    assert.equal(row.length, 8, row[1])
    for (const cell of row.slice(3, 7)) assert.ok(answer(cell), `${row[1]}: ${cell}`)
    const checks = all(row[7], /`([^`]+)`/g)
    assert.ok(checks.length || row[7] === 'by hand', `${row[1]}: a check, or by hand`)
    for (const check of checks) {
      const there = /\.(mjs|ps1)$/.test(check) ? existsSync(at(`tools/${check}`)) || existsSync(at(check)) : existsSync(at(`test/${check}.test.mjs`)) || kotlin.includes(`${check}.kt`)
      assert.ok(there, `${row[1]}: there is no ${check}`)
    }
  }
  assert.ok(ends.includes(`\n${rows.length} functions, `), `there are ${rows.length} functions`)
  for (const one of ANSWERS) {
    const line = `| ${one} | ${[3, 4, 5, 6].map((i) => rows.filter((row) => answer(row[i]) === one).length).join(' | ')} |`
    assert.ok(ends.includes(line), `the count is ${line}`)
  }
  const missing = rows.filter((row) => row.slice(3, 7).some((cell) => answer(cell) === 'no, missing')).map(nameOf)
  assert.deepEqual(all(ends.split('\n## Missing')[1].split('\n## ')[0], /^- \*\*(.+?)\*\*/gm), missing, 'what is missing')
  const unchecked = rows.filter((row) => !row[7].replace(/`[^`]+` \(by hand\)/g, '').includes('`')).map(nameOf)
  assert.deepEqual(all(ends.split('\n## With no check')[1].split('\n## ')[0], /^- (.+)\.$/gm), unchecked, 'what has no check')
  const alone = rows.filter((row) => ![keysOf, buttonsOf, italics, endingsOf].some((has) => has(row).length) && !/^See the shelf in \w+ views: /.test(row[1])).map(nameOf)
  assert.deepEqual(all(ends.split('\n## Only a person can confirm')[1].split('\n## ')[0], /^- (.+)\.$/gm), alone, 'the rows with nothing that is read here')
})
