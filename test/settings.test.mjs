import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { SECTIONS, rowsOf, settingsShown } from '../src/settings-list.js'
import { WORDS } from '../src/words.js'
import { CHOICES, KEYS, PRESETS } from '../src/video.js'

/** Everything there is to change or read, and where Settings has it: what the menu of 0.5.1 had, and what came later. */
const THERE = {
  general: ['language', 'unopened', 'left', 'folders', 'forgetUses'],
  appearance: ['look_theme', 'skin', 'worn', 'wornLevel', 'full', 'awake', 'shelfRows', 'guides', 'zoomViews', 'preset', 'fine', ...KEYS],
  sound: ['touches', 'opening', 'touchLevel', 'vibration'],
  reading: ['side', 'light', 'sound', 'textSize', 'font', 'margin', 'theme'],
  controls: ['tutorial', 'how', 'pad', 'gestures', 'keys'],
  updates: ['updates'],
  support: ['support'],
  about: ['version', 'credit', 'usage', 'usageSent', 'usage_what', 'usage_once', 'usage_with', 'usage_never', 'sent', 'discord', 'github', 'privacy', 'report']
}

/** A PC with music, comics and books, as the page tells it. @returns {any} */
const now = () => ({
  playing: false, sounds: '', place: null, seeks: true, level: 0.8, muted: false,
  video: { preset: 'auto', values: PRESETS.high, picked: 'high', shape: true },
  zoom: 1, canZoomOut: true, canZoomIn: true, zoomed: true, full: false, canFill: true, order: 'artist', guides: false, touches: true, opening: true, touchLevel: 0.7, vibration: 0.5, lyrics: null,
  folders: true, comics: true, medium: 'music', collection: 'music', media: ['all', 'music', 'comics', 'books'], tastes: { light: 0.35, sound: 0.6 },
  text: { size: 19, margin: 'medium', leading: 1.62, font: 'serif', theme: 'warm' }, worn: { on: true, level: 0.5 }, reports: true, guide: true, language: 'en', unopened: 3
})
/** A page that writes down what it is asked for. */
function pretend(state = now()) {
  /** @type {any[]} */
  const asked = []
  const note = (/** @type {string} */ name) => (/** @type {any[]} */ ...with_) => void asked.push([name, ...with_])
  const act = new Proxy({}, { get: (_, name) => note(`act.${String(name)}`) })
  const page = /** @type {any} */ ({ act, usage: { on: () => false, turn: note('usage'), last: () => [] }, side: note('side'), now: () => state, video: { choose: note('preset'), set: note('video') }, skin: note('skin'), wear: note('wear'), shelfRows: note('shelfRows'), taste: note('taste'), text: note('text'), paper: note('paper'), touchVolume: note('touchVolume'), vibration: note('vibration'), zoomViews: note('zoomViews'), openingSound: note('openingSound'), awake: note('awake'), speak: note('speak'), looks: { look_theme: { now: () => 'dark', set: note('theme') } } })
  return { page, asked, at: (/** @type {'en' | 'es' | 'ja'} */ language = 'en') => ({ now: { ...state, language }, words: WORDS[language], page, pad: true, updates: true, fingers: true, keyboard: true }) }
}
const row = (/** @type {string} */ id) => {
  const found = SECTIONS.flatMap(rowsOf).find((r) => r.id === id)
  assert.ok(found, `there is a row for ${id}`)
  return /** @type {any} */ (found)
}

test('every setting is in Settings once, in its section', () => {
  assert.deepEqual(Object.fromEntries(SECTIONS.map((s) => [s.id, rowsOf(s).map((r) => r.id)])), THERE)
})

