// SPDX-License-Identifier: GPL-3.0-or-later
// Shared texture and 2D canvas pixel helpers for Shelfworn Orca panels.

import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, SRGBColorSpace } from 'three'

/**
 * Extract RGBA pixel buffer suitable for Three.js DataTexture.
 * @param {HTMLCanvasElement | OffscreenCanvas} surface
 * @returns {{ data: Uint8ClampedArray<ArrayBuffer>, width: number, height: number }}
 */
export function extractPixels(surface) {
  const g = /** @type {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} */ (surface.getContext('2d'))
  const img = g.getImageData(0, 0, surface.width, surface.height)
  return { data: /** @type {Uint8ClampedArray<ArrayBuffer>} */ (img.data), width: img.width, height: img.height }
}

/**
 * Create a Three.js DataTexture from RGBA pixels (top-down layout matching case.glb UVs).
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} image
 * @param {number} anisotropy
 */
export function createSkinTexture({ data, width, height }, anisotropy) {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
  const t = new DataTexture(bytes, width, height)
  t.needsUpdate = true
  t.generateMipmaps = Math.max(width, height) > 1
  t.magFilter = LinearFilter
  t.colorSpace = SRGBColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.anisotropy = anisotropy
  return t
}

/**
 * Create a Three.js linear-space mask DataTexture (used for lid track-list ink).
 * @param {{ data: Uint8ClampedArray, width: number, height: number }} image
 * @param {number} anisotropy
 */
export function createMaskTexture(image, anisotropy) {
  const t = createSkinTexture(image, anisotropy)
  t.colorSpace = NoColorSpace
  return t
}
