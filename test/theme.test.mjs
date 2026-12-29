import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { FAINT, INK, CREAM, isLight, lit, onTheme, PANEL, setTheme, systemSays, themed, themeFrom } from '../src/theme.js'

test('it is dark for who never chose, and for what is not known', () => {
  for (const said of [null, undefined, '', 'Light', 'auto']) assert.equal(themeFrom(said), 'dark')
  for (const said of ['system', 'light', 'dark']) assert.equal(themeFrom(said), said)
  assert.equal(isLight(), false)
})

test('who draws is told once for each change, and a program is as it was when it is dark again', () => {
  /** @type {boolean[]} */
  const told = []
  const stop = onTheme((light) => told.push(light))
  /** @type {(() => void) | undefined} */
  let thrown
  const material = themed(/** @type {any} */ ({ defines: { WORN: 1 }, fragmentShader: '#ifdef LIGHT', addEventListener: (/** @type {string} */ _, /** @type {() => void} */ f) => (thrown = f) }))
  assert.deepEqual(material.defines, { WORN: 1 })
  setTheme('light')
  setTheme('light')
  assert.deepEqual(material.defines, { WORN: 1, LIGHT: 1 })
  setTheme('dark')
  assert.deepEqual(material.defines, { WORN: 1 })
  thrown?.()
  setTheme('light')
  assert.deepEqual(material.defines, { WORN: 1 }, 'one that was thrown away is let go')
  stop()
  setTheme('dark')
  assert.deepEqual(told, [true, false, true])
})

test('what the telephone says of itself counts for who follows it, and for nobody else', () => {
  systemSays(false)
  assert.equal(isLight(), false, 'dark was chosen')
  setTheme('system')
  assert.equal(isLight(), true)
  systemSays(true)
  assert.equal(isLight(), false)
  setTheme('light')
  systemSays(true)
  assert.equal(isLight(), true)
  setTheme('dark')
})

test('cream comes out of the last pass as it is written', async () => {
  // The roll-off is the finish pass's own: were it to change there, this would tell.
  const shaders = await readFile(new URL('../src/shaders.js', import.meta.url), 'utf8')
  assert.match(shaders, /0\.75 \+ 0\.25 \*/)
  const page = (/** @type {number} */ v) => 1.055 * (v > 0.75 ? 0.75 + 0.25 * (1 - Math.exp(-(v - 0.75) * 2.2)) : v) ** (1 / 2.4) - 0.055
  const [r, g, b] = lit(CREAM).map((v) => Math.round(page(v) * 255))
  assert.deepEqual([r, g, b], [230, 214, 171])
})

test('both inks read on the cream and on the panels', () => {
  const bright = (/** @type {string} */ css) => [0.2126, 0.7152, 0.0722].reduce((sum, part, i) => {
    const v = parseInt(css.slice(1 + i * 2, 3 + i * 2), 16) / 255
    return sum + part * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  }, 0)
  for (const ink of [INK, FAINT]) for (const ground of [CREAM, PANEL]) assert.ok((bright(ground) + 0.05) / (bright(ink) + 0.05) >= 4.5, `${ink} on ${ground}`)
})

/** The styles of the app, as one rule holds for all of them: docs/look.md. The book's own paper has its colours and its corners, and is not of the page. @param {string} file */
async function styleOf(file) {
  const css = (await readFile(new URL(`../${file}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
  if (!file.endsWith('text-reader.css')) return css
  const [from, to] = ['.text-reader-stage {', '/* Round paper that is dark'].map((mark) => css.indexOf(mark))
  assert.ok(from > 0 && to > from, 'where the paper of a book begins and ends')
  return css.slice(0, from) + css.slice(to)
}
const STYLES = ['public/style.css', 'src/reader/reader.css', 'src/reader/text-reader.css', 'android/web/android.css', 'web/mine/mine.css', 'web/mine/inner.css']

test('every colour of the page has a name: none is written below where they are given', async () => {
  for (const file of STYLES) {
    const css = await styleOf(file)
    const [start, end] = ['/* theme */', '/* end of theme */'].map((mark) => css.indexOf(mark))
    const below = (start < 0 ? css : css.slice(0, start) + css.slice(end)).replace(/\/\*[\s\S]*?\*\//g, '')
    // What is on the page only: a mask has no colour, only how much there is; and the names themselves are the theme's.
    const written = [...below.matchAll(/([\w-]+)\s*:\s*([^;{}]*)(?=[;}])/g)].filter(([, what, value]) => !/mask/.test(what) && /rgba?\(\s*\d|#[0-9a-f]{3,8}\b|\b(white|black)\b(?!-)/i.test(value)).map(([whole]) => whole)
    assert.deepEqual(written, [], file)
  }
})

test('every corner of the page has a name: a pill, a panel, a card, or a key and a tick', async () => {
  for (const file of STYLES) {
    const css = (await styleOf(file)).replace(/\/\*[\s\S]*?\*\//g, '')
    // A circle is a pill as wide as high, and the block has the corner of the book of the logo.
    const other = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].map(([, value]) => value.trim()).filter((value) => !/^(0|50%|0\.05em|var\(--(pill|sheet|card|key)(, \d+px)?\)|((0|var\(--card\)) ?){4})$/.test(value))
    assert.deepEqual(other, [], file)
  }
})

test('each name has its value in dark, and what is read turns over in light', async () => {
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8')
  const [dark, light] = css.slice(css.indexOf('/* theme */'), css.indexOf('/* end of theme */')).split(':root[data-theme="light"] {')
  const names = (/** @type {string} */ block) => new Set([...block.matchAll(/(--[\w-]+):/g)].map((m) => m[1]))
  for (const name of names(light)) assert.ok(names(dark).has(name), `${name} has no dark`)
  const same = [...names(dark)].filter((name) => !names(light).has(name))
  assert.deepEqual(same, ['--pink'], 'the brand is the same in both')
})
