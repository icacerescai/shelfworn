import assert from 'node:assert/strict'
import test from 'node:test'
import { barOut, covered, keepUnderBar } from '../src/strip.js'

const edge = { agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0', full: true, asked: false, inner: 1280, outer: 1280 }

test("Edge's bar covers the top with F11, whatever the page's zoom, and nowhere else", () => {
  assert.equal(covered(edge), 80)
  assert.equal(covered({ ...edge, inner: 853 }), 53)
  assert.equal(covered({ ...edge, full: false }), 0)
  assert.equal(covered({ ...edge, asked: true }), 0)
  assert.equal(covered({ ...edge, agent: edge.agent.replace(/ Edg.*/, '') }), 0)
})

test('the buttons go under the bar only while the mouse has it out, and not under a hand in a panel', () => {
  const [bar, busy] = [80, false]
  assert.equal(barOut(false, { y: Infinity, bar, busy }), false)
  assert.equal(barOut(false, { y: 40, bar, busy }), false, 'on its way to a button')
  assert.equal(barOut(false, { y: 0, bar, busy }), true)
  assert.equal(barOut(true, { y: 150, bar, busy }), true, 'over a button that went down')
  assert.equal(barOut(true, { y: 300, bar, busy }), false)
  assert.equal(barOut(true, { y: 300, bar, busy: true }), true, 'the menu stays where it was opened')
  assert.equal(barOut(true, { y: 0, bar: 0, busy: true }), false, 'the full screen is left')
})

test('with F11 in Edge nothing keeps a place at the top until the mouse goes there', () => {
  const g = /** @type {any} */ (globalThis)
  const saved = Object.fromEntries(['navigator', 'innerWidth', 'outerWidth', 'matchMedia', 'addEventListener', 'document'].map((name) => [name, Object.getOwnPropertyDescriptor(g, name)]))
  const fake = (/** @type {string} */ name, /** @type {any} */ value) => Object.defineProperty(g, name, { configurable: true, writable: true, value })
  try {
    /** @type {Map<string, (e?: any) => void>} */
    const on = new Map()
    let bar = ''
    fake('navigator', { userAgent: edge.agent })
    fake('innerWidth', 1536)
    fake('outerWidth', 1536)
    fake('matchMedia', () => ({ matches: true, addEventListener() {} }))
    fake('addEventListener', (/** @type {string} */ what, /** @type {() => void} */ fn) => on.set(what, fn))
    fake('document', { fullscreenElement: null, querySelector: () => null, documentElement: { style: { setProperty: (/** @type {string} */ _, /** @type {string} */ value) => (bar = value) } } })
    keepUnderBar()
    assert.equal(bar, '0px')
    on.get('mousemove')?.({ clientY: 0 })
    assert.equal(bar, '80px')
    on.get('mousemove')?.({ clientY: 400 })
    assert.equal(bar, '0px')
  } finally {
    for (const [name, how] of Object.entries(saved)) how ? Object.defineProperty(g, name, how) : delete g[name]
  }
})
