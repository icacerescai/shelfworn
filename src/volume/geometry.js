// Procedural low-poly, sculptural 3D geometries for manga volumes and stapled comics.
// Units: centimetres. Local frame: x right, y up, z towards viewer.
// Pure Three.js BufferGeometry construction: no WebGL required, testable in node --test.
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { pageHalfDepthOf } from './metrics.js'

/** @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics */

/**
 * Counts triangles in a BufferGeometry (for performance budgets on phones).
 * @param {BufferGeometry} geo
 */
export function triangleCount(geo) {
  const index = geo.getIndex()
  if (index) return index.count / 3
  const pos = geo.getAttribute('position')
  return pos ? pos.count / 3 : 0
}

/**
 * Builds a quad with explicit positions, normals, uvs, optional bend factor, and optional outward AA pad directions.
 * @param {number[][]} pts 4 corners in CCW order [bl, br, tr, tl]
 * @param {number[]} n [nx, ny, nz]
 * @param {number[][]} uvs 4 [u, v] pairs
 * @param {number[]} [bends] 4 bend factors [0..1]
 * @param {number[][]} [pads] 4 [px, py, pz] outward local pad directions
 */
function buildQuadGeo(pts, n, uvs, bends = [0, 0, 0, 0], pads = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]) {
  const geo = new BufferGeometry()
  const pos = []
  const nor = []
  const uv = []
  const bend = []
  const pad = []
  for (let i = 0; i < 4; i++) {
    pos.push(pts[i][0], pts[i][1], pts[i][2])
    nor.push(n[0], n[1], n[2])
    uv.push(uvs[i][0], uvs[i][1])
    bend.push(bends[i])
    pad.push(pads[i][0], pads[i][1], pads[i][2])
  }
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setAttribute('aBend', new Float32BufferAttribute(bend, 1))
  geo.setAttribute('aPad', new Float32BufferAttribute(pad, 3))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  return geo
}

/**
 * Merges a list of simple indexed BufferGeometries sharing position, normal, uv, aBend, aPad attributes.
 * @param {BufferGeometry[]} list
 */
function mergeSimple(list) {
  const positions = []
  const normals = []
  const uvs = []
  const bends = []
  const pads = []
  const indices = []
  let offset = 0
  for (const g of list) {
    const p = g.getAttribute('position')
    const n = g.getAttribute('normal')
    const u = g.getAttribute('uv')
    const b = g.getAttribute('aBend')
    const d = g.getAttribute('aPad')
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i))
      normals.push(n.getX(i), n.getY(i), n.getZ(i))
      uvs.push(u.getX(i), u.getY(i))
      bends.push(b ? b.getX(i) : 0)
      pads.push(d ? d.getX(i) : 0, d ? d.getY(i) : 0, d ? d.getZ(i) : 0)
    }
    const idx = g.getIndex()
    if (idx) {
      for (let i = 0; i < idx.count; i++) indices.push(idx.getX(i) + offset)
    } else {
      for (let i = 0; i < p.count; i++) indices.push(i + offset)
    }
    offset += p.count
    g.dispose()
  }
  const out = new BufferGeometry()
  out.setAttribute('position', new Float32BufferAttribute(positions, 3))
  out.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  out.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  out.setAttribute('aBend', new Float32BufferAttribute(bends, 1))
  out.setAttribute('aPad', new Float32BufferAttribute(pads, 3))
  out.setIndex(indices)
  return out
}

/**
 * Builds a softly beveled cover panel (manga front cover or back cover) with rounded outer bevels
 * so specular sheen rolls naturally along the paper jacket folds instead of snapping on sharp edges.
 * Coordinates are in pivot space when `hingeOrigin` is true (x = 0 at spine hinge, extending towards `-spineSide * width`).
 * @param {{ width: number, height: number, thickness: number, spineSide: -1 | 1, bevel: number, front: boolean, hingeOrigin: boolean, segsX?: number }} o
 */
