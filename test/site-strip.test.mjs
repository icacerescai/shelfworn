import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keepUnderBar } from '../web/app/strip.js'

test('site Edge fullscreen offset tracks the shared bar including a rounded zero', () => {
  const values = new Map()
  /** @type {Map<string, () => void>} */
  const listeners = new Map()
  const media = { matches: true, addEventListener: (/** @type {string} */ _type, /** @type {() => void} */ fn) => listeners.set('media', fn) }
  const g = /** @type {any} */ (globalThis)
  Object.defineProperty(g, 'navigator', { configurable: true, value: { userAgent: 'Edg/159' } })
  g.innerWidth = 1000
  g.outerWidth = 1000
  g.matchMedia = () => media
  g.addEventListener = (/** @type {string} */ type, /** @type {() => void} */ fn) => listeners.set(type, fn)
  g.document = { fullscreenElement: null, documentElement: { style: { setProperty: (/** @type {string} */ key, /** @type {string} */ value) => values.set(key, value), removeProperty: (/** @type {string} */ key) => values.delete(key) } } }
  keepUnderBar()
  assert.equal(values.get('--top'), '64px')
  g.innerWidth = 0
  listeners.get('resize')?.()
  assert.equal(values.get('--top'), '-16px')
  g.document.fullscreenElement = {}
  listeners.get('fullscreenchange')?.()
  assert.equal(values.has('--top'), false)
  g.document.fullscreenElement = null
  media.matches = false
  listeners.get('media')?.()
  assert.equal(values.has('--top'), false)
})
