// Pure geometric audit of mixed CD cases, manga volumes (RTL & LTR), and comics placed directly
// into Shelfworn's unmodified six views (src/views/). Measures cutoffs, neighbor interpenetration,
// and hidden spines at both desktop (1280x720) and portrait phone (360x800).
import { Box3, Matrix4, Vector3 } from 'three'
import { lensFor, only, windowOn } from '../../src/layouts.js'
import { VIEWS } from '../../src/views/index.js'
import { DEG } from '../../src/views/pose.js'
import { CD_SIZE, halfExtentsOf, metricsOf } from '../../src/volume/metrics.js'
import { SAMPLE_VOLUMES } from '../../src/volume/artwork.js'

/**
 * @typedef {{
 *   viewId: string,
 *   viewport: string,
 *   focusCutoffs: { kind: string, clippedTop: boolean, clippedBottom: boolean, clippedLeft: boolean, clippedRight: boolean, ndcX: [number, number], ndcY: [number, number] }[],
 *   overlapPairs: number,
 *   rtlSpineHidden: boolean,
 *   issues: string[]
 * }} ViewAudit
 */

/**
 * Projects an oriented box of half-extents `[hx, hy, hz]` at `pose` into NDC [-1, 1] for a given view & viewport.
 * @param {import('../../src/views/pose.js').View} view
 * @param {{ position: Vector3, quaternion: import('three').Quaternion }} pose
 * @param {[number, number, number]} half
 * @param {number} aspect
 * @param {boolean} phone
 */
export function projectBox(view, pose, half, aspect, phone) {
  const { wide, x: shiftX, back } = windowOn(only(view.id), aspect, phone)
  const fov = lensFor(view.fov, aspect, wide)
  const halfTan = Math.tan((fov * DEG) / 2)
  let [minX, maxX, minY, maxY, minZ] = [Infinity, -Infinity, Infinity, -Infinity, Infinity]
  for (let i = 0; i < 8; i++) {
    const p = new Vector3(
      i & 1 ? half[0] : -half[0],
      i & 2 ? half[1] : -half[1],
      i & 4 ? half[2] : -half[2]
    ).applyQuaternion(pose.quaternion).add(pose.position)
    const depth = back - p.z
    minZ = Math.min(minZ, depth)
    const nx = p.x / (depth * halfTan * aspect) + shiftX
    const ny = p.y / (depth * halfTan)
    minX = Math.min(minX, nx)
    maxX = Math.max(maxX, nx)
    minY = Math.min(minY, ny)
    maxY = Math.max(maxY, ny)
  }
  return { minX, maxX, minY, maxY, minZ }
}

/**
 * World-space axis-aligned bounding box of an item at `pose` (conservative overlap check).
 * @param {{ position: Vector3, quaternion: import('three').Quaternion }} pose
 * @param {[number, number, number]} half
 */
function worldBox(pose, half) {
  const m = new Matrix4().compose(pose.position, pose.quaternion, new Vector3(1, 1, 1))
  return new Box3(new Vector3(-half[0], -half[1], -half[2]), new Vector3(half[0], half[1], half[2])).applyMatrix4(m)
}

/**
 * Audits all six unmodified views from `src/views/` with mixed manga, comics, and CD cases.
 * @param {{ width: number, height: number, phone: boolean }} viewport
 * @returns {ViewAudit[]}
 */
export function auditSixViews({ width, height, phone }) {
  const aspect = width / height
  const label = `${width}x${height}`
  const mangaRtl = metricsOf(SAMPLE_VOLUMES[0])
  const comic = metricsOf(SAMPLE_VOLUMES[1])
  const thickManga = metricsOf(SAMPLE_VOLUMES[6])
  const kinds = /** @type {const} */ ([
    { name: 'cd', half: /** @type {[number, number, number]} */ ([CD_SIZE.width / 2, CD_SIZE.height / 2, CD_SIZE.thickness / 2]) },
    { name: 'manga (192p)', half: halfExtentsOf(mangaRtl) },
    { name: 'manga (312p)', half: halfExtentsOf(thickManga) },
    { name: 'comic (17x26)', half: halfExtentsOf(comic) }
  ])

  return VIEWS.map((view) => {
    const focusPose = view.place(0, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0, wider: 1 })
    const focusCutoffs = kinds.map(({ name, half }) => {
      const p = projectBox(view, focusPose, half, aspect, phone)
      return {
        kind: name,
        clippedTop: p.maxY > 0.99,
        clippedBottom: p.minY < -0.99,
        clippedLeft: p.minX < -0.99,
        clippedRight: p.maxX > 0.99,
        ndcX: /** @type {[number, number]} */ ([Number(p.minX.toFixed(2)), Number(p.maxX.toFixed(2))]),
        ndcY: /** @type {[number, number]} */ ([Number(p.minY.toFixed(2)), Number(p.maxY.toFixed(2))])
      }
    })

    // Check adjacent mixed-item collisions (including row-to-row neighbours when view.rows is set)
    const offsets = view.rows ? [1, 2, 1 + view.rows, 2 + view.rows, 1 - view.rows] : [-3, -2, -1, 0, 1, 2, 3]
    const mixed = [kinds[2], kinds[3], kinds[2], kinds[3], kinds[1], kinds[0], kinds[1]]
    const boxes = offsets.map((o, i) => {
      const item = mixed[i % mixed.length]
      const pose = view.place(o, { chance: [0.5, 0.5, 0.5], slot: 40 + o, side: 0, wider: 1 })
      return worldBox(pose, item.half)
    })
    let overlapPairs = 0
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (boxes[i].intersectsBox(boxes[j])) overlapPairs++
      }
    }

    // Check whether an RTL spine (+X local normal) faces the camera in spine-focused views (`shelf`)
    const rtlSpineNormal = new Vector3(1, 0, 0).applyQuaternion(focusPose.quaternion)
    const rtlSpineHidden = Boolean(view.spines && rtlSpineNormal.z < 0.15)

    const issues = []
    for (const c of focusCutoffs) {
      const edges = [
        c.clippedTop ? 'top' : '',
        c.clippedBottom ? 'bottom' : '',
        c.clippedLeft ? 'left' : '',
        c.clippedRight ? 'right' : ''
      ].filter(Boolean)
      if (edges.length) issues.push(`${c.kind} clipped on ${edges.join('+')} (y:[${c.ndcY}], x:[${c.ndcX}])`)
    }
    if (overlapPairs > 0) issues.push(`${overlapPairs} neighboring bounding overlaps in mixed row`)
    if (rtlSpineHidden) issues.push('RTL manga spine (+X) faces away; page fore-edge faces viewer instead of spine')

    return { viewId: view.id, viewport: label, focusCutoffs, overlapPairs, rtlSpineHidden, issues }
  })
}