function buildSoftCover({ width, height, thickness, spineSide, bevel, front, hingeOrigin, segsX = 8 }) {
  const dir = -spineSide // direction from spine toward fore-edge (+1 for LTR, -1 for RTL)
  const xStart = hingeOrigin ? 0 : spineSide * (width / 2)
  const halfH = height / 2
  const zFace = front ? 0 : -thickness / 2
  const zSign = front ? 1 : -1

  // Build subdivided front/back surface with smooth micro-bevel at top, bottom, and fore-edge
  const segsY = 6
  const pos = []
  const nor = []
  const uv = []
  const bend = []
  const pad = []
  const idx = []

  // Profile steps along width (from spine hinge t=0 to fore-edge t=1, with a crisp 2mm folded jacket lip at the fore-edge)
  const xs = []
  for (let i = 0; i <= segsX; i++) {
    const t = i / segsX
    // Closer together by the spine
    const u = i === segsX ? 1 : t < 0.15 ? t * 0.55 : t
    if (i === segsX) xs.push(0.982)
    xs.push(u)
  }
  // Soft rounded top/bottom margin steps
  const ys = [0, 0.012, 0.25, 0.5, 0.75, 0.988, 1]

  for (let j = 0; j < ys.length; j++) {
    const vy = ys[j]
    const y = -halfH + vy * height
    // Slight inward z curve on the outermost bevel ring (top/bottom edges)
    const edgeY = vy === 0 ? -1 : vy === 1 ? 1 : 0
    for (let i = 0; i < xs.length; i++) {
      const ux = xs[i]
      const x = xStart + dir * (ux * width)
      const edgeX = i === xs.length - 1 ? 1 : 0
      const padX = i === 0 ? -dir : i === xs.length - 1 ? dir : 0
      const drop = (edgeX ? bevel * 0.65 : 0) + (edgeY ? bevel * 0.65 : 0)
      const z = zFace + zSign * -drop

      // Crisp folded paper jacket bevel along the outer 2mm lip
      const nx = edgeX * dir * 0.40
      const ny = edgeY * 0.40
      const nz = zSign * (1 - 0.10 * (Math.abs(edgeX) + Math.abs(edgeY)))
      const len = Math.hypot(nx, ny, nz) || 1
      pos.push(x, y, z)
      nor.push(nx / len, ny / len, nz / len)

      // Map UVs so artwork is never mirrored on front or back regardless of RTL/LTR
      const coverU = front
        ? (spineSide === -1 ? ux : 1 - ux)
        : (spineSide === -1 ? 1 - ux : ux)
      uv.push(coverU, vy)
      bend.push(ux)
      pad.push(padX, edgeY, 0)
    }
  }

  const cols = xs.length
  for (let j = 0; j < segsY; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols + 1
      const d = a + cols
      // Winding order so front-facing normals point outward (+z for front, -z for back)
      if ((front && dir > 0) || (!front && dir < 0)) {
        idx.push(a, b, c, a, c, d)
      } else {
        idx.push(a, c, b, a, d, c)
      }
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setAttribute('aBend', new Float32BufferAttribute(bend, 1))
  geo.setAttribute('aPad', new Float32BufferAttribute(pad, 3))
  geo.setIndex(idx)
  return geo
}

/**
 * Builds the softly rounded curved spine wrap for a manga volume.
 * UV.x runs 0..1 across the spine width (left-to-right when viewed straight on) for both LTR and RTL!
 * @param {VolumeMetrics} m
 */
function buildMangaSpine(m) {
  const segsZ = 8
  const segsY = 4
  const halfW = m.width / 2
  const halfH = m.height / 2
  const halfD = m.thickness / 2
  const s = m.spineSide // -1 for LTR (left), +1 for RTL (right)
  const bulge = Math.min(0.14, m.thickness * 0.085)

  const pos = []
  const nor = []
  const uv = []
  const bend = []
  const pad = []
  const idx = []

  for (let j = 0; j <= segsY; j++) {
    const vy = j / segsY
    const y = -halfH + vy * m.height
    const capTilt = j === 0 ? -0.25 : j === segsY ? 0.25 : 0
    const padY = j === 0 ? -1 : j === segsY ? 1 : 0
    for (let i = 0; i <= segsZ; i++) {
      // u = 0..1 from visual left to visual right when looking straight at the spine:
      // For LTR (s = -1), looking from -X: -Z is left (u=0), +Z is right (u=1).
      // For RTL (s = +1), looking from +X: +Z is left (u=0), -Z is right (u=1).
      const u = i / segsZ
      const zNorm = s === -1 ? -1 + 2 * u : 1 - 2 * u
      const angle = (u - 0.5) * Math.PI // -PI/2 .. +PI/2
      const z = zNorm * halfD
      const x = s * (halfW + Math.cos(angle) * bulge)

      // Analytic geometric normal of the square-crowned glued spine so shading matches the mesh
      // without false grazing-angle inversion or dotted silhouettes in oblique views.
      const nx = s * m.thickness
      const nz = Math.sin(angle) * Math.PI * bulge * 1.15 * (s === -1 ? 1 : -1)
      const ny = capTilt * m.thickness
      const len = Math.hypot(nx, ny, nz) || 1
      pos.push(x, y, z)
      nor.push(nx / len, ny / len, nz / len)
      uv.push(u, vy)
      bend.push(0)
      pad.push(0, padY, i === 0 || i === segsZ ? zNorm : 0)
    }
  }

  const cols = segsZ + 1
  for (let j = 0; j < segsY; j++) {
    for (let i = 0; i < segsZ; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols + 1
      const d = a + cols
      // Both LTR and RTL have u increasing to viewer's right and v increasing up, so CCW outward winding is always (a, b, c, a, c, d)!
      idx.push(a, b, c, a, c, d)
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setAttribute('aBend', new Float32BufferAttribute(bend, 1))
  geo.setAttribute('aPad', new Float32BufferAttribute(pad, 3))
  geo.setIndex(idx)
  return geo
}

/**
 * Builds the recessed inner page block (fore-edge, top edge, bottom edge) with UVs oriented so fine sheet
 * striations run cleanly along the thickness (z) axis on all three exposed paper sides.
 * @param {VolumeMetrics} m
 */
function buildPageBlock(m) {
  const s = m.spineSide
  const dir = -s
  const halfW = m.width / 2
  const halfH = m.height / 2
  const pageHalfD = pageHalfDepthOf(m)
  const xSpine = s * (halfW - 0.04)
  const xFore = dir * (halfW - m.pageInsetX)
  const yBot = -halfH + m.pageInsetY
  const yTop = halfH - m.pageInsetY

  const x0 = Math.min(xSpine, xFore)
  const x1 = Math.max(xSpine, xFore)
  const z0 = -pageHalfD
  const z1 = pageHalfD

  const quads = []

  // Fore-edge (facing `dir` along X): uv.x = 0 at front (z1, tucked behind frontCover), uv.x = 1 at back (z0, outer silhouette)
  if (dir > 0) {
    quads.push(buildQuadGeo(
      [[xFore, yBot, z1], [xFore, yBot, z0], [xFore, yTop, z0], [xFore, yTop, z1]],
      [1, 0, 0],
      [[0, 0], [1, 0], [1, 1], [0, 1]],
      [0, 0, 0, 0],
      [[0, -1, 0], [0, -1, -1], [0, 1, -1], [0, 1, 0]]
    ))
  } else {
    quads.push(buildQuadGeo(
      [[xFore, yBot, z0], [xFore, yBot, z1], [xFore, yTop, z1], [xFore, yTop, z0]],
      [-1, 0, 0],
      [[1, 0], [0, 0], [0, 1], [1, 1]],
      [0, 0, 0, 0],
      [[0, -1, -1], [0, -1, 0], [0, 1, 0], [0, 1, -1]]
    ))
  }

  // Top edge (facing +Y): sheet lines run along Z (uv.x = 0 at front z1, uv.x = 1 at back z0)
  quads.push(buildQuadGeo(
    [[x0, yTop, z1], [x1, yTop, z1], [x1, yTop, z0], [x0, yTop, z0]],
    [0, 1, 0],
    [[0, 0], [0, 1], [1, 1], [1, 0]],
    [0, 0, 0, 0],
    [[-1, 0, 0], [1, 0, 0], [1, 0, -1], [-1, 0, -1]]
  ))

  // Bottom edge (facing -Y): sheet lines run along Z (uv.x = 0 at front z1, uv.x = 1 at back z0)
  quads.push(buildQuadGeo(
    [[x0, yBot, z0], [x1, yBot, z0], [x1, yBot, z1], [x0, yBot, z1]],
    [0, -1, 0],
    [[1, 0], [1, 1], [0, 1], [0, 0]],
    [0, 0, 0, 0],
    [[-1, 0, -1], [1, 0, -1], [1, 0, 0], [-1, 0, 0]]
  ))

  return mergeSimple(quads)
}

/**
 * Builds the tucked French dust-jacket flap on the inside of the front cover (in front-cover pivot space)
 * plus a subtle inner cover card backing, so opening a manga shows the folded jacket flap!
 * @param {VolumeMetrics} m
 */
function buildFrontInsideAndFlap(m) {
  const dir = -m.spineSide
  const halfH = m.height / 2
  const w = m.width
  const zIn = -Math.min(0.045, m.thickness * 0.12)
  const zFlap = -Math.min(0.068, m.thickness * 0.18)

  // Inner cover board (visible from spine to where flap tucks in)
  const xA = 0
  const xB = dir * w
  const innerBoard = dir > 0
    ? buildQuadGeo([[xB, -halfH, zIn], [xA, -halfH, zIn], [xA, halfH, zIn], [xB, halfH, zIn]], [0, 0, -1], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 0, 0, 1])
    : buildQuadGeo([[xA, -halfH, zIn], [xB, -halfH, zIn], [xB, halfH, zIn], [xA, halfH, zIn]], [0, 0, -1], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 1, 1, 0])

  // Folded jacket flap tucked inward from fore-edge by flapWidth (only for jacketed manga)
  const flap = m.flapWidth > 0 ? (() => {
    const flapStart = dir * (w - 0.02)
    const flapEnd = dir * (w - m.flapWidth)
    const bendStart = 1
    const bendEnd = (w - m.flapWidth) / w
    return dir > 0
      ? buildQuadGeo(
        [[flapStart, -halfH + 0.03, zFlap], [flapEnd, -halfH + 0.03, zFlap], [flapEnd, halfH - 0.03, zFlap], [flapStart, halfH - 0.03, zFlap]],
        [0, 0, -1],
        [[0, 0], [1, 0], [1, 1], [0, 1]],
        [bendStart, bendEnd, bendEnd, bendStart]
      )
      : buildQuadGeo(
        [[flapEnd, -halfH + 0.03, zFlap], [flapStart, -halfH + 0.03, zFlap], [flapStart, halfH - 0.03, zFlap], [flapEnd, halfH - 0.03, zFlap]],
        [0, 0, -1],
        [[0, 0], [1, 0], [1, 1], [0, 1]],
        [bendEnd, bendStart, bendStart, bendEnd]
      )
  })() : null

  // Thin folded paper jacket edge cap along fore-edge so the wrapped paper fold is physically visible
  const edgeCap = dir > 0
    ? buildQuadGeo([[xB, -halfH, zFlap], [xB, -halfH, 0], [xB, halfH, 0], [xB, halfH, zFlap]], [1, 0, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1, 1])
    : buildQuadGeo([[xB, -halfH, 0], [xB, -halfH, zFlap], [xB, halfH, zFlap], [xB, halfH, 0]], [-1, 0, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], [1, 1, 1, 1])

  return { innerBoard, flap, edgeCap }
}

/**
 * Builds the flat (or gently curved for comics) first interior page lying on top of the page block,
 * revealed as the cover swings open. For comics, follows the comic's curve slightly behind the front cover
 * so it can never poke through when closed, and flattens cleanly via `uFlatten` when opened.
 * @param {VolumeMetrics} m
 */
function buildFirstPage(m) {
  const s = m.spineSide
  const dir = -s
  const halfW = m.width / 2
  const halfH = m.height / 2
  const pageHalfD = pageHalfDepthOf(m)
  const lift = Math.min(0.005, Math.max(0.001, (m.thickness / 2 - pageHalfD) * 0.22))
  if (m.binding === 'stapled') {
    return buildCurvedComicSheet({
      width: m.width - m.pageInsetX * 2,
      height: m.height - m.pageInsetY * 2,
      thickness: pageHalfD * 2,
      spineSide: m.spineSide,
      curve: m.curve,
      front: true,
      hingeOrigin: false,
      zOffset: lift,
      segsX: 8,
      segsY: 4
    })
  }
  const z = pageHalfD + lift
  const xSpine = s * (halfW - 0.04)
  const xFore = dir * (halfW - m.pageInsetX)
  const x0 = Math.min(xSpine, xFore)
  const x1 = Math.max(xSpine, xFore)
  const y0 = -halfH + m.pageInsetY
  const y1 = halfH - m.pageInsetY
  return buildQuadGeo(
    [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]],
    [0, 0, 1],
    [[0, 0], [1, 0], [1, 1], [0, 1]]
  )
}

