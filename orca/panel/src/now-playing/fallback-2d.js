// Shelfworn Now Playing for Orca — 2D Jewel Case Fallback Renderer
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Shelfworn Orca Panel contributors. Based on Shelfworn (GPL-3.0-or-later).

import { renderFrontBooklet, renderNeutralSleeve, renderSilverDisc } from './art-fit.js'

/**
 * Tactile 2D jewel-case fallback used when WebGL2 is unavailable, case.glb cannot load,
 * or WebGL context loss occurs. Preserves proportional uncropped sleeve artwork, hinge open/closed
 * state, spinning/frozen silver disc, reduced motion, and keyboard operability.
 * @param {HTMLElement} host
 */
export function createFallback2D(host) {
  const root = document.createElement('div')
  root.className = 'case-2d'
  root.dataset.open = 'false'

  const lid = document.createElement('div')
  lid.className = 'case-2d-lid'

  const spine = document.createElement('div')
  spine.className = 'case-2d-spine'

  const coverCanvas = document.createElement('canvas')
  coverCanvas.className = 'case-2d-cover'
  coverCanvas.width = 512
  coverCanvas.height = 512
  coverCanvas.setAttribute('aria-hidden', 'true')

  const gloss = document.createElement('div')
  gloss.className = 'case-2d-gloss'

  lid.append(spine, coverCanvas, gloss)

  const tray = document.createElement('div')
  tray.className = 'case-2d-tray'

  const discCanvas = document.createElement('canvas')
  discCanvas.className = 'case-2d-disc'
  discCanvas.width = 512
  discCanvas.height = 512
  discCanvas.setAttribute('aria-hidden', 'true')

  const hub = document.createElement('div')
  hub.className = 'case-2d-hub'

  tray.append(discCanvas, hub)
  root.append(tray, lid)
  host.append(root)

  const badge = document.createElement('span')
  badge.className = 'fallback-badge'
  badge.textContent = '2D view'
  host.append(badge)

  /** @param {HTMLCanvasElement} target @param {HTMLCanvasElement | OffscreenCanvas} source */
  function blit(target, source) {
    const g = target.getContext('2d')
    if (!g) return
    g.clearRect(0, 0, target.width, target.height)
    g.drawImage(source, 0, 0, target.width, target.height)
  }

  /** @param {CanvasImageSource & { width: number, height: number, naturalWidth?: number, naturalHeight?: number } | null} image */
  function setCover(image, metadata = {}) {
    const rendered = image ? renderFrontBooklet(image, 512) : renderNeutralSleeve(512, metadata)
    blit(coverCanvas, rendered)
  }

  /** @param {{ title?: string, artist?: string }} meta */
  function setDiscMeta(meta) {
    const rendered = renderSilverDisc(meta, 512)
    blit(discCanvas, rendered)
  }

  /** @param {{ open: number, spin: number, reducedMotion: boolean }} frame */
  function render({ open, spin, reducedMotion }) {
    const isOpen = open > 0.5
    root.dataset.open = isOpen ? 'true' : 'false'
    root.dataset.reduced = reducedMotion ? 'true' : 'false'
    discCanvas.style.transform = `rotate(${spin.toFixed(4)}rad)`
  }

  // Initialize neutral artwork immediately
  setCover(null)
  setDiscMeta({})

  function dispose() {
    root.remove()
    badge.remove()
  }

  return { setCover, setDiscMeta, render, dispose }
}
