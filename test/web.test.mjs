import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { isDrawn } from '../web/app/drawings.js'
import { ACTIONS, createFeedback, createSteps } from '../src/feedback.js'
import { standing } from '../web/app/frame.js'
import { NEEDS } from '../web/app/engine/framing.js'
import { VIEWS } from '../web/app/engine/views.js'
import { AIM, gainOf, USUAL, volumeFor } from '../web/app/loudness.js'
import { SAYS } from '../web/app/words.js'
import { HEADERS } from '../web/tools/serve.mjs'

const read = (/** @type {string} */ file) => readFile(new URL(`../web/${file}`, import.meta.url), 'utf8')
/** @type {{ title: string, artist: string, licence?: string, page?: string, tracks: { title: string, file?: string, source?: string, lufs?: number }[] }[]} */
const discs = JSON.parse(await read('data/discs.json'))
const support = JSON.parse(await read('data/support.json'))

test('every track that sounds has a free licence, the page that says so, and its place in the credits', async () => {
  const credits = await read('CREDITS.md')
  const licensed = new Set()
  for (const disc of discs.filter((d) => d.tracks.some((t) => t.source))) {
    assert.match(String(disc.licence), /^(CC0 1\.0|Public Domain Mark 1\.0)$/, disc.title)
    const line = credits.split('\n').find((l) => l.startsWith(`| ${disc.title} | ${disc.artist} |`))
    assert.ok(line && line.includes(String(disc.page)) && line.includes(String(disc.licence)), `${disc.title} is not in CREDITS.md`)
    for (const { title, file } of disc.tracks) {
      assert.ok(line.includes(title), `${title} is not in CREDITS.md`)
      licensed.add(file)
    }
  }
  for (const { file } of discs.flatMap((d) => d.tracks)) assert.ok(!file || licensed.has(file), `${file} comes from nowhere`)
})

test('every goal has its words, its drawing and its line on the disc, in the same order', async () => {
  const { today, next, further } = support.goals
  const ids = [...today, ...next, ...further]
  for (const id of ids) assert.ok(isDrawn(id), `${id} has no drawing`)
  for (const key of [...ids.map((id) => `goal_${id}`), ...[...today, ...next].map((id) => `goal_${id}_is`)]) for (const says of Object.values(SAYS)) assert.ok(key in says, key)
  const { tracks } = JSON.parse(await read('data/pages.json')).find((/** @type {{ id: string }} */ { id }) => id === 'support')
  assert.deepEqual(tracks.map((/** @type {{ title: string }} */ t) => t.title), ids.map((id) => /** @type {Record<string, string>} */ (SAYS.en)[`goal_${id}`]))
})

test('every way of laying them out says how wide a window it needs', () => {
  for (const { id } of VIEWS) assert.ok(NEEDS[id] > 0, id)
})

test('on a telephone the case goes up with the words, and its lid still reaches the bottom', () => {
  for (const [w, h] of [[393, 780], [320, 568], [430, 932]]) {
    const bottom = (/** @type {number} */ read) => {
      const { y, z } = standing(w, h, true, read)
      const own = Math.min(h, 2 * w)
      const middle = ((1 - y - 2 * 0.028 * (own / h) * z) * h) / 2
      return { middle, end: middle + (0.881 * own * z) / 2 }
    }
    assert.ok(Math.abs(bottom(0).middle - bottom(100).middle - 100) < 0.01, 'as far as the words')
    for (const read of [1, 200, 400, 2000]) assert.ok(bottom(read).end >= h, `${w}x${h}, ${read} read`)
  }
})

test('what is done is felt together with its sound, and not at all when silent or still', () => {
  let [time, heard, still] = [0, true, false]
  /** @type {number[]} */
  const felt = []
  const did = createFeedback({ play: () => heard, vibrate: (ms) => felt.push(ms), still: () => still, now: () => time })
  did('open')
  time += 40
  did('button')
  assert.deepEqual(felt, [ACTIONS.open.feel], 'two at once are one')
  time += 1000
  heard = false
  did('close')
  heard = still = true
  did('close')
  assert.equal(felt.length, 1, 'silent, or with less movement asked for')
  still = false
  did('close')
  assert.equal(felt.length, 2)
  assert.ok(Object.values(ACTIONS).every(({ feel }) => feel <= 20), 'a touch, not a buzz')
})