/**
 * Builds all geometries for a glued square-spine volume (60+ pages, manga or bound comic).
 * @param {VolumeMetrics} m
 */
export function createMangaGeometry(m) {
  const bevel = Math.min(0.075, m.thickness * 0.18)
  const spine = buildMangaSpine(m)
  const backCover = buildSoftCover({
    width: m.width,
    height: m.height,
    thickness: m.thickness,
    spineSide: m.spineSide,
    bevel,
    front: false,
    hingeOrigin: false,
    segsX: 6
  })
  const frontCover = buildSoftCover({
    width: m.width,
    height: m.height,
    thickness: m.thickness,
    spineSide: m.spineSide,
    bevel,
    front: true,
    hingeOrigin: true,
    segsX: 8
  })
  const pageBlock = buildPageBlock(m)
  const { innerBoard, flap, edgeCap } = buildFrontInsideAndFlap(m)
  const firstPage = buildFirstPage(m)

  // Subtle back flap tucked cleanly inside back cover overhang (only for jacketed manga)
  const backFlap = m.flapWidth > 0 ? (() => {
    const dir = -m.spineSide
    const halfW = m.width / 2
    const halfH = m.height / 2
    const zBackFlap = -m.thickness / 2 + Math.min(0.055, m.thickness * 0.14)
    const bfStart = dir * (halfW - 0.1)
    const bfEnd = dir * (halfW - m.flapWidth)
    const x0 = Math.min(bfStart, bfEnd)
    const x1 = Math.max(bfStart, bfEnd)
    return buildQuadGeo(
      [[x0, -halfH + 0.14, zBackFlap], [x1, -halfH + 0.14, zBackFlap], [x1, halfH - 0.14, zBackFlap], [x0, halfH - 0.14, zBackFlap]],
      [0, 0, 1],
      [[0, 0], [1, 0], [1, 1], [0, 1]]
    )
  })() : null

  return { spine, backCover, frontCover, pageBlock, innerBoard, ...(flap ? { flap } : {}), edgeCap, ...(backFlap ? { backFlap } : {}), firstPage }
}

