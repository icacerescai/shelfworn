// A small path tracer, for the rooms behind the shelf: boxes, balls and upright tubes, lit by real lamps and by what bounces off
// the walls, through a lens that is focused on the shelf, so the room comes out of focus as it does in a photograph.
// Runs on the processor, in threads. Nothing but numbers goes in: no picture from anywhere.
import { cpus, constants, setPriority } from 'node:os'
import { fileURLToPath } from 'node:url'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'

/** @typedef {[number, number, number]} V3 */
/** `albedo`: what it gives back of each colour; `glow`: light of its own, only for who looks at it. @typedef {{ albedo: V3, glow?: V3 }} Paint */
/** `turn`: round the upright, in degrees; `lean`: towards the eye. `seen`: only the eye sees it, light goes through. @typedef {{ kind: 'box' | 'ball' | 'tube', at: V3, half: V3, turn?: number, lean?: number, paint: Paint, seen?: boolean, of?: number }} Thing */
/** What lights the room: a ball nobody sees. `of`, as in a thing that glows: which picture its light goes to, when each source has its own. @typedef {{ at: V3, radius: number, power: V3, of?: number }} Lamp */
/** `fov`: upright; `focus`: how far it is sharp; `lens`: its radius, all in metres. @typedef {{ things: Thing[], lamps: Lamp[], eye: V3, down: number, fov: number, focus: number, lens: number, air: V3, apart?: number }} Room `apart`: how many pictures, one for each source; added together they are the room */

const DEG = Math.PI / 180
const BOX = 0, BALL = 1, TUBE = 2

/** @param {Room} room */
function compile(room) {
  const n = room.things.length
  const F = 28 // numbers a thing has: the last, where its glow goes
  const d = new Float64Array(n * F)
  const kinds = new Uint8Array(n), seen = new Uint8Array(n)
  const lo = new Float64Array(n * 3), hi = new Float64Array(n * 3)
  room.things.forEach((t, i) => {
    const [cy, sy, cx, sx] = [Math.cos((t.turn ?? 0) * DEG), Math.sin((t.turn ?? 0) * DEG), Math.cos((t.lean ?? 0) * DEG), Math.sin((t.lean ?? 0) * DEG)]
    // Its own ways, as rows: turned round the upright after leaning.
    const m = [cy, 0, -sy, sy * sx, cx, cy * sx, sy * cx, -sx, cy * cx]
    kinds[i] = t.kind === 'box' ? BOX : t.kind === 'ball' ? BALL : TUBE
    seen[i] = t.seen ? 1 : 0
    d.set([...t.at, ...t.half, ...m, ...t.paint.albedo, ...(t.paint.glow ?? [0, 0, 0])], i * F)
    d[i * F + F - 1] = t.of ?? 0
    for (let k = 0; k < 3; k++) {
      const r = t.kind === 'ball' ? t.half[0] : Math.abs(m[k]) * t.half[0] + Math.abs(m[3 + k]) * t.half[1] + Math.abs(m[6 + k]) * t.half[2]
      lo[i * 3 + k] = t.at[k] - r - 1e-6
      hi[i * 3 + k] = t.at[k] + r + 1e-6
    }
  })
  // Boxes of boxes.
  /** @type {number[]} */
  const nodes = []
  const order = Array.from({ length: n }, (_, i) => i)
  /** @param {number} from @param {number} to @returns {number} */
  function build(from, to) {
    const at = nodes.length
    const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
      b[k] = Math.min(b[k], lo[order[i] * 3 + k])
      b[3 + k] = Math.max(b[3 + k], hi[order[i] * 3 + k])
    }
    nodes.push(...b, 0, 0)
    if (to - from <= 2) {
      nodes[at + 6] = -(from + 1)
      nodes[at + 7] = to - from
      return at
    }
    // Where the two halves have the least surface for what is in them: long boards would be in everybody's way.
    let least = Infinity, middle = (from + to) >> 1
    let best = order.slice(from, to)
    for (let k = 0; k < 3; k++) {
      const part = order.slice(from, to).sort((p, q) => lo[p * 3 + k] + hi[p * 3 + k] - lo[q * 3 + k] - hi[q * 3 + k])
      const grow = (/** @type {number[]} */ list) => {
        const c = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]
        return list.map((i) => {
          for (let a = 0; a < 3; a++) {
            c[a] = Math.min(c[a], lo[i * 3 + a])
            c[3 + a] = Math.max(c[3 + a], hi[i * 3 + a])
          }
          const [w, h, z] = [c[3] - c[0], c[4] - c[1], c[5] - c[2]]
          return w * h + h * z + z * w
        })
      }
      const [first, last] = [grow(part), grow([...part].reverse()).reverse()]
      for (let i = 1; i < part.length; i++) {
        const cost = first[i - 1] * i + last[i] * (part.length - i)
        if (cost < least) [least, middle, best] = [cost, from + i, part]
      }
    }
    best.forEach((v, i) => (order[from + i] = v))
    build(from, middle)
    nodes[at + 6] = build(middle, to)
    return at
  }
  build(0, n)
  return { d, F, kinds, seen, nodes: Float64Array.from(nodes), order: Int32Array.from(order) }
}