test('with everything there, every row is seen, and has its words in every language', () => {
  for (const language of /** @type {const} */ (['en', 'es', 'ja'])) {
    const at = pretend().at(language)
    assert.deepEqual(settingsShown(at).map((s) => s.id), Object.keys(THERE))
    for (const section of SECTIONS) {
      assert.ok(at.words[/** @type {'set_general'} */ (`set_${section.id}`)]?.trim(), section.id)
      for (const r of /** @type {any[]} */ (rowsOf(section))) {
        const mouse = r.id === 'how' ? { ...at, fingers: false } : at // the gestures say it with fingers
        assert.ok(!r.shown || r.shown(mouse), `${r.id} is seen`)
        if (r.kind === 'own') continue
        assert.ok(r.name(at)?.trim(), `${r.id} is named in ${language}`)
        if (r.hint) assert.equal(typeof r.hint(at), 'string', r.id)
        for (const option of r.options ?? []) assert.ok(r.says(at, option)?.trim(), `${r.id} ${option} is named in ${language}`)
      }
    }
  }
})

test('a section with nothing real in it does not appear', () => {
  const ids = (/** @type {any} */ change, /** @type {any} */ more = {}) => settingsShown({ ...pretend({ ...now(), ...change }).at(), ...more }).map((s) => s.id)
  assert.ok(!ids({ media: ['music'] }).includes('reading'), 'without comics nor books there is no reading')
  assert.ok(ids({ media: ['comics'] }).includes('reading'))
  assert.ok(!ids({}, { updates: false }).includes('updates'), 'where nobody brings new versions, there are no updates')
  const seen = (/** @type {any} */ change, /** @type {string} */ id) => !row(id).shown || row(id).shown(pretend({ ...now(), ...change }).at())
  assert.equal(seen({ media: ['comics'] }, 'font'), false, 'the letters are those of a book')
  assert.equal(seen({ media: ['comics'] }, 'skin'), false, 'and the case is that of a disc')
  assert.equal(seen({ media: ['music'] }, 'folders'), true, 'the first comic can be added')
  assert.equal(seen({ unopened: 0 }, 'unopened'), false)
  assert.equal(seen({ vibration: undefined }, 'vibration'), false, 'where nothing vibrates, there is nothing to choose')
  assert.equal(seen({ vibration: 0, touches: false }, 'vibration'), true, 'off it is still there, and the sounds are apart')
  for (const [fingers, keyboard] of [[true, false], [true, true], [false, true]]) {
    const at = { ...pretend().at(), fingers, keyboard }
    assert.deepEqual([row('gestures').shown(at), row('keys').shown(at)], [fingers, keyboard], 'a telephone lists what the fingers do, and keys only with a keyboard')
  }
  for (const id of ['look_theme', 'opening', 'awake', 'usage', 'usageSent']) assert.equal(row(id).shown({ ...pretend().at(), page: {} }), false, 'the website has an opening of its own, a page without themes offers none, and only Android keeps a screen on')
  assert.equal(seen({ reports: false }, 'report'), false)
  assert.equal(seen({ guide: false }, 'tutorial'), false)
  assert.equal(seen({ canFill: false }, 'full'), false)
  assert.equal(seen({ video: { ...now().video, shape: false } }, 'scale'), false, 'a page from outside keeps its size')
})

