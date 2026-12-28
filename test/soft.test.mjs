import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh, ShaderMaterial, Texture } from 'three'
import { createMangaGeometry, triangleCount } from '../src/volume/geometry.js'
import { metricsOf } from '../src/volume/metrics.js'
import { beginOpen, beginShut, beginTake, createOpenState, stepOpen, turnBy } from '../src/volume/motion.js'
import { cardAt, coverFrom, giveOf, isHard, linesOf, sliced, stepBend, stockOf, straight, WHITE } from '../src/volume/soft.js'
import { createVolumeObject } from '../src/volume/volume.js'

const comic = { id: 'c-1', series: 'ORBITAL DRIFT', number: 14, title: 'Burn', pages: 32, rtl: false, at: 0, kind: /** @type {const} */ ('comic') }
const manga = { id: 'm-1', series: 'KIRI NO MACHI', number: 1, title: 'Lanterns', pages: 192, rtl: true, at: 0, kind: /** @type {const} */ ('manga') }
const picture = () => ({ data: new Uint8Array(4), width: 1, height: 1 })
/** @param {typeof comic | typeof manga} volume @param {Parameters<typeof createVolumeObject>[1]['soft']} [soft] */
const made = (volume, soft) => createVolumeObject(volume, { room: new Texture(), frontCover: picture(), dress: { spine: picture(), back: picture(), inside: picture(), block: picture() }, soft })
const white = WHITE

test('to be compared, none bends, and a volume is made as it was', () => {
  const it = made(comic)
  it.setBend({ ...straight(), cover: 0.5, body: 0.3 })
  it.setStock(stockOf({ kind: 'manga' }, true))
  it.group.traverse((o) => {
    if (o instanceof Mesh && o.material instanceof ShaderMaterial) assert.ok(!('SOFT' in (o.material.defines ?? {})) && !o.material.uniforms.uBow)
  })
})

test('only a comic of very many pages is taken for boards; manga and novels are paperbacks however thick', () => {
  assert.ok(isHard({ kind: 'book', mode: 'pages', pages: 600 }))
  assert.ok(!isHard({ kind: 'book', mode: 'pages', pages: 599 }))
  assert.ok(!isHard({ kind: 'comic', mode: 'pages', pages: 24 }))
  assert.ok(!isHard({ kind: 'manga', mode: 'pages', pages: 1200 }))
  assert.ok(!isHard({ kind: 'book', mode: 'text', pages: 900 }))
  assert.ok(!isHard({ kind: 'book', mode: 'pdf', book: true, pages: 900 }), 'a novel in a PDF')
  assert.ok(!isHard({ kind: 'comic', pages: null }), 'one of which nothing is known')
})

test('what the person says of a series goes first, and what cannot be read is automatic', () => {
  assert.ok(isHard({ kind: 'manga', pages: 200 }, 'hard'))
  assert.ok(isHard({ kind: 'comic', pages: 24 }, 'hard'))
  assert.ok(!isHard({ kind: 'book', pages: 900 }, 'soft'))
  for (const said of [undefined, null, true, 'boards']) assert.equal(coverFrom(said), 'auto')
  assert.deepEqual(['soft', 'hard', 'auto'].map(coverFrom), ['soft', 'hard', 'auto'])
})

test('none is stapled and of boards at once, and boards are thicker', () => {
  for (const pages of [4, 24, 59, 60, 200, 900]) for (const kind of /** @type {const} */ (['comic', 'manga', 'book'])) {
    const [soft, hard] = [false, true].map((hard) => metricsOf({ id: 'x', rtl: false, kind, pages, hard }))
    assert.equal(soft.binding, pages < 60 ? 'stapled' : 'glued')
    assert.equal(hard.binding, 'glued')
    assert.equal(hard.staples.length, 0)
    assert.ok(hard.thickness > soft.thickness)
  }
})

test('paper is cream only when it was asked for, and never that of a comic', () => {
  for (const volume of [{ kind: 'manga' }, { kind: 'book', mode: 'text' }, { kind: 'book', mode: 'pdf', book: true }]) {
    assert.deepEqual(stockOf(volume, false), WHITE)
    assert.ok(stockOf(volume, true).tone[2] < 0.95)
  }
  assert.deepEqual(stockOf({ kind: 'book', mode: 'pdf' }, true), WHITE)
})

test('a page that comes from the reader is cream already, and is not made so twice', () => {
  const cream = stockOf({ kind: 'manga' }, true)
  const it = made(manga, { stock: cream, hard: false })
  const tones = () => {
    /** @type {number[]} */
    const all = []
    it.group.traverse((o) => { if (o instanceof Mesh && o.material instanceof ShaderMaterial && o.material.uniforms.uStock) all.push(o.material.uniforms.uStock.value.z) })
    return all
  }
  assert.ok(tones().every((v) => v === cream.tone[2]))
  it.setPage(picture(), true)
  assert.ok(tones().includes(1) && tones().includes(cream.tone[2]))
  it.setPage(picture())
  assert.ok(tones().every((v) => v === cream.tone[2]))
  it.setStock(WHITE)
  assert.ok(tones().every((v) => v === 1))
  it.dispose()
})

test('card does not stretch, and turns by its spine more than by its edge', () => {
  for (const b of [-0.6, 0.2, 0.6]) {
    let long = 0
    for (let i = 1; i <= 200; i++) long += Math.hypot(cardAt(i / 200, b).x - cardAt((i - 1) / 200, b).x, cardAt(i / 200, b).z - cardAt((i - 1) / 200, b).z)
    assert.ok(Math.abs(long - 1) < 0.01, `${b}: ${long}`)
    assert.ok(Math.abs(cardAt(0.4, b).angle) > Math.abs(b) * 0.75)
  }
})