/** @param {Room} room @param {{ width: number, height: number, from: number, to: number, rays: number, seed: number }} how @returns {Float32Array} */
export function trace(room, { width, height, from, to, rays, seed }) {
  const { d, F, kinds, seen, nodes, order } = compile(room)
  // What the functions share is in arrays: a number of theirs that changes would be made anew each time.
  const dice = Int32Array.of((seed * 2654435761) | 0 || 1)
  const random = () => {
    let s = dice[0]
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    dice[0] = s
    return (s >>> 0) / 4294967296
  }
  let hitI = -1
  /** How far the last thing hit is, and which way its face looks. */
  const at4 = new Float64Array(4)
  const stack = new Int32Array(64)
  /** The first thing on the way. @param {boolean} eye whether what only the eye sees counts @param {boolean} any whether any will do */
  function hit(/** @type {number} */ ox, /** @type {number} */ oy, /** @type {number} */ oz, /** @type {number} */ dx, /** @type {number} */ dy, /** @type {number} */ dz, /** @type {number} */ most, eye = false, any = false) {
    let hitT = most, found = -1, nx = 0, ny = 0, nz = 0
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz
    let top = 0
    stack[top++] = 0
    while (top) {
      const at = stack[--top]
      const x0 = (nodes[at + (ix < 0 ? 3 : 0)] - ox) * ix, y0 = (nodes[at + (iy < 0 ? 4 : 1)] - oy) * iy, z0 = (nodes[at + (iz < 0 ? 5 : 2)] - oz) * iz
      const x1 = (nodes[at + (ix < 0 ? 0 : 3)] - ox) * ix, y1 = (nodes[at + (iy < 0 ? 1 : 4)] - oy) * iy, z1 = (nodes[at + (iz < 0 ? 2 : 5)] - oz) * iz
      let near = x0 > y0 ? x0 : y0
      if (z0 > near) near = z0
      let far = x1 < y1 ? x1 : y1
      if (z1 < far) far = z1
      if (far < near || far < 0 || near > hitT) continue
      const says = nodes[at + 6]
      if (says >= 0) {
        // The half that is nearer along the way is looked at first.
        const a = at + 8
        const k = (nodes[a] + nodes[a + 3] - nodes[says] - nodes[says + 3]) * dx + (nodes[a + 1] + nodes[a + 4] - nodes[says + 1] - nodes[says + 4]) * dy + (nodes[a + 2] + nodes[a + 5] - nodes[says + 2] - nodes[says + 5]) * dz
        stack[top++] = k > 0 ? a : says
        stack[top++] = k > 0 ? says : a
        continue
      }
      for (let j = -says - 1, end = j + nodes[at + 7]; j < end; j++) {
        const i = order[j]
        if (seen[i] && !eye) continue
        const o = i * F
        const px = ox - d[o], py = oy - d[o + 1], pz = oz - d[o + 2]
        if (kinds[i] === BALL) {
          const r = d[o + 3]
          const b = px * dx + py * dy + pz * dz, c = px * px + py * py + pz * pz - r * r
          const q = b * b - c
          if (q < 0) continue
          const w = Math.sqrt(q)
          const t = -b - w > 1e-5 ? -b - w : -b + w
          if (t < 1e-5 || t >= hitT) continue
          hitT = t
          found = i
          nx = (px + dx * t) / r; ny = (py + dy * t) / r; nz = (pz + dz * t) / r
          if (any) return true
          continue
        }
        const lx = d[o + 6] * px + d[o + 7] * py + d[o + 8] * pz, ly = d[o + 9] * px + d[o + 10] * py + d[o + 11] * pz, lz = d[o + 12] * px + d[o + 13] * py + d[o + 14] * pz
        const ex = d[o + 6] * dx + d[o + 7] * dy + d[o + 8] * dz, ey = d[o + 9] * dx + d[o + 10] * dy + d[o + 11] * dz, ez = d[o + 12] * dx + d[o + 13] * dy + d[o + 14] * dz
        let t = -1, ax = 0, ay = 0, az = 0
        const hy = d[o + 4]
        if (kinds[i] === BOX) {
          const hx = d[o + 3], hz = d[o + 5]
          const tx = (-Math.sign(ex || 1) * hx - lx) / ex, ty = (-Math.sign(ey || 1) * hy - ly) / ey, tz = (-Math.sign(ez || 1) * hz - lz) / ez
          const fx = (Math.sign(ex || 1) * hx - lx) / ex, fy = (Math.sign(ey || 1) * hy - ly) / ey, fz = (Math.sign(ez || 1) * hz - lz) / ez
          const a = Math.max(tx, ty, tz), b = Math.min(fx, fy, fz)
          if (!(b >= a) || b < 1e-5) continue
          if (a > 1e-5) {
            t = a
            if (a === tx) ax = -Math.sign(ex)
            else if (a === ty) ay = -Math.sign(ey)
            else az = -Math.sign(ez)
          } else {
            t = b
            if (b === fx) ax = -Math.sign(ex)
            else if (b === fy) ay = -Math.sign(ey)
            else az = -Math.sign(ez)
          }
        } else {
          // A tube, its upper end as wide as `half.z` and its lower as `half.x`.
          const r0 = d[o + 3], k = (d[o + 5] - r0) / (2 * hy)
          const r = r0 + k * (ly + hy)
          const a = ex * ex + ez * ez - k * k * ey * ey, b = lx * ex + lz * ez - r * k * ey, c = lx * lx + lz * lz - r * r
          const q = b * b - a * c
          if (q >= 0 && Math.abs(a) > 1e-12) {
            const w = Math.sqrt(q)
            const first = a > 0 ? (-b - w) / a : (-b + w) / a
            for (let turn = 0; turn < 2; turn++) {
              const v = turn ? (-2 * b) / a - first : first
              const y = ly + ey * v
              if (v > 1e-5 && Math.abs(y) <= hy) {
                t = v
                const gx = lx + ex * v, gz = lz + ez * v
                const g = Math.sqrt(gx * gx + gz * gz) || 1
                ax = gx / g; ay = -k; az = gz / g
                break
              }
            }
          }
          for (let end = -hy, turn = 0; turn < 2; end = hy, turn++) {
            const v = (end - ly) / ey, wide = end < 0 ? r0 : d[o + 5]
            if (v > 1e-5 && (t < 0 || v < t) && (lx + ex * v) ** 2 + (lz + ez * v) ** 2 <= wide * wide) {
              t = v
              ax = 0; ay = end < 0 ? -1 : 1; az = 0
            }
          }
        }
        if (t < 1e-5 || t >= hitT) continue
        hitT = t
        found = i
        nx = d[o + 6] * ax + d[o + 9] * ay + d[o + 12] * az
        ny = d[o + 7] * ax + d[o + 10] * ay + d[o + 13] * az
        nz = d[o + 8] * ax + d[o + 11] * ay + d[o + 14] * az
        if (any) return true
      }
    }
    hitI = found
    at4[0] = hitT; at4[1] = nx; at4[2] = ny; at4[3] = nz
    return found >= 0
  }

  const apart = room.apart ?? 1
  const out = new Float32Array(width * (to - from) * 3 * apart)
  /** What each picture has of this ray, and of all of this point's. */
  const path = new Float64Array(apart * 3), point = new Float64Array(apart * 3)
  const tan = Math.tan((room.fov * DEG) / 2)
  const [cd, sd] = [Math.cos(room.down * DEG), Math.sin(room.down * DEG)]
  const { lamps, air } = room
  for (let y = from; y < to; y++) for (let x = 0; x < width; x++) {
    point.fill(0)
    for (let i = 0; i < rays; i++) {
      const u = (((x + random()) / width) * 2 - 1) * tan * (width / height), v = (1 - ((y + random()) / height) * 2) * tan
      // From somewhere on the lens to the same point of what is sharp.
      const a = random() * 2 * Math.PI, q = Math.sqrt(random()) * room.lens
      const [lx, ly] = [Math.cos(a) * q, Math.sin(a) * q]
      let dx = u * room.focus - lx, dy = v * room.focus - ly, dz = -room.focus
      ;[dy, dz] = [dy * cd + dz * sd, dz * cd - dy * sd]
      let l = Math.sqrt(dx * dx + dy * dy + dz * dz)
      dx /= l; dy /= l; dz /= l
      let ox = room.eye[0] + lx, oy = room.eye[1] + ly * cd, oz = room.eye[2] - ly * sd
      let [tr, tg, tb] = [1, 1, 1]
      path.fill(0)
      for (let bounce = 0; bounce < 4; bounce++) {
        if (!hit(ox, oy, oz, dx, dy, dz, 1e9, bounce === 0)) {
          path[0] += tr * air[0]; path[1] += tg * air[1]; path[2] += tb * air[2]
          break
        }
        const o = hitI * F, hitT = at4[0]
        if (bounce === 0) {
          const to = d[o + F - 1] * 3
          path[to] += d[o + 18]; path[to + 1] += d[o + 19]; path[to + 2] += d[o + 20]
        }
        if (seen[hitI]) break
        let mx = at4[1], my = at4[2], mz = at4[3]
        const facing = Math.sqrt(mx * mx + my * my + mz * mz) * (mx * dx + my * dy + mz * dz > 0 ? -1 : 1)
        mx /= facing; my /= facing; mz /= facing
        ox += dx * hitT + mx * 1e-4; oy += dy * hitT + my * 1e-4; oz += dz * hitT + mz * 1e-4
        tr *= d[o + 15]; tg *= d[o + 16]; tb *= d[o + 17]
        // All the lamps where the eye looks; of what bounces, one of them, and it counts for all.
        const chosen = bounce ? Math.floor(random() * lamps.length) : -1
        for (let j = bounce ? chosen : 0; j < (bounce ? chosen + 1 : lamps.length); j++) {
          const lamp = lamps[j], share = bounce ? lamps.length : 1
          const z = random() * 2 - 1, w = random() * 2 * Math.PI, c = Math.sqrt(1 - z * z) * lamp.radius
          let qx = lamp.at[0] + Math.cos(w) * c - ox, qy = lamp.at[1] + z * lamp.radius - oy, qz = lamp.at[2] + Math.sin(w) * c - oz
          const far = Math.sqrt(qx * qx + qy * qy + qz * qz)
          qx /= far; qy /= far; qz /= far
          const lit = mx * qx + my * qy + mz * qz
          if (lit <= 0 || hit(ox, oy, oz, qx, qy, qz, far - 1e-3, false, true)) continue
          let k = (share * lit) / Math.max(far * far, 0.01)
          // What bounced close to a lamp is rare and very bright: a spark in the picture. It is held back.
          if (bounce) k = Math.min(k, 1.2 / Math.max(tr * lamp.power[0], tg * lamp.power[1], tb * lamp.power[2], 1e-6))
          const to = (lamp.of ?? 0) * 3
          path[to] += tr * lamp.power[0] * k; path[to + 1] += tg * lamp.power[1] * k; path[to + 2] += tb * lamp.power[2] * k
        }
        const live = Math.max(tr, tg, tb)
        if (bounce > 1) {
          if (random() > live) break
          tr /= live; tg /= live; tb /= live
        }
        // Any way off it, more often straight.
        const w = random() * 2 * Math.PI, z = random() * 2 - 1, c = Math.sqrt(1 - z * z)
        dx = mx + Math.cos(w) * c; dy = my + Math.sin(w) * c; dz = mz + z
        l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
        dx /= l; dy /= l; dz /= l
      }
      for (let c = 0; c < path.length; c++) point[c] += Math.min(path[c], 12)
    }
    // One picture after another, each whole.
    for (let of = 0; of < apart; of++) for (let c = 0; c < 3; c++) out[((of * (to - from) + y - from) * width + x) * 3 + c] = point[of * 3 + c] / rays
  }
  return out
}

