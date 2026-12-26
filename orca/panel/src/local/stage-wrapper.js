// SPDX-License-Identifier: GPL-3.0-or-later
// Thin sidebar wrapper around upstream src/stage.js for Shelfworn Local.
// Reuses the full multi-case 3D shelf, far-to-near refraction, double.glb
// swinging two-disc tray, lid track list, progress ring and hit-testing
// directly from src/stage.js, adding narrow-sidebar neighbor capping and
// explicit GPU teardown on panel disposal.

import { Box3, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { ACROSS, lensAt, lensFor, poseBetween, reachOf, standBack } from '../../../../src/layouts.js'
import { isModest, LEVELS, LIGHT } from '../../../../src/quality.js'
import { createStage, maskTexture, skinTexture } from '../../../../src/stage.js'

export { skinTexture as createSkinTexture, maskTexture as createMaskTexture }

/** Maximum neighbor cases drawn on each side of focus in narrow Orca sidebars. */
export const SIDEBAR_MAX_NEIGHBORS = 6

const CASE_BOX = new Box3(new Vector3(-7.1, -6.25, -0.63), new Vector3(7.1, 6.25, 0.63))
const SETTLED_TIME = 10
const NEUTRAL_CHANCE = /** @type {[number, number, number]} */ ([0.5, 0.5, 0.5])
const _cam = new PerspectiveCamera(35, 1, 4, 300)
const _mat = new Matrix4()
const _one = new Vector3(1, 1, 1)
const _corner = new Vector3()

/**
 * Compute the camera framing (`fov`, `wide`, `slide`, `zoomY`) that keeps the
 * active focused case visually centered and unclipped inside a narrow Orca
 * sidebar across all 6 upstream views and smooth `mix` transitions between them.
 * Uses a settled reference pose (`t = 10`) so view entrance animations still
 * glide cleanly into the centered resting spot.
 *
 * @param {import('../../../../src/layouts.js').Mix} mix
 * @param {number} aspect
 * @param {{ light?: boolean }} [options]
 * @returns {{ fov: number, wide: number, slide: number, zoomY: number }}
 */
export function sidebarShelfFrame(mix, aspect, { light = false } = {}) {
  const safeAspect = Number.isFinite(aspect) && aspect > 0.05 ? aspect : 0.5
  const fov = lensAt(mix)
  let wide = ACROSS
  const pose = poseBetween(mix, 0, SETTLED_TIME, fov, {
    chance: NEUTRAL_CHANCE,
    slot: 0,
    side: 0,
    light,
    wider: 1
  })
  const away = standBack(fov)
  _cam.aspect = safeAspect
  _cam.near = Math.max(4, away - 98)
  _cam.far = away + 175
  _mat.compose(pose.position, pose.quaternion, _one)

  const measure = (/** @type {number} */ targetWide) => {
    _cam.fov = lensFor(fov, safeAspect, targetWide)
    _cam.updateProjectionMatrix()
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (let i = 0; i < 8; i++) {
      _corner.set(
        i & 1 ? CASE_BOX.max.x : CASE_BOX.min.x,
        i & 2 ? CASE_BOX.max.y : CASE_BOX.min.y,
        i & 4 ? CASE_BOX.max.z : CASE_BOX.min.z
      ).applyMatrix4(_mat).project(_cam)
      if (_corner.x < minX) minX = _corner.x
      if (_corner.x > maxX) maxX = _corner.x
      if (_corner.y < minY) minY = _corner.y
      if (_corner.y > maxY) maxY = _corner.y
    }
    return { minX, maxX, minY, maxY, spanX: maxX - minX, spanY: maxY - minY }
  }

  let bounds = measure(wide)
  // Guard against horizontal clipping in any view or narrow aspect.
  if (bounds.spanX > 1.72) {
    wide = wide * (bounds.spanX / 1.72)
    bounds = measure(wide)
  }

  const slide = -((bounds.minX + bounds.maxX) / 2)
  const zoomY = -((bounds.minY + bounds.maxY) / 2)
  return { fov, wide, slide, zoomY }
}

/**
 * Compute bounded [before, after] neighbor offsets for a shelf view inside a
 * narrow sidebar without duplicating albums in tiny collections.
 * @param {import('../../../../src/views/pose.js').View} view
 * @param {boolean} light
 * @param {number} albumCount
 * @returns {[number, number]}
 */
export function neighborRange(view, light, albumCount) {
  if (albumCount <= 1) return [0, 0]
  const [rawBefore, rawAfter] = reachOf(view, light, 1)
  const cap = Math.min(SIDEBAR_MAX_NEIGHBORS, Math.floor((albumCount - 1) / 2))
  const before = Math.min(rawBefore, cap)
  const after = Math.min(rawAfter, Math.min(SIDEBAR_MAX_NEIGHBORS, albumCount - 1 - before))
  return [before, after]
}

/**
 * Create the multi-case Shelfworn 3D stage backed directly by src/stage.js.
 * @param {HTMLCanvasElement} canvas
 * @param {{
 *   doubles?: boolean,
 *   onContextLost?: () => void,
 *   onContextRestored?: () => void
 * }} [options]
 */
export async function createLocalStage(canvas, { doubles = true, onContextLost, onContextRestored } = {}) {
  let lost = false
  let disposed = false
  let lastSizeKey = ''

  const stage = await createStage(canvas, {
    doubles,
    phone: false,
    light: (card) => isModest(card),
    taken() {
      lost = true
      onContextLost?.()
    },
    given() {
      lost = false
      lastSizeKey = ''
      onContextRestored?.()
    }
  })

  // Modest detail cap keeps multi-case sidebar rendering responsive on integrated GPUs.
  stage.look({ detail: 5, shadows: 'on', shine: 'full' })
  const level = stage.modest ? LIGHT[0] : LEVELS[1]

  /** @param {number} cssW @param {number} cssH */
  function resize(cssW, cssH) {
    if (lost || disposed) return false
    const w = Math.max(1, Math.round(cssW))
    const h = Math.max(1, Math.round(cssH))
    const dpr = window.devicePixelRatio || 1
    const key = `${w}x${h}@${dpr}`
    if (key === lastSizeKey) return true
    lastSizeKey = key
    return stage.resize(level)
  }

  function dispose() {
    if (disposed) return
    disposed = true
    stage.shed()
    stage.renderer.dispose()
  }

  return {
    anisotropy: stage.anisotropy,
    modest: stage.modest,
    isLost: () => lost,
    resize,
    reshape: stage.reshape,
    draw: stage.draw,
    pick: stage.pick,
    onDisc: stage.onDisc,
    discUnder: stage.discUnder,
    roundDisc: stage.roundDisc,
    onList: stage.onList,
    inFrame: stage.inFrame,
    dispose
  }
}
