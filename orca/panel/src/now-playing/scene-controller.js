// Shelfworn Now Playing for Orca — Case Framing, Hinge Spring & Spin Controller
// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (c) 2026 Shelfworn Orca Panel contributors. Based on Shelfworn (GPL-3.0-or-later).

import { pull } from '../../../../src/spring.js'

const DEG = Math.PI / 180
const TURN = Math.PI * 2

/** Subtle, calm disc angular velocity while playing (radians/second). */
export const SPIN_WHIRL = 1.15
/** Hinge axis in case.glb local coordinates (centimetres). */
export const HINGE_X = -6.35
/** Base perspective FOV in degrees (matches upstream Shelfworn CLOSE_UP). */
export const BASE_FOV = 42.7
/** Portrait roll threshold matching upstream Shelfworn src/layouts.js TALL. */
export const TALL_ASPECT_THRESHOLD = 0.82

/** Closed single-case bounding box corners in local centimetres (from src/stage.js). */
const BODY_BOUNDS = {
  minX: -7.1, maxX: 7.1,
  minY: -6.25, maxY: 6.25,
  minZ: -0.63, maxZ: 0.63
}

/** Hinged lid bounding box corners when closed (open = 0) in local centimetres. */
const LID_BOUNDS = {
  minX: -6.35, maxX: 7.1,
  minY: -6.25, maxY: 6.25,
  minZ: 0.0, maxZ: 0.63
}

/**
 * Exponential approach helper matching upstream Shelfworn.
 * @param {number} value
 * @param {number} goal
 * @param {number} speed
 * @param {number} dt
 */
export function toward(value, goal, speed, dt) {
  const next = value + (goal - value) * (1 - Math.exp(-speed * dt))
  return Math.abs(goal - next) < 0.0004 ? goal : next
}

/**
 * Rotate a 3D point by Euler XYZ (pitch, yaw, 0) followed by Z-axis roll.
 * Pure math matching Three.js Quaternion.setFromEuler(pitch, yaw, 0).multiply(AxisAngle(Z, roll)).
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @param {number} pitch
 * @param {number} yaw
 * @param {number} roll
 * @returns {[number, number, number]}
 */
function rotateCasePoint(x, y, z, pitch, yaw, roll) {
  // First apply local roll around Z
  const cr = Math.cos(roll)
  const sr = Math.sin(roll)
  const x1 = x * cr - y * sr
  const y1 = x * sr + y * cr
  const z1 = z

  // Then apply Euler XYZ: Rx(pitch) then Ry(yaw) (Three.js 'XYZ' applies Z then Y then X in point space? Wait:
  // In Three.js Euler('XYZ') matrix is R = Rx * Ry * Rz. Since Rz = I, R * v = Rx(Ry(v))).
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const x2 = x1 * cy + z1 * sy
  const y2 = y1
  const z2 = -x1 * sy + z1 * cy

  const cx = Math.cos(pitch)
  const sx = Math.sin(pitch)
  const x3 = x2
  const y3 = y2 * cx - z2 * sx
  const z3 = y2 * sx + z2 * cx

  return [x3, y3, z3]
}

/**
 * Collect the exact 16 3D corners of the jewel case (body + hinged lid rotated by -PI * open).
 * @param {number} open 0..1
 * @param {number} pivot X translation in case-local coordinates
 * @returns {Array<[number, number, number]>}
 */
function caseCornersAt(open, pivot) {
  /** @type {Array<[number, number, number]>} */
  const pts = []
  for (let i = 0; i < 8; i++) {
    pts.push([
      (i & 1 ? BODY_BOUNDS.maxX : BODY_BOUNDS.minX) + pivot,
      i & 2 ? BODY_BOUNDS.maxY : BODY_BOUNDS.minY,
      i & 4 ? BODY_BOUNDS.maxZ : BODY_BOUNDS.minZ
    ])
  }
  const angle = -Math.PI * open
  const ca = Math.cos(angle)
  const sa = Math.sin(angle)
  for (let i = 0; i < 8; i++) {
    const lx = (i & 1 ? LID_BOUNDS.maxX : LID_BOUNDS.minX) - HINGE_X
    const ly = i & 2 ? LID_BOUNDS.maxY : LID_BOUNDS.minY
    const lz = i & 4 ? LID_BOUNDS.maxZ : LID_BOUNDS.minZ
    const rx = lx * ca + lz * sa + HINGE_X + pivot
    const rz = -lx * sa + lz * ca
    pts.push([rx, ly, rz])
  }
  return pts
}

/**
 * Solve the exact camera framing and case pose so the ENTIRE jewel case (closed, swinging, or open)
 * remains cleanly centered and completely inside the viewport with comfortable margin at any narrow
 * sidebar width (240, 320, 400 CSS px) and any aspect ratio.
 *
 * Pure function — testable in Node without WebGL.
 * @param {{ aspect: number, open: number, fov?: number, fillRatio?: number }} params
 */
