// docs/features.md has a row for everything the page can set, answer to and show, and its counts are those of its rows.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { GESTURES } from '../src/gestures.js'
import { SECTIONS, rowsOf } from '../src/settings-list.js'
import { VIEWS } from '../src/views/index.js'
import { KEYS, WORDS } from '../src/words.js'

const at = (/** @type {string} */ path) => new URL(`../${path}`, import.meta.url)
const page = readFileSync(at('docs/features.md'), 'utf8').replaceAll('\r', '')
const [tables, ends] = page.split('\n## How many\n')
/** Each function: its name, how it is used, Windows, portable, Android, website, and its check. */
const rows = tables.split('\n').filter((line) => line.startsWith('| ') && !/^\| (Function|---)/.test(line)).map((line) => line.slice(2, -2).split(' | '))
/** What the rows say, without their checks. */
const said = rows.map((row) => row.slice(0, 2).join(' ')).join('\n')
const ANSWERS = ['yes', 'different', 'no, on purpose', 'no, missing', 'not settled']
const answer = (/** @type {string} */ cell) => ANSWERS.find((one) => (one === 'yes' ? cell === one : cell.startsWith(`${one}: `)))

test('every setting, key, view and gesture has a row in docs/features.md', () => {
  const words = /** @type {Record<string, string>} */ (/** @type {unknown} */ (WORDS.en))
  const now = /** @type {any} */ ({ words, pad: '', now: { language: 'en', media: ['music', 'comics', 'books'], unopened: 2 } })
  const settings = SECTIONS.flatMap(rowsOf).flatMap((row) => (row.kind === 'own' || row.kind === 'text' ? [] : [row.name(now).replace(/^\d+ f/, 'F')]))
  assert.ok(settings.length > 25)
  assert.deepEqual(settings.filter((name) => !said.includes(`*${name}*`)), [], 'settings')
  assert.deepEqual(KEYS.flatMap(([keys]) => keys).filter((key) => !said.includes(`\`${key}\``)), [], 'keys')
  assert.deepEqual(VIEWS.map(({ id }) => words[id]).filter((name) => !said.includes(name)), [], 'views')
  assert.deepEqual(GESTURES.map(([gesture]) => words[gesture]).filter((name) => !said.includes(`*${name}*`)), [], 'gestures')
})

test('every cell of docs/features.md answers, every check it names is there, and it is counted right', () => {
  const names = new Set()
  for (const row of rows) {
    assert.equal(row.length, 7, row[0])
    assert.ok(!names.has(row[0]), `twice: ${row[0]}`)
    names.add(row[0])
    for (const cell of row.slice(2, 6)) assert.ok(answer(cell), `${row[0]}: ${cell}`)
    if (row[6] === 'by hand') continue
    const kotlin = ['test', 'androidTest'].flatMap((kind) => readdirSync(at(`android/app/src/${kind}/java/dev/shelfworn/android/`)))
    const checks = [...row[6].matchAll(/`([^`]+)`/g)].map(([, check]) => check)
    assert.ok(checks.length, `${row[0]}: no check and not by hand`)
    for (const check of checks) {
      const there = /\.(mjs|ps1)$/.test(check) ? existsSync(at(`tools/${check}`)) || existsSync(at(check)) : existsSync(at(`test/${check}.test.mjs`)) || kotlin.includes(`${check}.kt`)
      assert.ok(there, `${row[0]}: there is no ${check}`)
    }
  }
  assert.ok(ends.includes(`${rows.length} functions, `), `there are ${rows.length} functions`)
  for (const one of ANSWERS) {
    const line = `| ${one} | ${[2, 3, 4, 5].map((i) => rows.filter((row) => answer(row[i]) === one).length).join(' | ')} |`
    assert.ok(ends.includes(line), `the count is ${line}`)
  }
})
