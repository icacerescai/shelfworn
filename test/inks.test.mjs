import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contrast } from '../src/art.js'
import { inksOf, LIT, recordHues, spineInks } from '../src/inks.js'

/** @typedef {[number, number, number]} Rgb */
/** A picture of these colours, each with its share of it. @param {[Rgb, number][]} parts */
const picture = (...parts) => parts.flatMap(([c, n]) => Array(n).fill([...c, 255]).flat())
/** The colour of a picture, or null for a grey one. @param {number[]} data */
const hueOf = (data) => { const { main } = recordHues(data); return main.chroma ? main : null }
const inks = (/** @type {Rgb} */ c) => inksOf(hueOf(picture([c, 100])))
/** Which of its three lights a colour has most and least of. @param {Rgb} c */
const order = (c) => [c.indexOf(Math.max(...c)), c.indexOf(Math.min(...c))]
const grey = (/** @type {Rgb} */ c) => Math.max(...c) - Math.min(...c) < 1.5

/** @type {Record<string, Rgb>} */
const COVERS = {
  'dark blue': [12, 24, 78], 'dark red': [84, 10, 14], yellow: [250, 214, 30], white: [255, 255, 255], black: [0, 0, 0], grey: [128, 128, 130], blue: [43, 109, 138], red: [214, 40, 40],
  green: [40, 120, 60], lime: [180, 255, 40], pink: [250, 130, 190], purple: [90, 30, 140], brown: [90, 60, 30], cream: [240, 225, 190], cyan: [0, 230, 240], 'pure blue': [0, 0, 255]
}

test('every ink reads on the paper of its record, whatever its colour, and also where the light falls most', () => {
  for (const [name, cover] of Object.entries(COVERS)) {
    const { paper, ink, on, soft } = inks(cover)
    const lit = /** @type {Rgb} */ (paper.map((v) => 255 * (1.055 * ((((v / 255 + 0.055) / 1.055) ** 2.4) * LIT) ** (1 / 2.4) - 0.055)))
    for (const [what, c, least] of /** @type {[string, Rgb, number][]} */ ([['songs', ink, 7], ['the one that plays', on, 10.5], ['numbers', soft, 4.5]])) assert.ok(contrast(c, lit) >= least, `${name}, ${what}: ${contrast(c, lit).toFixed(2)}`)
    assert.ok(contrast(on, ink) > 1.3 && contrast(ink, soft) > 1.3, `${name}: the three are told apart`)
    assert.ok(Math.max(...paper) < 48, `${name}: the paper is dark`)
  }
})

test('the inks have the hue of the record, and a grey one stays grey', () => {
  for (const name of ['dark blue', 'dark red', 'yellow', 'green', 'pure blue']) {
    const { ink, on } = inks(COVERS[name])
    assert.equal(order(ink)[0], order(COVERS[name])[0], `${name}: ${ink.map(Math.round)}`)
    assert.ok(Math.max(...ink) - Math.min(...ink) > 25 && !grey(on), `${name} is a colour still: ${ink.map(Math.round)}`)
  }
  for (const name of ['white', 'black', 'grey']) for (const c of Object.values(inks(COVERS[name]))) assert.ok(grey(c), `${name}: ${c}`)
})

test('the hue is that of most of the colour, and a speck of colour does not dye a grey record', () => {
  const near = (/** @type {Rgb} */ c, /** @type {number[]} */ data) => Math.abs((hueOf(data)?.hue ?? 9) - (hueOf(picture([c, 1]))?.hue ?? 0)) < 0.2
  assert.ok(near([200, 30, 30], picture([[10, 10, 10], 80], [[200, 30, 30], 15], [[40, 60, 200], 5])), 'red on black, with a little blue')
  assert.equal(hueOf(picture([[90, 90, 92], 995], [[200, 30, 30], 5])), null)
  assert.equal(hueOf([200, 30, 30, 0, 90, 90, 90, 255]), null, 'what is not there does not count')
})

test('the names on a spine read on every cover, its paper is dark and has the colour of the cover, and a grey cover stays grey', () => {
  for (const [name, cover] of Object.entries(COVERS)) {
    const { paper, title, artist } = spineInks(picture([cover, 100]))
    assert.ok(contrast(title, paper) >= 11.5 && contrast(artist, paper) >= 9, `${name}: ${contrast(title, paper).toFixed(1)} and ${contrast(artist, paper).toFixed(1)}`)
    assert.ok(contrast(paper, [255, 255, 255]) > 12, `${name}: the paper is dark`)
    if (['white', 'black', 'grey'].includes(name)) for (const c of [paper, title, artist]) assert.ok(grey(c), `${name}: ${c}`)
    else if (name !== 'cream' && name !== 'brown') assert.ok(Math.max(...paper) - Math.min(...paper) > 1.5 * (Math.max(...inks(cover).paper) - Math.min(...inks(cover).paper)), `${name}: more colour than the sheet has: ${paper.map(Math.round)}`)
  }
})

test('the artist is in the other colour of the cover, if it has one', () => {
  const blue = /** @type {Rgb} */ ([20, 60, 140]), yellow = /** @type {Rgb} */ ([240, 200, 40])
  assert.equal(order(spineInks(picture([blue, 85], [yellow, 15])).artist)[1], 2, 'yellow, on blue')
  assert.equal(order(spineInks(picture([blue, 85], [yellow, 15])).paper)[0], 2)
  assert.equal(order(spineInks(picture([blue, 100])).artist)[0], 2, 'blue, with nothing else')
})

test('the paper of a spine is of a colour that the cover has: not a brown from its cream, nor an olive if it has a red', () => {
  const cream = /** @type {Rgb} */ ([255, 244, 194]), green = /** @type {Rgb} */ ([44, 122, 75])
  assert.equal(order(spineInks(picture([cream, 70], [green, 30])).paper)[0], 1, 'green, though there is more cream')
  const { paper } = spineInks(picture([cream, 100]))
  assert.ok(Math.max(...paper) - Math.min(...paper) < 22, `cream with nothing else is nearly a grey: ${paper.map(Math.round)}`)
  const red = spineInks(picture([[246, 196, 69], 60], [[122, 46, 18], 25], [[240, 138, 36], 15])).paper
  assert.ok(red[0] > red[1] * 1.8, `the red of a yellow cover: ${red.map(Math.round)}`)
})

test('the sheet inside is of the colour of the spine beside it', () => {
  for (const parts of /** @type {[Rgb, number][][]} */ ([[[[255, 244, 194], 70], [[44, 122, 75], 30]], [[[246, 196, 69], 60], [[122, 46, 18], 25], [[240, 138, 36], 15]], [[[20, 60, 140], 85], [[240, 200, 40], 15]]])) {
    const data = picture(...parts)
    assert.deepEqual(order(inksOf(hueOf(data)).paper), order(spineInks(data).paper), JSON.stringify(parts))
  }
})
