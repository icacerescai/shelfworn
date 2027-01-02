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
 * `aBend` says how far from the spine a point is, from 0 to 1, and from these on what part of the card it is as well: one
 * more attribute would be bytes on every phone. CUT is the edge a blade left, as light as paper; WITHIN, the side of the card
 * that faces the pages.
 */
const [CUT, WITHIN] = [2, 4]

/** Gathers flat four-sided faces into one geometry, each turned to where it looks. */
function createFacets() {
  /** @type {{ pos: number[], nor: number[], uv: number[], bend: number[], idx: number[] }} */
  const all = { pos: [], nor: [], uv: [], bend: [], idx: [] }
  return {
    /** @param {number[][]} pts its corners, in order @param {number[]} n where it looks @param {number[][]} uvs @param {number[]} bends */
    add(pts, n, uvs, bends) {
      const at = all.bend.length
      const [a, b, c] = pts
      const [e, f] = [b.map((v, i) => v - a[i]), c.map((v, i) => v - a[i])]
      const turned = (e[1] * f[2] - e[2] * f[1]) * n[0] + (e[2] * f[0] - e[0] * f[2]) * n[1] + (e[0] * f[1] - e[1] * f[0]) * n[2] < 0
      for (const p of pts) all.pos.push(...p)
      for (const t of uvs) all.uv.push(...t)
      for (let i = 0; i < pts.length; i++) all.nor.push(...n)
      all.bend.push(...bends)
      for (let i = 2; i < pts.length; i++) all.idx.push(at, ...(turned ? [at + i, at + i - 1] : [at + i - 1, at + i]))
    },
    done() {
      const geo = new BufferGeometry()
      geo.setAttribute('position', new Float32BufferAttribute(all.pos, 3))
      geo.setAttribute('normal', new Float32BufferAttribute(all.nor, 3))
      geo.setAttribute('uv', new Float32BufferAttribute(all.uv, 2))
      geo.setAttribute('aBend', new Float32BufferAttribute(all.bend, 1))
      geo.setAttribute('aPad', new Float32BufferAttribute(new Float32Array(all.pos.length), 3))
      geo.setIndex(all.idx)
      return geo
    }
  }
}

/**
 * The head and the tail of a piece of card: its cut edge, and what is seen of its inner side down to the pages.
 * @param {ReturnType<typeof createFacets>} facets @param {{ out: number[], in: number[], u: number, bend: number }[]} line the card from above, `[x, z]` of its outer and its inner side
 * @param {number} halfH @param {number} [deep] how far down to the pages its inner side is seen, 0 when something else is there @param {number[]} [ends] the tail, -1, the head, 1, or both
 */
function addCut(facets, line, halfH, deep = 0, ends = [-1, 1]) {
  for (const up of ends) for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]]
    const [y, v] = [up * halfH, up < 0 ? 0 : 1]
    const uvs = [[a.u, v], [b.u, v], [b.u, v], [a.u, v]]
    facets.add([[a.out[0], y, a.out[1]], [b.out[0], y, b.out[1]], [b.in[0], y, b.in[1]], [a.in[0], y, a.in[1]]], [0, up, 0], uvs, [a.bend, b.bend, b.bend, a.bend].map((t) => t + CUT))
    if (!deep) continue
    const low = up * (halfH - deep)
    // It looks away from the outer side.
    const [x, z] = [b.in[1] - a.in[1], a.in[0] - b.in[0]]
    const way = Math.sign(x * (a.in[0] + b.in[0] - a.out[0] - b.out[0]) + z * (a.in[1] + b.in[1] - a.out[1] - b.out[1])) / Math.hypot(x, z)
    facets.add([[a.in[0], y, a.in[1]], [b.in[0], y, b.in[1]], [b.in[0], low, b.in[1]], [a.in[0], low, a.in[1]]], [x * way, 0, z * way], uvs, [a.bend, b.bend, b.bend, a.bend].map((t) => t + WITHIN))
  }
}

/** How thick the card or the paper of a volume's cover is, its jacket with it. In a glued one the pages fill all there is between both. @param {VolumeMetrics} m */
export function cardOf(m) {
  const room = m.thickness / 2 - pageHalfDepthOf(m)
  return m.binding === 'stapled' ? Math.min(0.018, Math.max(0.004, room * 0.45)) : room
}

