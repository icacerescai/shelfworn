import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'
import { FAINT, INK, CREAM, isLight, lit, NIGHT, onTheme, PANEL, setTheme, systemSays, themed, themeFrom } from '../src/theme.js'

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

test('the ground of each theme comes out of the last pass as it is written', async () => {
  // The roll-off is the finish pass's own: were it to change there, this would tell.
  const shaders = await readFile(new URL('../src/shaders.js', import.meta.url), 'utf8')
  assert.match(shaders, /0\.75 \+ 0\.25 \*/)
  const page = (/** @type {number} */ v) => 1.055 * (v > 0.75 ? 0.75 + 0.25 * (1 - Math.exp(-(v - 0.75) * 2.2)) : v) ** (1 / 2.4) - 0.055
  const out = (/** @type {string} */ css) => lit(css).map((v) => Math.round(page(v) * 255))
  assert.deepEqual([out(CREAM), out(NIGHT)], [[230, 214, 171], [59, 52, 53]])
})

test('whoever paints the ground of the page paints the same one', async () => {
  const read = (/** @type {string} */ file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8')
  const [css, android, page, mine] = await Promise.all(['public/style.css', 'android/app/src/main/res/values/colors.xml', 'public/index.html', 'web/mine/index.html'].map(read))
  const pages = [...css.matchAll(/--page: (#[0-9a-f]+)/g)].map(([, colour]) => colour)
  assert.deepEqual(pages, [NIGHT, CREAM])
  assert.deepEqual([...android.matchAll(/>(#[0-9a-f]+)</g)].map(([, colour]) => colour), [NIGHT, CREAM], 'what Android shows before the page')
  for (const html of [page, mine]) assert.match(html, new RegExp(`name="theme-color" content="${NIGHT}"`))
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

/** Each thing a style says, with whom it says it of. @param {string} css @returns {[of: string, what: string, value: string][]} */
const saidIn = (css) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)(?=\})/g)].flatMap(([, of, all]) => [...all.matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map(([, what, value]) => /** @type {[string, string, string]} */ ([of.trim(), what, value.trim()])))
// The words over the picture are measured with it; a part that is only drawn, and the thumb of a slider, have the measures of their drawing.
const DRAWN = /#lyrics|#guides|::before|::after|slider-thumb|@font-face/
const lengths = (/** @type {string} */ value) => [...value.matchAll(/(?<![\w.-])-?([\d.]+)(px|r?em)\b/g)].map(([, n, unit]) => ({ n: Number(n), unit }))

test('every space of the page is a step of one scale: 4, 8, 12, 16, 24, 32, 48, or as much of its letters', async () => {
  const STEPS = [0, 4, 8, 12, 16, 24, 32, 48, 64]
  for (const file of STYLES) {
    const other = saidIn(await styleOf(file))
      // A row of buttons that gives way as the telephone is narrower has its own sum.
      .filter(([of, what, value]) => /^((row-|column-)?gap|(padding|margin)(-[\w-]+)?)$/.test(what) && !DRAWN.test(of) && !/\d+vw - /.test(value))
      .filter(([, , value]) => lengths(value).some(({ n, unit }) => !STEPS.includes(unit === 'px' ? n : n * 16)))
    assert.deepEqual(other.map((it) => it.join(' | ')), [], file)
  }
})

test('what is pressed has a height of the scale of 4', async () => {
  for (const file of STYLES) {
    const other = saidIn(await styleOf(file)).filter(([of, what]) => what === 'min-height' && !DRAWN.test(of)).filter(([, , value]) => lengths(value).some(({ n, unit }) => (unit === 'px' ? n : n * 16) % 4 !== 0))
    assert.deepEqual(other.map((it) => it.join(' | ')), [], file)
  }
})

test('there are five sizes of letters in a panel, and three weights', async () => {
  for (const file of STYLES) {
    const said = saidIn(await styleOf(file)).filter(([of]) => !DRAWN.test(of))
    const sizes = said.filter(([, what, value]) => what === 'font-size' && /^[\d.]+(em|px|rem)$/.test(value) && !/^((0\.75|0\.875|1|1\.25|1\.5)r?em|(12|14|16|20)px)$/.test(value))
    const weights = said.filter(([, what, value]) => (what === 'font-weight' && !/^(400|540|640|inherit)$/.test(value)) || (what === 'font' && !/^(inherit|(400|540|640) (?!(?!(0\.75|0\.875|1|1\.25|1\.5)r?em)[\d.]+r?em))/.test(value)))
    assert.deepEqual([...sizes, ...weights].map((it) => it.join(' | ')), [], file)
  }
})

test('the bar of a reading stays still: one that moves takes from a slow telephone what it reads with', async () => {
  for (const file of STYLES) assert.deepEqual(saidIn(await styleOf(file)).filter(([of, what]) => of.includes('progress') && what.startsWith('animation')).map((it) => it.join(' | ')), [], file)
})

test('each name has its value in dark, and what is read turns over in light', async () => {
  const css = await readFile(new URL('../public/style.css', import.meta.url), 'utf8')
  const [dark, light] = css.slice(css.indexOf('/* theme */'), css.indexOf('/* end of theme */')).split(':root[data-theme="light"] {')
  const names = (/** @type {string} */ block) => new Set([...block.matchAll(/(--[\w-]+):/g)].map((m) => m[1]))
  for (const name of names(light)) assert.ok(names(dark).has(name), `${name} has no dark`)
  const same = [...names(dark)].filter((name) => !names(light).has(name))
  assert.deepEqual(same, ['--pink'], 'the brand is the same in both')
})

/** The rules of a style, each with what it is inside of. @param {string} css @returns {{ of: string, says: string, inside: string }[]} */
const rulesIn = (css) => {
  /** @type {{ of: string, says: string, inside: string }[]} */
  const all = []
  /** @type {string[]} */
  const open = []
  let buffer = ''
  for (const c of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (c === '{') open.push(buffer.trim().replace(/\s+/g, ' ')), (buffer = '')
    else if (c === '}') {
      const of = open.pop() ?? ''
      if (!of.startsWith('@')) all.push({ of, says: buffer.trim(), inside: open.join(' ') })
      buffer = ''
    } else if (c === ';' && !open.length) buffer = ''
    else buffer += c
  }
  return all
}
const PRESSED = [...STYLES, 'web/app/site.css', 'web/find/find.css']

test('what is full has its ground and its letters said together, and no state says one of them alone', async () => {
  for (const file of PRESSED) {
    // What is not pressed has no states: what is marked with the mouse, and how many could not be opened.
    const alone = rulesIn(await styleOf(file)).filter(({ of, says }) => /(^|[;\s])color: var\(--(night|on)\)/.test(says) && !/::selection|\.count$|^\.page \.main b/.test(of))
      .filter(({ says }) => !/(^|[;\s])color: var\(--(night|on)\) !important/.test(says) || !/background: var\(--(cream|read)\) !important/.test(says))
    assert.deepEqual(alone.map(({ of, says }) => `${of} { ${says} }`), [], file)
  }
})

test('a pointer over something is only for who has one: a telephone takes a finger that has gone for it', async () => {
  for (const file of PRESSED) {
    // The bar that rolls a panel is not seen with a finger.
    const loose = rulesIn(await styleOf(file)).filter(({ of, inside }) => of.includes(':hover') && !of.includes('-webkit-scrollbar') && !/hover: hover/.test(inside))
    assert.deepEqual(loose.map(({ of }) => of), [], file)
  }
})

test('no panel shows the bar of the system: one thin one of the palette, faint until it is used', async () => {
  const root = new URL('../', import.meta.url)
  const sheets = []
  for (const folder of ['public/', 'src/', 'android/web/']) {
    for (const file of await readdir(new URL(folder, root), { recursive: true })) if (file.endsWith('.css')) sheets.push(folder + file.replaceAll('\\', '/'))
  }
  assert.ok(sheets.includes('public/style.css') && sheets.includes('src/reader/text-reader.css'), String(sheets))
  const read = async (/** @type {string} */ file) => (await readFile(new URL(file, root), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '')
  // Either of these two takes a box out of the rules below, and gives it the bar of the system, arrows and all.
  // To hide a bar (`scrollbar-width: none`) shows none.
  for (const sheet of sheets) assert.ok(!/scrollbar-color|scrollbar-width:\s*(thin|auto)/.test(await read(sheet)), `${sheet} gives a box the bar of the system`)
  const css = await read('public/style.css')
  assert.match(css, /\n::-webkit-scrollbar \{ width: 8px; height: 8px; \}/)
  assert.match(css, /\n::-webkit-scrollbar-track, ::-webkit-scrollbar-corner \{ background: none; \}/)
  const alpha = (/** @type {string} */ selector) => Number(new RegExp(`\\n${selector} \\{[^}]*rgb\\(var\\(--bar-ink, var\\(--ink\\)\\) / ([0-9.]+)\\)`).exec(css)?.[1])
  const [rest, over] = [alpha('::-webkit-scrollbar-thumb'), alpha(':hover::-webkit-scrollbar-thumb')]
  assert.ok(rest > 0 && rest <= 0.2 && over > rest, `at rest ${rest}, under the pointer ${over}`)
})