export function computeCaseFraming({ aspect, open, fov = BASE_FOV, fillRatio = 0.84 }) {
  const safeAspect = Math.max(0.35, Math.min(3.0, Number.isFinite(aspect) && aspect > 0 ? aspect : 1))
  const o = Math.max(0, Math.min(1, open))
  const tall = safeAspect < TALL_ASPECT_THRESHOLD
  const roll = tall ? (Math.PI / 2) * o : 0
  // Subtle physical studio angle so plastic bevels catch light while keeping cover straight & legible.
  const yaw = (5.5 * DEG) * (1 - o * 0.45)
  const pitch = 1.2 * DEG
  const pivot = 6.35 * o

  const corners = caseCornersAt(o, pivot).map(([x, y, z]) => rotateCasePoint(x, y, z, pitch, yaw, roll))

  const tanHalfY = Math.tan((fov * DEG) / 2)
  const tanHalfX = tanHalfY * safeAspect

  // Compute exact world-space center of rotated corners
  let minX = Infinity, maxX = -Infinity
  let minY = Infinity, maxY = -Infinity
  let maxZ = -Infinity
  for (const [x, y, z] of corners) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    if (z > maxZ) maxZ = z
  }
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2

  // Solve minimum camera distance D so every corner projects within [-fillRatio, +fillRatio] NDC
  // Perspective: ndcX = (x - centerX) / ((D - z) * tanHalfX)
  let distance = 22
  for (const [x, y, z] of corners) {
    const dx = Math.abs(x - centerX)
    const dy = Math.abs(y - centerY)
    const needX = dx / (fillRatio * tanHalfX) + z
    const needY = dy / (fillRatio * tanHalfY) + z
    distance = Math.max(distance, needX, needY)
  }
  // Ensure near plane clearance
  distance = Math.max(distance, maxZ + 12)

  // Compute actual projected NDC bounds for verification & tests
  let ndcMinX = Infinity, ndcMaxX = -Infinity
  let ndcMinY = Infinity, ndcMaxY = -Infinity
  for (const [x, y, z] of corners) {
    const depth = distance - z
    const nx = (x - centerX) / (depth * tanHalfX)
    const ny = (y - centerY) / (depth * tanHalfY)
    if (nx < ndcMinX) ndcMinX = nx
    if (nx > ndcMaxX) ndcMaxX = nx
    if (ny < ndcMinY) ndcMinY = ny
    if (ny > ndcMaxY) ndcMaxY = ny
  }

  return {
    tall,
    fov,
    position: { x: -centerX, y: -centerY, z: -distance },
    euler: { pitch, yaw, roll },
    pivot,
    open: o,
    ndcBounds: { minX: ndcMinX, maxX: ndcMaxX, minY: ndcMinY, maxY: ndcMaxY }
  }
}

/**
 * Pure animation state machine for the hinge spring and disc spin.
 */
export function createSceneController() {
  let targetOpen = true
  let open = 1
  let openSpeed = 0
  let spin = 0
  let whirl = 0
  let playing = false
  let reducedMotion = false

  /**
   * @param {boolean} nextOpen
   */
  function setOpen(nextOpen) {
    targetOpen = Boolean(nextOpen)
    if (reducedMotion) {
      open = targetOpen ? 1 : 0
      openSpeed = 0
    }
  }

  function toggleOpen() {
    setOpen(!targetOpen)
    return targetOpen
  }

  /**
   * @param {'playing' | 'paused' | 'idle' | 'unavailable' | 'denied'} status
   */
  function setPlaybackStatus(status) {
    playing = status === 'playing'
  }

  /**
   * @param {boolean} nextReduced
   */
  function setReducedMotion(nextReduced) {
    reducedMotion = Boolean(nextReduced)
    if (reducedMotion) {
      whirl = 0
      open = targetOpen ? 1 : 0
      openSpeed = 0
    }
  }

  /**
   * Advance physics by dt seconds. Returns true if another frame should be scheduled.
   * @param {number} dtSeconds
   * @returns {boolean}
   */
  function step(dtSeconds) {
    const dt = Math.min(0.05, Math.max(0, dtSeconds))
    const goal = targetOpen ? 1 : 0

    let moving = false
    if (reducedMotion) {
      open = goal
      openSpeed = 0
      whirl = 0
      return false
    }

    if (Math.abs(open - goal) > 0.0005 || Math.abs(openSpeed) > 0.001) {
      const [nextOpen, nextSpeed] = pull(open, openSpeed, goal, dt)
      open = Math.max(0, Math.min(1, nextOpen))
      openSpeed = nextSpeed
      if (Math.abs(open - goal) <= 0.0005 && Math.abs(openSpeed) <= 0.002) {
        open = goal
        openSpeed = 0
      } else {
        moving = true
      }
    }

    if (playing || whirl > 0) {
      whirl = toward(whirl, playing ? SPIN_WHIRL : 0, playing ? 1.8 : 9, dt)
      if (!playing && whirl < 0.005) whirl = 0
      spin = (spin + whirl * dt) % TURN
      moving ||= playing || whirl > 0
    }

    return moving
  }

  return {
    setOpen,
    toggleOpen,
    setPlaybackStatus,
    setReducedMotion,
    step,
    snapshot: () => ({
      targetOpen,
      open,
      openSpeed,
      spin,
      whirl,
      playing,
      reducedMotion
    })
  }
}
