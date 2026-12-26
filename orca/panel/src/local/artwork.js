// SPDX-License-Identifier: GPL-3.0-or-later
// Local artwork painter adapter importing upstream src/art.js directly.
// Supports both Translucent (cover on disc) and Classic (front booklet + silver disc)
// skins, two-disc swinging trays (print + print2), 0.4.0 typography/contrast, and
// lid track lists.

import { blankCover, discPrint, frontPrint, silverDisc, spineLabel, trackList } from '../../../../src/art.js'
import { extractPixels } from '../shared/textures.js'

/**
 * Decode a bounded data URL into an image element without attaching it to the DOM.
 * @param {string} dataUrl
 * @returns {Promise<HTMLImageElement>}
 */
export function decodeCover(dataUrl) {
  return new Promise((resolve, reject) => {
    if (typeof dataUrl !== 'string' || !/^data:image\/(?:png|jpeg);base64,/u.test(dataUrl)) {
      reject(new Error('cover_missing'))
      return
    }
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('cover_decode'))
    image.src = dataUrl
  })
}

/**
 * Cover image when available, or upstream Shelfworn's blankCover(album).
 * @param {any} album
 * @param {any} image
 */
export function coverSourceOf(album, image) {
  return image ?? blankCover(album)
}

/**
 * Paint case textures for either Translucent or Classic skin, including both
 * discs (`print` and `print2`) for two-disc albums (`double.glb`).
 * @param {any} album
 * @param {any} image
 * @param {{ size?: number, spineWidth?: number, skin?: 'translucent' | 'classic', discPart?: { number: number, tracks: number } }} [options]
 */
export function renderLocalTextures(album, image, { size = 1024, spineWidth = 128, skin = 'translucent', discPart } = {}) {
  const source = coverSourceOf(album, image)
  const isDouble = album?.discs === 2
  const discTracks = Array.isArray(album?.discTracks) ? album.discTracks : null
  const label = extractPixels(spineLabel(source, album, spineWidth))
  const native = Math.max(source.naturalWidth || source.width || size, source.naturalHeight || source.height || size)

  if (skin === 'classic') {
    const front = extractPixels(frontPrint(source, size))
    if (isDouble) {
      return {
        front,
        print: extractPixels(silverDisc(album, size, 1)),
        print2: extractPixels(silverDisc(album, size, 2)),
        label,
        native
      }
    }
    return {
      front,
      print: extractPixels(silverDisc(album, size, discPart?.number ?? 0)),
      label,
      native
    }
  }

  if (isDouble) {
    const c1 = discTracks?.[0] ?? Math.ceil((album.tracks || 2) / 2)
    const c2 = discTracks?.[1] ?? Math.max(1, (album.tracks || 2) - c1)
    return {
      print: extractPixels(discPrint(source, album, size, { number: 1, tracks: c1 })),
      print2: extractPixels(discPrint(source, album, size, { number: 2, tracks: c2 })),
      label,
      native
    }
  }

  return {
    print: extractPixels(discPrint(source, album, size, discPart)),
    label,
    native
  }
}

/**
 * Upstream track-list mask painter for the inside of the lid (supports multi-disc headings).
 * @param {any} album
 * @param {string[]} titles
 * @param {any} image
 * @param {number} [width]
 * @param {number[]} [quiet]
 * @param {number[]} [discs]
 */
export function renderLocalList(album, titles, image, width = 1408, quiet = [], discs = [titles.length]) {
  const source = coverSourceOf(album, image)
  return trackList(source, album, titles, width, quiet, discs)
}

/**
 * RGBA mask pixels of trackList() output for src/stage.js lid list rendering.
 * @param {any} made
 */
export function listMaskPixels(made) {
  return extractPixels(made.list)
}

/**
 * Draw the album's cover, or blankCover fallback, into a thumbnail canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {any} album
 * @param {any} image
 */
export function paintCoverThumb(canvas, album, image) {
  const source = coverSourceOf(album, image)
  const size = Math.min(canvas.width || 96, canvas.height || 96)
  const g = canvas.getContext('2d')
  if (!g) return
  g.clearRect(0, 0, canvas.width, canvas.height)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(source, 0, 0, source.width, source.height, 0, 0, size, size)
}