test('each row says how it is, and asks the page for the change', () => {
  const { page, asked, at } = pretend()
  const last = () => asked.at(-1)
  /** @type {[string, any, any, any[]][]} */
  const all = [
    ['language', 'es', 'en', ['speak', 'es']],
    ['look_theme', 'light', 'dark', ['theme', 'light']],
    ['skin', 'translucent', undefined, ['skin', 'translucent']],
    ['worn', false, true, ['wear', { on: false, level: 0.5 }]],
    ['wornLevel', 1, 0.5, ['wear', { on: true, level: 1 }]],
    ['full', true, false, ['act.full']],
    ['shelfRows', '2', '1', ['shelfRows', 2]],
    ['guides', true, false, ['act.guides']],
    ['preset', 'low', 'auto', ['preset', 'low']],
    ['usage', true, false, ['usage', true]],
    ['touches', false, true, ['act.touches']],
    ['opening', false, true, ['openingSound', false]],
    ['touchLevel', 0.2, 0.7, ['touchVolume', 0.2]],
    ['vibration', 0.9, 0.5, ['vibration', 0.9]],
    ['zoomViews', true, false, ['zoomViews', true]],
    ['light', 0.1, 0.35, ['taste', 'light', 0.1]],
    ['sound', 0, 0.6, ['taste', 'sound', 0]],
    ['side', 'rtl', 'auto', ['side', 'rtl']],
    ['font', 'sans', 'serif', ['text', { font: 'sans' }]],
    ['margin', 'wide', 'medium', ['text', { margin: 'wide' }]],
    ['theme', 'dark', 'warm', ['text', { theme: 'dark' }]]
  ]
  for (const [id, to, is, asks] of all) {
    if (is !== undefined) assert.equal(row(id).value(at()), is, `${id} is`)
    row(id).set(at(), to)
    assert.deepEqual(last(), asks, id)
  }
  for (const key of KEYS) {
    assert.equal(row(key).value(at()), String(PRESETS.high[key]), key)
    row(key).set(at(), String(CHOICES[key][0]))
    assert.deepEqual(last(), ['video', key, CHOICES[key][0]], `${key} keeps its type`)
  }
  for (const [id, act] of [['folders', 'act.folders'], ['tutorial', 'act.tutorial'], ['report', 'act.report']]) {
    row(id).act(at())
    assert.equal(last()[0], act)
  }
  row('textSize').more(at())
  assert.deepEqual(last(), ['text', { size: 21 }])
  row('textSize').less(at())
  assert.deepEqual(last(), ['text', { size: 17 }])
  assert.deepEqual([page.now().text.size, row('textSize').says(at())], [19, '19 px'])
})

test('the files that could not be opened have a page of their own, and the folders are another', () => {
  const [unopened, folders] = [row('unopened'), row('folders')]
  assert.equal(unopened.kind, 'page', 'it is seen here, and nothing else is opened')
  assert.deepEqual(unopened.rows.map((/** @type {any} */ r) => r.id), ['left'], 'there is only what they are and why')
  assert.equal(folders.kind, 'held')
  assert.equal(unopened.name(pretend({ ...now(), unopened: 1 }).at()), '1 file could not be opened')
})

test('there is no background to choose, and who had the room has the plain one', () => {
  assert.equal(SECTIONS.flatMap(rowsOf).some((r) => /background/.test(r.id)), false)
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  assert.doesNotMatch(main, /remember\('background'/, 'what was kept is not read')
})

test('the letters of a book stay between their two ends', () => {
  const ends = (/** @type {number} */ size) => {
    const { at } = pretend({ ...now(), text: { ...now().text, size } })
    return [row('textSize').canLess(at()), row('textSize').canMore(at())]
  }
  assert.deepEqual([ends(14), ends(19), ends(30)], [[false, true], [true, true], [true, false]])
})

test('what is off is still there, and waits', () => {
  const { at } = pretend({ ...now(), touches: false, worn: { on: false, level: 0.5 } })
  assert.equal(row('touchLevel').off(at()), true)
  assert.equal(row('opening').off(at()), true, 'with all of them off there is nothing to say of one')
  assert.equal(row('wornLevel').off(at()), true)
  const { at: on } = pretend()
  assert.equal(row('touchLevel').off(on()) || row('opening').off(on()) || row('wornLevel').off(on()), false)
})

test('what is kept has the names it had in 0.5.1', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')
  const skin = readFileSync(new URL('../src/skin.js', import.meta.url), 'utf8')
  for (const name of ['language', 'worn', 'video', 'touches', 'touch-volume', 'guides', 'unopened-told', 'lyrics']) assert.ok(main.includes(`remember('${name}'`), name)
  assert.match(skin, /'skin'/)
  for (const name of ['tastes', 'text-tastes']) assert.ok(main.includes(`createTaste(readerKeep, '${name}'`), name)
})