for (const volume of [comic, manga]) for (const hz of [30, 60, 144]) test(`the cover of a ${volume.kind} stays behind as it opens and shuts, never goes through the pages, and is flat when it is read, at ${hz}`, () => {
  const m = metricsOf(volume)
  const [state, bend] = [createOpenState(), straight()]
  let [least, most] = [0, 0]
  const until = (/** @type {string} */ phase) => {
    for (let i = 0; i < hz * 8 && state.phase !== phase; i++) {
      stepBend(bend, state, m, 1 / hz)
      stepOpen(state, 1 / hz)
      ;[least, most] = [Math.min(least, bend.cover), Math.max(most, bend.cover)]
      const opens = state.cover * Math.PI
      if (opens > 0.02 && opens < 1.4) {
        const { x, z } = cardAt(1, bend.cover)
        assert.ok(x * Math.sin(opens) + z * Math.cos(opens) > -0.12, `its edge is in the pages, open ${opens}: ${bend.cover}`)
      }
    }
    assert.equal(state.phase, phase)
  }
  beginTake(state)
  until('held')
  beginOpen(state)
  until('open')
  assert.ok(least < -giveOf(m).cover * 0.5 && least >= -giveOf(m).cover * 1.3, `it hardly bends, or far too much: ${least}`)
  stepBend(bend, state, m, 1 / hz)
  assert.ok(Math.abs(bend.cover) < 0.001 && Math.abs(bend.body) < 0.02, `it is not flat where it is read: ${JSON.stringify(bend)}`)
  ;[least, most] = [0, 0]
  beginShut(state)
  until('held')
  assert.ok(most > giveOf(m).cover * 0.4, `shutting, its edge comes last: ${most}`)
})

test('it springs past straight once and is still soon, and a thick volume bends less than a leaflet', () => {
  const m = metricsOf(comic)
  const [state, bend] = [Object.assign(createOpenState(), { phase: 'held', pull: 1, turn: 1 }), straight()]
  turnBy(state, 0.12, 0, 1 / 60)
  for (let i = 0; i < 12; i++) stepBend(bend, state, m, 1 / 60)
  assert.ok(Math.abs(bend.body) > 0.05)
  Object.assign(state, { yaw: 0, yawSpeed: 0 })
  let [turns, side, frames] = [0, Math.sign(bend.body), 0]
  while (stepBend(bend, state, m, 1 / 60)) {
    if (Math.abs(bend.body) > 0.003 && Math.sign(bend.body) !== side) [turns, side] = [turns + 1, -side]
    assert.ok(++frames < 60, 'it goes on and on')
  }
  assert.ok(turns >= 1 && turns <= 2, `${turns}`)
  assert.ok(giveOf(metricsOf(manga)).body < giveOf(m).body * 0.5)
})

test('cut for bending, a shape is the same, and all its pieces have their corners on the same lines', () => {
  const m = metricsOf(manga)
  const { frontCover, pageBlock, backCover } = createMangaGeometry(m)
  const pieces = [{ geo: frontCover, spine: 0 }, { geo: pageBlock, spine: m.hingeX }, { geo: backCover, spine: m.hingeX }]
  const lines = linesOf(pieces, m.width, -m.spineSide)
  const area = (/** @type {import('three').BufferGeometry} */ geo) => {
    const [at, index] = [geo.getAttribute('position'), geo.getIndex()]
    let all = 0
    for (let i = 0; i < triangleCount(geo) * 3; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => { const j = index ? index.getX(i + k) : i + k; return [at.getX(j), at.getY(j), at.getZ(j)] })
      const [u, v] = [b.map((n, k) => n - a[k]), c.map((n, k) => n - a[k])]
      all += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
    }
    return all
  }
  for (const { geo, spine } of pieces) {
    const cut = sliced(geo, lines.map((s) => spine - m.spineSide * s * m.width).sort((a, b) => a - b))
    assert.ok(Math.abs(area(cut) - area(geo)) < area(geo) * 1e-4)
    const at = cut.getAttribute('position')
    for (let i = 0; i < at.count; i += 3) {
      const [low, high] = [Math.min, Math.max].map((of) => of(...[0, 1, 2].map((k) => ((at.getX(i + k) - spine) * -m.spineSide) / m.width)))
      assert.ok(!lines.some((s) => s > low + 1e-4 && s < high - 1e-4), 'a triangle goes across a line')
    }
  }
})

test('it is only heavier while it is out, boards never bend, and nothing of it is left behind', () => {
  const it = made(comic, { stock: white, hard: false })
  const count = () => {
    let all = 0
    it.group.traverse((o) => { if (o instanceof Mesh) all += triangleCount(o.geometry) })
    return all
  }
  const before = count()
  it.setBend({ ...straight(), body: 0.2 })
  assert.ok(count() > before && count() < 3000, `${before} ${count()}`)
  let gone = 0
  it.group.traverse((o) => { if (o instanceof Mesh) o.geometry.addEventListener('dispose', () => gone++) })
  it.setBend(null)
  assert.equal(count(), before)
  assert.ok(gone >= 5)
  const hard = made(comic, { stock: white, hard: true })
  hard.setBend({ ...straight(), body: 0.2, cover: 0.4 })
  hard.group.traverse((o) => { if (o instanceof Mesh && o.material.uniforms.uBow) assert.equal(o.material.uniforms.uBow.value.x, 0) })
})