/** How thick a stapled leaflet is at its fold, by its own thickness. */
const FOLD = 0.8

/** Fold bulge for a stapled leaflet's spine crease, shared between the fold mesh and the two wire staples. @param {VolumeMetrics} m */
const foldBulge = (m) => Math.max(0.012, Math.min(0.042, m.thickness * 0.22))

/** Organic sheet bow and corner flutter shared by covers and recessed inner sheets of a stapled leaflet. @param {number} u @param {number} v @param {number} curve */
const curveWave = (u, v, curve) =>
  Math.sin(u * Math.PI) * curve * (0.78 + 0.22 * Math.cos((v - 0.5) * Math.PI))
  + u * u * Math.sin((v - 0.5) * Math.PI) * curve * 0.25

/**
 * Builds the recessed inner sheet block of a stapled leaflet following the same organic cover wave,
 * so even a 4-page leaflet (0.6 mm) never lets the paper block poke through its curved covers.
 * @param {VolumeMetrics} m
 */
function buildStapledPageBlock(m) {
  const s = m.spineSide
  const dir = -s
  const halfW = m.width / 2
  const halfH = m.height / 2
  const pageHalfD = pageHalfDepthOf(m)
  const xSpine = s * (halfW - 0.04)
  const xFore = dir * (halfW - m.pageInsetX)
  const yBot = -halfH + m.pageInsetY
  const yTop = halfH - m.pageInsetY
  const uAtX = (/** @type {number} */ x) => Math.min(1, Math.max(0, (x - s * halfW) * dir / m.width))
  const vAtY = (/** @type {number} */ y) => Math.min(1, Math.max(0, (y + halfH) / m.height))

  const quads = []
  const segsY = 6
  const uFore = uAtX(xFore)
  for (let j = 0; j < segsY; j++) {
    const t0 = j / segsY
    const t1 = (j + 1) / segsY
    const ya = yBot + t0 * (yTop - yBot)
    const yb = yBot + t1 * (yTop - yBot)
    const wa = curveWave(uFore, vAtY(ya), m.curve)
    const wb = curveWave(uFore, vAtY(yb), m.curve)
    const pA = j === 0 ? -1 : 0
    const pB = j === segsY - 1 ? 1 : 0
    if (dir > 0) {
      quads.push(buildQuadGeo(
        [[xFore, ya, wa + pageHalfD], [xFore, ya, wa - pageHalfD], [xFore, yb, wb - pageHalfD], [xFore, yb, wb + pageHalfD]],
        [1, 0, 0],
        [[0, t0], [1, t0], [1, t1], [0, t1]],
        [0, 0, 0, 0],
        [[0, pA, 0], [0, pA, -1], [0, pB, -1], [0, pB, 0]]
      ))
    } else {
      quads.push(buildQuadGeo(
        [[xFore, ya, wa - pageHalfD], [xFore, ya, wa + pageHalfD], [xFore, yb, wb + pageHalfD], [xFore, yb, wb - pageHalfD]],
        [-1, 0, 0],
        [[1, t0], [0, t0], [0, t1], [1, t1]],
        [0, 0, 0, 0],
        [[0, pA, -1], [0, pA, 0], [0, pB, 0], [0, pB, -1]]
      ))
    }
  }

  const x0 = Math.min(xSpine, xFore)
  const x1 = Math.max(xSpine, xFore)
  const segsX = 6
  const vTop = vAtY(yTop)
  const vBot = vAtY(yBot)
  for (let i = 0; i < segsX; i++) {
    const t0 = i / segsX
    const t1 = (i + 1) / segsX
    const xa = x0 + t0 * (x1 - x0)
    const xb = x0 + t1 * (x1 - x0)
    const wtA = curveWave(uAtX(xa), vTop, m.curve)
    const wtB = curveWave(uAtX(xb), vTop, m.curve)
    const wbA = curveWave(uAtX(xa), vBot, m.curve)
    const wbB = curveWave(uAtX(xb), vBot, m.curve)
    const pA = i === 0 ? -1 : 0
    const pB = i === segsX - 1 ? 1 : 0
    quads.push(buildQuadGeo(
      [[xa, yTop, wtA + pageHalfD], [xb, yTop, wtB + pageHalfD], [xb, yTop, wtB - pageHalfD], [xa, yTop, wtA - pageHalfD]],
      [0, 1, 0],
      [[0, t0], [0, t1], [1, t1], [1, t0]],
      [0, 0, 0, 0],
      [[pA, 0, 0], [pB, 0, 0], [pB, 0, -1], [pA, 0, -1]]
    ))
    quads.push(buildQuadGeo(
      [[xa, yBot, wbA - pageHalfD], [xb, yBot, wbB - pageHalfD], [xb, yBot, wbB + pageHalfD], [xa, yBot, wbA + pageHalfD]],
      [0, -1, 0],
      [[1, t0], [1, t1], [0, t1], [0, t0]],
      [0, 0, 0, 0],
      [[pA, 0, -1], [pB, 0, -1], [pB, 0, 0], [pA, 0, 0]]
    ))
  }
  return mergeSimple(quads)
}