/**
 * The spine of a glued volume from above: flat, hardly crowned, between two small folds where the card turns to the covers.
 * `out` is how far each point is from the hinge, away from the pages. `from`: where the pages end.
 * @param {VolumeMetrics} m
 */
function spineSection(m) {
  const halfD = m.thickness / 2
  const card = cardOf(m)
  const crown = Math.min(0.14, Math.max(0.05, m.thickness * 0.085))
  const [wide, deep] = [crown * 0.8, Math.min(0.1, m.thickness * 0.22)]
  const flat = halfD - deep
  /** @type {{ out: number, z: number, nx: number, nz: number, inOut: number, inZ: number }[]} */
  const side = [0, 1, 2, 3].map((k) => {
    const turn = (k / 3) * (Math.PI / 2)
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)]
    // Where the fold ends the spine still leans a little to its middle.
    const lean = k === 3 ? (crown - wide) / flat : 0
    const [nx, nz] = [sin * deep, cos * wide + lean * deep]
    const long = Math.hypot(nx, nz)
    return { out: sin * wide, z: flat + cos * deep, nx: nx / long, nz: nz / long, inOut: Math.min(0, wide - card) + sin * Math.max(0, wide - card), inZ: Math.max(flat - card * 0.2, flat + cos * deep - card) }
  })
  side[0].inOut = 0
  // The glue fills what the crown leaves between the card and the pages, which are cut straight.
  const middle = { out: crown, z: 0, nx: 1, nz: 0, inOut: wide - card, inZ: 0 }
  return { from: wide - card, points: [...side, middle, ...side.map((p) => ({ ...p, z: -p.z, nz: -p.nz, inZ: -p.inZ })).reverse()] }
}

/** Where the columns of a cover are, from the spine, 0, to the fore-edge, 1: closer together by the spine. @param {number} segs */
const columnsOf = (segs) => [...Array.from({ length: segs }, (_, i) => (i / segs < 0.15 ? (i / segs) * 0.55 : i / segs)), 0.982, 1]

/**
 * Builds a softly beveled cover panel (manga front cover or back cover) with rounded outer bevels
 * so specular sheen rolls naturally along the paper jacket folds instead of snapping on sharp edges.
 * Coordinates are in pivot space when `hingeOrigin` is true (x = 0 at spine hinge, extending towards `-spineSide * width`).
 * @param {{ width: number, height: number, thickness: number, card: number, spineSide: -1 | 1, bevel: number, front: boolean, hingeOrigin: boolean, segsX?: number }} o `card`: how thick it is
 */
