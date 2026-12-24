import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maskTexture, skinTexture } from '../src/stage.js'

const pixels = (/** @type {number} */ width, /** @type {number} */ height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height })

test('a plain colour asks the graphics for no smaller sizes, and a print does', () => {
  for (const make of [skinTexture, maskTexture]) {
    assert.equal(make(pixels(1, 1), 1).generateMipmaps, false)
    for (const [width, height] of [[2, 1], [1, 2], [128, 1344], [512, 512]]) assert.equal(make(pixels(width, height), 1).generateMipmaps, true, `${width}x${height}`)
  }
})