/**
 * Builds a supple, slightly curved comic sheet (front cover, back cover, or interior cover)
 * with saddle-stitch spine pillowing and a gentle deterministic paper curve.
 * @param {{ width: number, height: number, thickness: number, spineSide: -1 | 1, curve: number, front: boolean, hingeOrigin: boolean, zOffset?: number, behind?: boolean, segsX?: number, segsY?: number }} o `behind`: the other side of that same sheet
 */
function buildCurvedComicSheet({ width, height, thickness, spineSide, curve, front, hingeOrigin, zOffset = 0, behind = false, segsX = 12, segsY = 8 }) {
  const dir = -spineSide
  const xStart = hingeOrigin ? 0 : spineSide * (width / 2)
  const halfH = height / 2
  const halfD = thickness / 2

  const pos = []
  const nor = []
  const uv = []
  const bend = []
  const pad = []
  const idx = []

  const zAt = (/** @type {number} */ u, /** @type {number} */ v) => {
    // Saddle-stitch pinched spine profile: rounds cleanly into the folded spine at u = 0
    const spinePinch = FOLD + (1 - FOLD) * Math.sqrt(Math.min(1, u / 0.07))
    const baseZ = (front ? 1 : -1) * (halfD * spinePinch * (1 - 0.10 * u))
    return baseZ + curveWave(u, v, curve) + zOffset
  }

  for (let j = 0; j <= segsY; j++) {
    const v = j / segsY
    const y = -halfH + v * height
    const padY = behind ? 0 : j === 0 ? -1 : j === segsY ? 1 : 0
    for (let i = 0; i <= segsX; i++) {
      const u = i / segsX
      const x = xStart + dir * (u * width)
      const z = zAt(u, v)
      const padX = behind ? 0 : i === 0 ? -dir : i === segsX ? dir : 0

      // Analytic finite-difference tangent normals so glossy highlights glide smoothly over the curve!
      const eps = 0.01
      const dzdu = (zAt(Math.min(1, u + eps), v) - zAt(Math.max(0, u - eps), v)) / (Math.min(1, u + eps) - Math.max(0, u - eps))
      const dzdv = (zAt(u, Math.min(1, v + eps)) - zAt(u, Math.max(0, v - eps))) / (Math.min(1, v + eps) - Math.max(0, v - eps))
      const dzdx = (dzdu / width) * dir
      const dzdy = dzdv / height
      const sign = front !== behind ? 1 : -1
      let nx = -dzdx * sign
      let ny = -dzdy * sign
      let nz = sign
      const len = Math.hypot(nx, ny, nz) || 1

      pos.push(x, y, z)
      nor.push(nx / len, ny / len, nz / len)
      uv.push((front !== behind) === (spineSide === -1) ? u : 1 - u, v)
      bend.push(u)
      pad.push(padX, padY, 0)
    }
  }

  const cols = segsX + 1
  for (let j = 0; j < segsY; j++) {
    for (let i = 0; i < segsX; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols + 1
      const d = a + cols
      if ((front !== behind) === dir > 0) {
        idx.push(a, b, c, a, c, d)
      } else {
        idx.push(a, c, b, a, d, c)
      }
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setAttribute('aBend', new Float32BufferAttribute(bend, 1))
  geo.setAttribute('aPad', new Float32BufferAttribute(pad, 3))
  geo.setIndex(idx)
  return geo
}

/**
 * Builds the thin folded comic spine crease strip.
 * @param {VolumeMetrics} m
 */
function buildComicSpine(m) {
  const segsZ = 5
  const segsY = 6
  const halfW = m.width / 2
  const halfH = m.height / 2
  const halfD = m.thickness / 2
  const s = m.spineSide
  const bulge = foldBulge(m)

  const pos = []
  const nor = []
  const uv = []
  const bend = []
  const pad = []
  const idx = []

  for (let j = 0; j <= segsY; j++) {
    const v = j / segsY
    const y = -halfH + v * m.height
    const padY = j === 0 ? -1 : j === segsY ? 1 : 0
    for (let i = 0; i <= segsZ; i++) {
      const u = i / segsZ
      const zNorm = s === -1 ? -1 + 2 * u : 1 - 2 * u
      const angle = (u - 0.5) * Math.PI
      const z = zNorm * halfD * FOLD
      const x = s * (halfW + Math.cos(angle) * bulge)
      // Analytic geometric normal of the folded leaflet spine crease.
      const nx = s * (m.thickness * FOLD)
      const nz = Math.sin(angle) * Math.PI * bulge * (s === -1 ? 1 : -1)
      const len = Math.hypot(nx, nz) || 1
      pos.push(x, y, z)
      nor.push(nx / len, 0, nz / len)
      uv.push(u, v)
      bend.push(0)
      pad.push(0, padY, i === 0 || i === segsZ ? zNorm : 0)
    }
  }

  const cols = segsZ + 1
  for (let j = 0; j < segsY; j++) {
    for (let i = 0; i < segsZ; i++) {
      const a = j * cols + i
      const b = a + 1
      const c = a + cols + 1
      const d = a + cols
      idx.push(a, b, c, a, c, d)
    }
  }

  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setAttribute('aBend', new Float32BufferAttribute(bend, 1))
  geo.setAttribute('aPad', new Float32BufferAttribute(pad, 3))
  geo.setIndex(idx)
  return geo
}

/**
 * Builds the two metallic saddle-stitch wire staples seated along the comic spine fold.
 * @param {VolumeMetrics} m
 */
function buildComicStaples(m) {
  const s = m.spineSide
  const bulge = foldBulge(m)
  const xBase = s * (m.width / 2 + bulge + 0.004)
  const stapleLen = m.height < 20 ? 0.95 : 1.15
  const wireHalfW = Math.min(0.024, Math.max(0.016, m.thickness * 0.28))
  const wireHeight = 0.022
  const parts = []

  for (const cy of m.staples) {
    const y0 = cy - stapleLen / 2
    const y1 = cy + stapleLen / 2
    const xOut = xBase + s * wireHeight
    const xIn = xBase - s * Math.min(0.015, bulge * 0.6)
    // Outer face facing along spine normal `s`
    if (s < 0) {
      parts.push(buildQuadGeo([[xOut, y0, -wireHalfW], [xOut, y0, wireHalfW], [xOut, y1, wireHalfW], [xOut, y1, -wireHalfW]], [-1, 0, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]))
    } else {
      parts.push(buildQuadGeo([[xOut, y0, wireHalfW], [xOut, y0, -wireHalfW], [xOut, y1, -wireHalfW], [xOut, y1, wireHalfW]], [1, 0, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]))
    }
    // Front & back cheeks of the wire so staples glint even at 3/4 front angles!
    parts.push(buildQuadGeo([[Math.min(xIn, xOut), y0, wireHalfW], [Math.max(xIn, xOut), y0, wireHalfW], [Math.max(xIn, xOut), y1, wireHalfW], [Math.min(xIn, xOut), y1, wireHalfW]], [0, 0, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]))
    parts.push(buildQuadGeo([[Math.max(xIn, xOut), y0, -wireHalfW], [Math.min(xIn, xOut), y0, -wireHalfW], [Math.min(xIn, xOut), y1, -wireHalfW], [Math.max(xIn, xOut), y1, -wireHalfW]], [0, 0, -1], [[0, 0], [1, 0], [1, 1], [0, 1]]))
    // Top & bottom bent legs
    parts.push(buildQuadGeo([[Math.min(xIn, xOut), y1, wireHalfW], [Math.max(xIn, xOut), y1, wireHalfW], [Math.max(xIn, xOut), y1, -wireHalfW], [Math.min(xIn, xOut), y1, -wireHalfW]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]))
    parts.push(buildQuadGeo([[Math.min(xIn, xOut), y0, -wireHalfW], [Math.max(xIn, xOut), y0, -wireHalfW], [Math.max(xIn, xOut), y0, wireHalfW], [Math.min(xIn, xOut), y0, wireHalfW]], [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]]))
  }

  return mergeSimple(parts)
}

/**
 * Builds all geometries for a thin stapled comic issue (17 x 26 cm, 3-5 mm, slight curve, staples).
 * @param {VolumeMetrics} m
 */
export function createComicGeometry(m) {
  const spine = buildComicSpine(m)
  const staples = buildComicStaples(m)
  const frontCover = buildCurvedComicSheet({
    width: m.width,
    height: m.height,
    thickness: m.thickness,
    spineSide: m.spineSide,
    curve: m.curve,
    front: true,
    hingeOrigin: true
  })
  const innerOffset = -Math.min(0.018, Math.max(0.004, (m.thickness / 2 - pageHalfDepthOf(m)) * 0.45))
  const innerCover = buildCurvedComicSheet({
    width: m.width - 0.04,
    height: m.height - 0.04,
    thickness: m.thickness,
    spineSide: m.spineSide,
    curve: m.curve,
    front: true,
    behind: true,
    hingeOrigin: true,
    zOffset: innerOffset,
    segsX: 8,
    segsY: 4
  })
  const backCover = buildCurvedComicSheet({
    width: m.width,
    height: m.height,
    thickness: m.thickness,
    spineSide: m.spineSide,
    curve: m.curve,
    front: false,
    hingeOrigin: false
  })
  const pageBlock = buildStapledPageBlock(m)
  const firstPage = buildFirstPage(m)

  return { spine, staples, frontCover, innerCover, backCover, pageBlock, firstPage }
}

/** How far round a volume its soft contact shadow reaches, in centimetres. */
const SHADE = 2.6
/**
 * The rim of the shadow a volume leaves on what is behind it: deep right behind its edge, tapering smoothly out to nothing.
 * @param {VolumeMetrics} m
 */
export function createShadowGeometry(m) {
  const [x, y, z] = [m.width / 2, m.height / 2, -m.thickness / 2 - 0.02]
  /** @type {number[]} */
  const pos = []
  /** @type {number[]} */
  const dark = []
  /** @type {number[]} */
  const idx = []
  // Round each corner in three steps, with a tight contact rim and a soft penumbra beyond it.
  const round = [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]].flatMap(([sx, sy, q]) => [0, 1, 2, 3].map((k) => ({ sx, sy, turn: (q + k / 3) * (Math.PI / 2) })))
  for (const { sx, sy, turn } of round) {
    const [cx, cy] = [Math.cos(turn), Math.sin(turn)]
    pos.push(
      sx * (x - 0.45), sy * (y - 0.45), z,
      sx * x + cx * 0.20 * SHADE, sy * y + cy * 0.20 * SHADE, z,
      sx * x + cx * 0.56 * SHADE, sy * y + cy * 0.56 * SHADE, z,
      sx * x + cx * SHADE, sy * y + cy * SHADE, z
    )
    dark.push(1, 0.70, 0.28, 0)
  }
  for (let i = 0; i < round.length; i++) for (const k of [0, 1, 2]) {
    const [a, b] = [i * 4 + k, ((i + 1) % round.length) * 4 + k]
    idx.push(a, a + 1, b + 1, a, b + 1, b)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('dark', new Float32BufferAttribute(dark, 1))
  geo.setIndex(idx)
  return geo
}