/** The light of each pixel, from the top; of a room whose sources are apart, one picture after another. @param {Room} room @param {{ width: number, height: number, rays: number, threads?: number }} how */
export async function render(room, { width, height, rays, threads = Math.max(2, Math.min(8, cpus().length >> 1)) }) {
  const apart = room.apart ?? 1
  const all = new Float32Array(width * height * 3 * apart)
  const ROWS = 6
  let next = 0
  await Promise.all(Array.from({ length: threads }, () => new Promise((resolve, reject) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { room, width, height, rays } })
    const give = () => {
      if (next >= height) return void worker.terminate().then(resolve)
      worker.postMessage({ from: next, to: Math.min(height, next += ROWS) })
    }
    worker.on('message', ({ from, part }) => {
      const one = part.length / apart
      for (let of = 0; of < apart; of++) all.set(part.subarray(of * one, (of + 1) * one), (of * height + from) * width * 3)
      give()
    })
    worker.on('error', reject)
    give()
  })))
  return all
}

if (!isMainThread && workerData?.room) {
  setPriority(constants.priority.PRIORITY_LOW)
  parentPort?.on('message', ({ from, to }) => {
    const part = trace(workerData.room, { ...workerData, from, to, seed: from * 7919 + 13 })
    parentPort?.postMessage({ from, part }, [/** @type {ArrayBuffer} */ (part.buffer)])
  })
}