function buildSoftCover({ width, height, thickness, card, spineSide, bevel, front, hingeOrigin, segsX = 8 }) {
  const dir = -spineSide // direction from spine toward fore-edge (+1 for LTR, -1 for RTL)
  const xStart = hingeOrigin ? 0 : spineSide * (width / 2)
  const halfH = height / 2
  const zFace = front ? 0 : -thickness / 2
  const zSign = front ? 1 : -1

  // Build subdivided front/back surface with smooth micro-bevel at top, bottom, and fore-edge
  const pos = []
  const nor = []
  /** @type {number[]} */
  const uv = []
  const bend = []
  const pad = []
  const idx = []

  // Profile steps along width (from spine hinge t=0 to fore-edge t=1, with a crisp 2mm folded jacket lip at the fore-edge)
  const xs = columnsOf(segsX)
  // Soft rounded top/bottom margin steps: between them it is straight, and more would not be seen
  const ys = [0, 0.012, 0.988, 1]

  for (let j = 0; j < ys.length; j++) {
    const vy = ys[j]
    const y = -halfH + vy * height
    // At the head and the tail the card is cut, not folded: only the light turns there
    const edgeY = vy === 0 ? -1 : vy === 1 ? 1 : 0
    for (let i = 0; i < xs.length; i++) {
      const ux = xs[i]
      const x = xStart + dir * (ux * width)
      const edgeX = i === xs.length - 1 ? 1 : 0
      const padX = i === 0 ? -dir : edgeX * dir
      const drop = edgeX * bevel * 0.65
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
  for (let j = 0; j < ys.length - 1; j++) {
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

  const facets = createFacets()
  addCut(facets, xs.map((ux, i) => {
    const drop = i === cols - 1 ? bevel * 0.65 : 0
    const x = xStart + dir * ux * width
    return { out: [x, zFace - zSign * drop], in: [x, zFace - zSign * Math.max(card, drop + 0.006)], u: uv[i * 2], bend: ux }
  }), halfH)
  // The front has its own board inside; the back shows its card there.
  if (!front) {
    const [x0, x1, z] = [xStart, xStart + dir * width, zFace + card]
    facets.add([[x0, -halfH, z], [x1, -halfH, z], [x1, halfH, z], [x0, halfH, z]], [0, 0, 1], [[uv[0], 0], [uv[(cols - 1) * 2], 0], [uv[(cols - 1) * 2], 1], [uv[0], 1]], [WITHIN, WITHIN + 1, WITHIN + 1, WITHIN])
  }
  // First what lies under the soft outline of the face
  return mergeSimple([facets.done(), geo])
}

/**
 * Builds the spine of a glued volume: the same card as its covers, from the fold of one to that of the other, cut at the head and
 * the tail, with the pages glued to it.
 * UV.x runs 0..1 across the spine width (left-to-right when viewed straight on) for both LTR and RTL!
 * @param {VolumeMetrics} m
 */
function buildMangaSpine(m) {
  // Only by its ends does the light turn.
  const rows = [0, 0.25, 0.75, 1]
  const [halfW, halfH, halfD] = [m.width / 2, m.height / 2, m.thickness / 2]
  const s = m.spineSide // -1 for LTR (left), +1 for RTL (right)
  const card = cardOf(m)
  const { points } = spineSection(m)
  // u = 0..1 from visual left to visual right when looking straight at the spine: the front is at its right for LTR, and at its left for RTL.
  const line = s === -1 ? points.toReversed() : points
  const across = (/** @type {number} */ z) => 0.5 - (s * z) / (2 * halfD)

  const [pos, nor, uv, bend, pad, idx] = /** @type {number[][]} */ ([[], [], [], [], [], []])
  for (const v of rows) {
    const up = v === 0 ? -1 : v === 1 ? 1 : 0
    for (const { out, z, nx, nz } of line) {
      const long = Math.hypot(1, 0.25 * up * nx)
      pos.push(s * (halfW + out), -halfH + v * m.height, z)
      nor.push((s * nx) / long, (0.25 * up * nx) / long, nz / long)
      uv.push(across(z), v)
      bend.push(0)
      pad.push(0, up, 0)
    }
  }
  const cols = line.length
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i
    // u goes to the viewer's right and v up in both, so this is always the outer side.
    idx.push(a, a + 1, a + cols + 1, a, a + cols + 1, a + cols)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(nor, 3))
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geo.setAttribute('aBend', new Float32BufferAttribute(bend, 1))
  geo.setAttribute('aPad', new Float32BufferAttribute(pad, 3))
  geo.setIndex(idx)

  const facets = createFacets()
  addCut(facets, line.map((p) => ({ out: [s * (halfW + p.out), p.z], in: [s * (halfW + p.inOut), p.inZ], u: across(p.z), bend: 0 })), halfH, m.pageInsetY)
  // As the cover opens the card goes on turning at its hinge: this is what is there between the cover and the first page.
  const [x, inner, u] = [s * halfW, s * (halfW - card), across(halfD)]
  const same = [[u, 0], [u, 0], [u, 1], [u, 1]]
  const edge = halfD - 0.004 // not on the very line where the covers meet the spine
  facets.add([[x, -halfH, halfD - card], [x, -halfH, edge], [x, halfH, edge], [x, halfH, halfD - card]], [-s, 0, 0], same, [WITHIN, WITHIN, WITHIN, WITHIN])
  for (const up of [-1, 1]) {
    const y = up * (halfH - 0.003)
    const end = [u, up < 0 ? 0 : 1]
    facets.add([[x, y, halfD], [inner, y, halfD], [inner, y, halfD - card], [x, y, halfD - card]], [0, up, 0], [end, end, end, end], [CUT, CUT, CUT, CUT])
  }
  return mergeSimple([facets.done(), geo])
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
  const xSpine = s * (halfW + spineSection(m).from + 0.002)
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
  const zIn = -cardOf(m)
  const zFlap = -Math.min(0.068, m.thickness * 0.18)

  // Inner cover board (visible from spine to where flap tucks in)
  const xB = dir * w
  const steps = columnsOf(8)
  const board = createFacets()
  for (let i = 1; i < steps.length; i++) {
    const [a, b] = [steps[i - 1], steps[i]]
    const [xa, xb] = [dir * a * w, dir * b * w]
    const [ua, ub] = dir > 0 ? [1 - a, 1 - b] : [a, b]
    board.add([[xa, -halfH, zIn], [xb, -halfH, zIn], [xb, halfH, zIn], [xa, halfH, zIn]], [0, 0, -1], [[ua, 0], [ub, 0], [ub, 1], [ua, 1]], [a, b, b, a])
  }
  const innerBoard = board.done()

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
 * Where the first page lies on the whole side of an open volume, by parts of it, from the left and from the top: the paper is a
 * little smaller than its cover, so what is printed on it is cut to that, and not squeezed into it.
 * @param {VolumeMetrics} m @returns {{ x: number, y: number, width: number, height: number }}
 */
export function sheetIn(m) {
  const [spine, fore, top] = [(m.binding === 'stapled' ? -m.pageInsetX : spineSection(m).from) / m.width, m.pageInsetX / m.width, m.pageInsetY / m.height]
  return { x: m.spineSide < 0 ? -spine : fore, y: top, width: 1 + spine - fore, height: 1 - top * 2 }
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
  const xSpine = s * (halfW + spineSection(m).from)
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
    card: cardOf(m),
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
    card: cardOf(m),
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
export const FOLD = 0.8

/** Fold bulge for a stapled leaflet's spine crease, shared between the fold mesh and the two wire staples. @param {VolumeMetrics} m */
const foldBulge = (m) => Math.max(0.012, Math.min(0.042, m.thickness * 0.22))

/** How far in front of its middle the cover of a volume turns as it opens: where it meets the spine, or the fold. @param {VolumeMetrics} m */
export const hingeDepthOf = (m) => (m.thickness / 2) * (m.binding === 'stapled' ? FOLD : 1)

/** Organic sheet bow and corner flutter shared by covers and recessed inner sheets of a stapled leaflet. @param {number} u @param {number} v @param {number} curve */
const curveWave = (u, v, curve) =>
  Math.sin(u * Math.PI) * curve * (0.78 + 0.22 * Math.cos((v - 0.5) * Math.PI))
  + u * u * Math.sin((v - 0.5) * Math.PI) * curve * 0.25

/** Half of what a stapled leaflet is thick so far from its fold, where it is pinched. @param {number} u @param {number} thickness */
const sheetHalf = (u, thickness) => (thickness / 2) * (FOLD + (1 - FOLD) * Math.sqrt(Math.min(1, u / 0.07))) * (1 - 0.10 * u)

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

  // At the head and the tail the sheets fill all there is between both covers, and go on, round, into their fold.
  const sheet = cardOf(m)
  const at = [uAtX(xSpine), 1 / 12, 3 / 12, 6 / 12, 9 / 12, uFore].map((u) => ({ u, x: s * halfW + dir * u * m.width, half: sheetHalf(u, m.thickness) - sheet, t: dir > 0 ? u : 1 - u }))
  const facets = createFacets()
  for (const up of [-1, 1]) {
    const y = up * yTop
    const v = vAtY(y)
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]]
      const [wa, wb] = [curveWave(a.u, v, m.curve), curveWave(b.u, v, m.curve)]
      facets.add([[a.x, y, wa + a.half], [b.x, y, wb + b.half], [b.x, y, wb - b.half], [a.x, y, wa - a.half]], [0, up, 0], [[0, a.t], [0, b.t], [1, b.t], [1, a.t]], [0, 0, 0, 0])
    }
    const [{ x, half, t }] = at
    const ring = Array.from({ length: 6 }, (_, i) => (i / 5) * Math.PI)
    const [out, deep] = [foldBulge(m) - sheet, (m.thickness / 2) * FOLD - sheet]
    facets.add([[x, y, half], ...ring.map((a) => [s * (halfW + Math.sin(a) * out), y, Math.cos(a) * deep]), [x, y, -half]], [0, up, 0], [[0, t], ...ring.map((a) => [0.5 - 0.5 * Math.cos(a), t]), [1, t]], Array(8).fill(0))
  }
  quads.push(facets.done())
  return mergeSimple(quads)
}