test('coming to another disc counts once it is there, and not for each that goes by', () => {
  let time = 0
  const steps = createSteps(() => time)
  const after = (/** @type {number} */ ms, /** @type {number} */ goal, busy = false) => {
    time += ms
    return steps(goal, busy)
  }
  assert.equal(after(0, 0), false, 'where it begins')
  assert.equal(after(1000, 1), true)
  assert.equal(after(1000, 1), false, 'the same one')
  assert.deepEqual([after(500, 1.4, true), after(16, 2, true), after(16, 3.7, true)], [false, false, false], 'under the finger')
  assert.equal(after(16, 4), true, 'let go')
  assert.deepEqual([after(1000, 5), after(60, 6), after(60, 7), after(60, 8)], [true, false, false, false], 'a wheel that does not stop')
})

test('no link but to an address', () => {
  for (const to of [support.sponsors, ...Object.values(support.links)]) assert.ok(to === null || to.startsWith('https://'), to)
})

test('download offers the Windows installer, the source link, the unsigned notice, and Android without a date', async () => {
  assert.equal(support.links.windows, 'https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Setup.exe')
  assert.equal(support.links.source, 'https://github.com/icacerescai/shelfworn')
  assert.equal(support.links.android, null)
  for (const [language, says] of Object.entries(SAYS)) {
    assert.doesNotMatch(`${says.download_title} ${says.download_why}`, /empty|vacía/i, language)
    assert.match(says.download_why, /Windows 10.*11.*64/i, language)
    assert.match(says.unsigned_note, /signed|firma/i, language)
    assert.match(says.on_the_way, /no date|sin fecha/i, language)
  }
  assert.match(SAYS.en.signing, /apply for code signing again later/i)
  assert.match(SAYS.es.signing, /volver a solicitar la firma/i)
  assert.doesNotMatch(`${SAYS.en.signing} ${SAYS.es.signing}`, /signpath|approv|aprue/i)
  const html = await read('index.html')
  assert.ok(html.includes('<div id="keys"></div>'), 'keys dialog holds grouped sections')
  assert.doesNotMatch(html, /tray is still empty/i)
})

test('the headers written down for the home server are the ones the checks run with', async () => {
  const readme = (await read('README.md')).toLowerCase()
  for (const [name, value] of Object.entries(HEADERS)) assert.ok(readme.includes(name) && readme.includes(value.toLowerCase()), name)
})

test('with the volume untouched every track is heard as loud as the others', () => {
  for (const { title, source, lufs } of discs.flatMap((d) => d.tracks)) {
    if (!source) continue
    assert.ok(typeof lufs === 'number', `${title} was not measured: node web/tools/music.mjs`)
    const heard = lufs + 20 * Math.log10(volumeFor(USUAL, gainOf(lufs)))
    assert.ok(Math.abs(heard - AIM) < 1, `${title}: ${heard}`)
  }
})

test('the volume goes from nothing to all there is, and never asks for more', () => {
  for (const gain of [-12, 0, 12]) {
    assert.equal(volumeFor(0, gain), 0)
    assert.ok(volumeFor(0.5, gain) < volumeFor(0.7, gain) && volumeFor(1, gain) <= 1, String(gain))
  }
})

test('the page of a lost address is in the letters of the site', async () => {
  const [lost, site] = await Promise.all([read('404.css'), read('app/site.css')])
  const face = /@font-face \{[^}]*\}/.exec(site)?.[0] ?? ''
  assert.ok(face.includes("'Schibsted Grotesk'") && lost.includes(face), 'the same face, from the same file')
  assert.match(/body \{[^}]*\}/.exec(lost)?.[0] ?? '', /font: [^;]*'Schibsted Grotesk'/)
})
