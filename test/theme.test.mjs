import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { FAINT, inLight, INK, CREAM, LIGHT, lit, PANEL } from '../src/theme.js'

test('without asking for it, the page is black and the shaders are as they were', () => {
  assert.equal(LIGHT, null)
  assert.equal(inLight('void main() {}'), 'void main() {}')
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
