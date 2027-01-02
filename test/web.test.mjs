import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { isDrawn } from '../web/app/drawings.js'
import { ACTIONS, createFeedback, createSteps } from '../src/feedback.js'
import { standing } from '../web/app/frame.js'
import { frameIn, windowOn } from '../web/app/engine/layouts.js'
import { frameIn as appFrameIn, windowOn as appWindowOn } from '../src/layouts.js'
import { VIEWS } from '../web/app/engine/views.js'
import { WORDS } from '../web/app/engine/words.js'
import { AIM, gainOf, USUAL, volumeFor } from '../web/app/loudness.js'
import { versionIn } from '../web/app/pages.js'
import { hasNoApp } from '../web/app/system.js'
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
  const ids = /** @type {string[]} */ (support.goals.today)
  for (const id of ids) assert.ok(isDrawn(id), `${id} has no drawing`)
  for (const key of ids.flatMap((id) => [`goal_${id}`, `goal_${id}_is`])) for (const says of Object.values(SAYS)) assert.ok(key in says, key)
  const { tracks } = JSON.parse(await read('data/pages.json')).find((/** @type {{ id: string }} */ { id }) => id === 'support')
  assert.deepEqual(tracks.map((/** @type {{ title: string }} */ t) => t.title), ids.map((id) => /** @type {Record<string, string>} */ (SAYS.en)[`goal_${id}`]))
})

test('the site frames the collection by the app\'s rule, in every window', () => {
  assert.equal(windowOn, appWindowOn)
  const taken = { side: 16, top: 80, bottom: 80 }
  for (const view of VIEWS) for (const [w, h] of [[393, 727], [393, 851], [1366, 768]]) {
    assert.deepEqual(frameIn(view, w, h, taken, true), appFrameIn(view, w, h, taken, true), `${view.id} ${w}x${h}`)
  }
})