/**
 * Builds a supple, slightly curved comic sheet (front cover, back cover, or interior cover)
 * with saddle-stitch spine pillowing and a gentle deterministic paper curve.
 * @param {{ width: number, height: number, thickness: number, spineSide: -1 | 1, curve: number, front: boolean, hingeOrigin: boolean, zOffset?: number, behind?: boolean, sheet?: number, deep?: number, segsX?: number, segsY?: number }} o `behind`: the other side of that same sheet; `sheet`: how thick it is, for its cut edges to be seen, and `deep`, how far down to the pages its inner side is
 */
function buildCurvedComicSheet({ width, height, thickness, spineSide, curve, front, hingeOrigin, zOffset = 0, behind = false, sheet = 0, deep = 0, segsX = 12, segsY = 8 }) {
  const dir = -spineSide
  const xStart = hingeOrigin ? 0 : spineSide * (width / 2)
  const halfH = height / 2

  const pos = []
  const nor = []
  const uv = []
  const bend = []
  const pad = []
  const idx = []

  const zAt = (/** @type {number} */ u, /** @type {number} */ v) => {
    // Saddle-stitch pinched spine profile: rounds cleanly into the folded spine at u = 0
    return (front ? 1 : -1) * sheetHalf(u, thickness) + curveWave(u, v, curve) + zOffset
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
  if (!sheet) return geo

  const facets = createFacets()
  // The back never bows: half as many are enough.
  const parts = front ? segsX : segsX / 2
  for (const v of [0, 1]) addCut(facets, Array.from({ length: parts + 1 }, (_, i) => {
    const u = i / parts
    const [x, z] = [xStart + dir * u * width, zAt(u, v)]
    return { out: [x, z], in: [x, z + (front ? -sheet : sheet)], u: front === (spineSide === -1) ? u : 1 - u, bend: u }
  }), halfH, deep, [v * 2 - 1])
  return mergeSimple([facets.done(), geo])
}

/**
 * Builds the fold of a stapled leaflet: the paper of its cover going round its sheets, cut at the head and the tail.
 * @param {VolumeMetrics} m
 */
function buildComicSpine(m) {
  const segsZ = 5
  const segsY = 1
  const halfW = m.width / 2
  const halfH = m.height / 2
  const halfD = m.thickness / 2
  const s = m.spineSide
  const bulge = foldBulge(m)

  // Half an oval from one cover to the other: u from the viewer's left to the right, as in a glued spine.
  const deep = halfD * FOLD
  const ring = Array.from({ length: segsZ + 1 }, (_, i) => {
    const angle = (i / segsZ - 0.5) * Math.PI
    const [out, side] = [Math.cos(angle), Math.sin(angle) * -s]
    const long = Math.hypot(out * deep, side * bulge)
    return { x: s * (halfW + out * bulge), z: side * deep, nx: (s * out * deep) / long, nz: (side * bulge) / long, u: (Math.sin(angle) + 1) / 2, out, side }
  })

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
      const { x, z, nx, nz, u } = ring[i]
      pos.push(x, y, z)
      nor.push(nx, 0, nz)
      uv.push(u, v)
      bend.push(0)
      pad.push(0, padY, 0)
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

  const sheet = cardOf(m)
  const facets = createFacets()
  addCut(facets, ring.map(({ x, z, u, out, side }) => ({ out: [x, z], in: [s * (halfW + out * (bulge - sheet)), side * (deep - sheet)], u, bend: 0 })), halfH, m.pageInsetY)
  // Down in the gutter of an open one, between its cover and the first page.
  const top = halfH - m.pageInsetY
  const [x, x0, x1, z] = [s * halfW, s * (halfW - m.pageInsetX), s * (halfW + bulge * 0.6), deep - sheet - 0.001]
  const same = [[0.5, 0], [0.5, 0], [0.5, 1], [0.5, 1]]
  const within = [WITHIN, WITHIN, WITHIN, WITHIN]
  facets.add([[x0, -top, z], [x1, -top, z], [x1, top, z], [x0, top, z]], [0, 0, 1], same, within)
  const edge = deep - sheet * 0.2 // not on the very line where the cover meets the fold
  facets.add([[x, -halfH, z], [x, -halfH, edge], [x, halfH, edge], [x, halfH, z]], [-s, 0, 0], same, within)
  return mergeSimple([facets.done(), geo])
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
    hingeOrigin: true,
    zOffset: -hingeDepthOf(m),
    sheet: cardOf(m)
  })
  const innerCover = buildCurvedComicSheet({
    width: m.width,
    height: m.height,
    thickness: m.thickness,
    spineSide: m.spineSide,
    curve: m.curve,
    front: true,
    behind: true,
    hingeOrigin: true,
    zOffset: -hingeDepthOf(m) - cardOf(m),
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
    hingeOrigin: false,
    sheet: cardOf(m),
    deep: m.pageInsetY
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