test('on a telephone the open page case stays whole inside the screen with its lid in view', () => {
  for (const [w, h] of [[320, 568], [360, 640], [393, 780], [393, 851], [430, 932]]) {
    const { y, z } = standing(w, h, true)
    const own = Math.min(h, 2 * w)
    const middle = ((1 - y - 2 * 0.028 * (own / h) * z) * h) / 2
    const lid = (0.881 * own * z) / 2
    const wide = 0.417 * own * z
    assert.ok(wide <= w, `${w}x${h}: case wider than screen (${wide.toFixed(1)} > ${w})`)
    assert.ok(middle >= 52, `${w}x${h}: spine above tabs (${middle.toFixed(1)})`)
    assert.ok(middle + lid <= h, `${w}x${h}: lid past bottom (${(middle + lid).toFixed(1)} > ${h})`)
    assert.ok(lid >= 260, `${w}x${h}: lid too short (${lid.toFixed(1)})`)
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

test('the help does not offer what this page cannot do: turning the disc by hand', () => {
  assert.match(WORDS.en.help_how, /pick a track/)
  assert.match(WORDS.es.help_how, /elige un tema/)
  assert.doesNotMatch(`${WORDS.en.help_how} ${WORDS.es.help_how}`, /by hand|con la mano/i)
})

test('download offers Windows and Android, each with what it needs and how it is installed, and the source', async () => {
  assert.equal(support.links.windows, 'https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Setup.exe')
  assert.equal(support.links.source, 'https://github.com/icacerescai/shelfworn')
  assert.match(support.links.android, /^https:\/\/github\.com\/icacerescai\/shelfworn\/releases\/(download\/v[\d.]+-android|latest\/download)\/Shelfworn-Android\.apk$/)
  for (const [language, says] of Object.entries(SAYS)) {
    assert.doesNotMatch(`${says.download_title} ${says.download_why}`, /empty|vacía/i, language)
    assert.match(says.download_title, /Windows\s(and|y|と)\sAndroid/, language)
    assert.doesNotMatch(JSON.stringify(says), /\d\.\d\.\d/, `${language}: a version written in the words gets old by itself`)
    assert.match(says.windows_needs, /10.*11.*64/, language)
    assert.match(says.android_needs, /^8 /, language)
    assert.match(says.android_note, /(allow|permite|許可)/i, language)
    assert.match(says.unsigned_note, /(More info.*Run anyway|Más información.*Ejecutar de todas formas|詳細情報.*実行)/, language)
  }
  assert.match(SAYS.en.signing, /apply for code signing again later/i)
  assert.match(SAYS.es.signing, /volver a solicitar la firma/i)
  assert.doesNotMatch(`${SAYS.en.signing} ${SAYS.es.signing}`, /signpath|approv|aprue/i)
  const html = await read('index.html')
  assert.doesNotMatch(html, /tray is still empty/i)
})

test('the version in the browser goes first where there is no app, and only there', () => {
  for (const agent of ['Macintosh; Intel Mac OS X 10_15_7', 'X11; Linux x86_64', 'iPhone; CPU iPhone OS 26_0 like Mac OS X', 'iPad; CPU OS 26_0 like Mac OS X']) assert.equal(hasNoApp(`Mozilla/5.0 (${agent})`), true, agent)
  for (const agent of ['Windows NT 10.0; Win64; x64', 'Linux; Android 10; K']) assert.equal(hasNoApp(`Mozilla/5.0 (${agent})`), false, agent)
  for (const [language, { elsewhere }] of Object.entries(SAYS)) assert.match(elsewhere, /Mac.*Linux.*iPhone.*iPad/, language)
})

test('the version said is the one of the address, and none when it is always the latest', () => {
  assert.equal(versionIn('https://github.com/icacerescai/shelfworn/releases/download/v0.2.1-android/Shelfworn-Android.apk'), '0.2.1')
  assert.equal(versionIn('https://github.com/icacerescai/shelfworn/releases/latest/download/Shelfworn-Android.apk'), '')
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

test('no language of the site lacks a text, and what is filled in is the same', () => {
  const holes = (/** @type {string} */ text) => (text.match(/\{\w+\}/g) ?? []).sort()
  for (const [language, says] of Object.entries(SAYS)) {
    assert.deepEqual(Object.keys(says), Object.keys(SAYS.en), language)
    for (const [key, text] of Object.entries(says)) {
      assert.ok(text.trim(), `${language} ${key}`)
      assert.deepEqual(holes(text), holes(/** @type {Record<string, string>} */ (SAYS.en)[key]), `${language} ${key}`)
    }
  }
})

test('the Japanese page says what is still in English, and promises no reading downwards', () => {
  const { ja } = SAYS
  for (const key of /** @type {const} */ (['privacy', 'credits', 'read', 'see_releases', 'signing', 'discord', 'github', 'free_star', 'free_fault'])) assert.match(ja[key], /\(英語\)/, key)
  for (const text of [ja.goal_books_is, ja.own_files]) assert.match(text, /縦書きの本は、今のところ横書きで表示します/)
  assert.doesNotMatch(JSON.stringify(ja), /自炊|リッピング|スキャン|コピーして/)
})

test('the entrance line and share text are distinct in both languages', () => {
  assert.equal(SAYS.en.enter_what, 'Your music, comics and books, back on a shelf.')
  assert.equal(SAYS.es.enter_what, 'Tu música, tus cómics y tus libros, de vuelta en un estante.')
  assert.equal(SAYS.en.share_text, 'Your music, comics and books, on a 3D shelf.')
  assert.equal(SAYS.es.share_text, 'Tu música, tus cómics y tus libros, en un estante 3D.')
})

test('the page of a lost address is in the letters of the site', async () => {
  const [lost, site] = await Promise.all([read('404.css'), read('app/site.css')])
  const face = /@font-face \{[^}]*\}/.exec(site)?.[0] ?? ''
  assert.ok(face.includes("'Schibsted Grotesk'") && lost.includes(face), 'the same face, from the same file')
  assert.match(/body \{[^}]*\}/.exec(lost)?.[0] ?? '', /font: [^;]*'Schibsted Grotesk'/)
})
