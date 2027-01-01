import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Texture, Triangle, Vector3 } from 'three'
import { createVolumeObject } from '../src/volume/volume.js'
import { volumeWear } from '../src/worn.js'
import { depthsFor, lensFor, only, standBack, windowOn } from '../src/layouts.js'
import { VIEWS } from '../src/views/index.js'
import { auditViews } from '../tools/volume/audit.js'
import { createComicGeometry, createMangaGeometry, triangleCount } from '../src/volume/geometry.js'
import { bindingOf, effectivePages, kindOf, metricsOf, pageHalfDepthOf, thicknessOf, USUAL_PAGES, wearOf } from '../src/volume/metrics.js'
import { acrossOf, beginClose, beginOpen, beginShut, beginTake, createOpenState, evaluateOpenPose, holdCloser, holdingTarget, readingTarget, stepOpen, turnBy, turns } from '../src/volume/motion.js'
import { LEAST_THICK, onShelf, spineOnShelf, standing, stepThickness } from '../src/volume/stand.js'

const mangaRtl = { id: 'm-1', series: 'KIRI NO MACHI', number: 1, title: 'Lanterns', pages: 192, rtl: true, at: 0 }
const mangaLtr = { id: 'm-2', series: 'PAPER HARBOR', number: 3, title: 'Tide', pages: 192, rtl: false, at: 4 }
const comic32 = { id: 'c-1', series: 'ORBITAL DRIFT', number: 14, title: 'Burn', pages: 32, rtl: false, at: 0 }
const comic60 = { id: 'c-2', series: 'STATIC GARDEN', number: 1, title: 'Bloom', pages: 60, rtl: false, at: 0 }

test('page edges shared by volumes stay alive until the last one is disposed', () => {
  const owner = {}
  const block = { data: new Uint8Array(32 * 32 * 4), width: 32, height: 32 }
  const other = /** @type {any} */ ({ width: 4, height: 4 })
  const options = (/** @type {object} */ share) => /** @type {any} */ ({ room: new Texture(), frontCover: other, dress: { spine: other, back: other, inside: other, block }, share })
  const first = createVolumeObject(mangaRtl, options(owner))
  const second = createVolumeObject(mangaLtr, options(owner))
  const separate = createVolumeObject(mangaLtr, options({}))
  const edge = (/** @type {ReturnType<typeof createVolumeObject>} */ volume) => {
    /** @type {import('three').Texture | null} */
    let found = null
    volume.group.traverse((part) => {
      const material = /** @type {any} */ (part).material
      const texture = material?.uniforms?.uMap?.value
      if (texture?.image?.data === block.data) found = texture
    })
    assert.ok(found)
    return /** @type {import('three').Texture} */ (/** @type {unknown} */ (found))
  }
  const shared = edge(first)
  assert.equal(edge(second), shared, 'the same page edges use one texture')
  assert.notEqual(edge(separate), shared, 'another drawing context has its own texture')
  let released = 0
  shared.addEventListener('dispose', () => released++)
  first.dispose()
  assert.equal(released, 0, 'the other volume still needs it')
  second.dispose()
  assert.equal(released, 1, 'the last volume releases it')
  const later = createVolumeObject(mangaRtl, options(owner))
  assert.notEqual(edge(later), shared, 'a later volume gets a fresh texture after the last release')
  later.dispose()
  separate.dispose()
})

test('manga and comic dimensions match physical targets and thickness follows real sheet count', () => {
  const m = metricsOf(mangaRtl)
  assert.equal(m.kind, 'manga')
  assert.equal(m.binding, 'glued')
  assert.equal(m.width, 11.5)
  assert.equal(m.height, 17.5)
  assert.ok(m.thickness > 1.05 && m.thickness < 1.35, `192pp manga thickness: ${m.thickness}`)

  const mangaThicknesses = [4, 24, 60, 200, 450].map((pages) => thicknessOf({ kind: 'manga', rtl: true, pages }))
  for (let i = 1; i < mangaThicknesses.length; i++) {
    assert.ok(mangaThicknesses[i] > mangaThicknesses[i - 1], `manga thickness grows with pages: ${mangaThicknesses.join(' < ')}`)
  }
  assert.ok(mangaThicknesses[0] < 0.1, `4pp manga is a ~0.7mm leaflet, not a thick book: ${mangaThicknesses[0]}`)
  assert.ok(mangaThicknesses[3] >= 1.1 && mangaThicknesses[3] <= 1.35, `200pp manga is a proper volume: ${mangaThicknesses[3]}`)
  assert.ok(mangaThicknesses[4] >= 2.3 && mangaThicknesses[4] <= 3.0, `450pp manga is a chunky omnibus: ${mangaThicknesses[4]}`)

  const comicThicknesses = [4, 24, 60, 200, 450].map((pages) => thicknessOf({ kind: 'comic', rtl: false, pages }))
  for (let i = 0; i < comicThicknesses.length; i++) {
    assert.ok(comicThicknesses[i] < mangaThicknesses[i], `coated comic paper is thinner than manga paper at ${[4, 24, 60, 200, 450][i]}pp`)
    if (i > 0) assert.ok(comicThicknesses[i] > comicThicknesses[i - 1], `comic thickness grows with pages: ${comicThicknesses.join(' < ')}`)
  }
  assert.ok(comicThicknesses[0] < 0.08, `4pp comic is an ultra-thin leaflet: ${comicThicknesses[0]}`)

  const c32 = metricsOf(comic32)
  const c60 = metricsOf(comic60)
  assert.equal(c32.kind, 'comic')
  assert.equal(c32.binding, 'stapled')
  assert.equal(c32.width, 17.0)
  assert.equal(c32.height, 26.0)
  assert.equal(c32.staples.length, 2)
  assert.ok(Math.abs(c32.curve) > 0.01 && Math.abs(c32.curve) < 0.05, 'stapled leaflet has a slight curve, never a bent sheet')
  assert.equal(c60.binding, 'glued', '60 pages gets a square glued spine')
  assert.equal(c60.staples.length, 0, '60-page glued volume has no staples')
  assert.ok(c60.thickness > c32.thickness, `60pp comic thicker than 32pp: ${c60.thickness} > ${c32.thickness}`)

  const thinManga = metricsOf({ ...mangaRtl, pages: 4 })
  assert.equal(thinManga.kind, 'manga')
  assert.equal(thinManga.binding, 'stapled', '4pp manga is a stapled leaflet with two staples on a fold')
  assert.equal(thinManga.staples.length, 2)
  assert.equal(thinManga.spineName, false, '4pp leaflet shows no name on the spine')

  assert.equal(kindOf({ rtl: false, pages: 28 }), 'comic')
  assert.equal(kindOf({ rtl: false, pages: 180 }), 'manga')
  assert.equal(bindingOf({ rtl: true, pages: 4 }), 'stapled')
  assert.equal(bindingOf({ rtl: true, pages: 59 }), 'stapled')
  assert.equal(bindingOf({ rtl: true, pages: 60 }), 'glued')
})

test('on the shelf all stand straight, and the thinnest are as thick as it takes to read their name; elsewhere each is as thick as it is', () => {
  for (const pages of [4, 24, 60, 200, 450]) {
    for (const rtl of [true, false]) {
      const m = metricsOf({ id: `v-${rtl}-${pages}`, kind: rtl ? 'manga' : pages >= 60 ? 'book' : 'comic', rtl, pages })
      const there = standing(m, only('shelf'))
      assert.equal(there.scale[0], there.scale[1])
      const thick = m.thickness * there.scale[2]
      assert.ok(Math.abs(thick - onShelf(m).thick) < 1e-9, `${pages}pp takes ${onShelf(m).thick} of the shelf and is ${thick} thick`)
      assert.ok(thick >= LEAST_THICK - 1e-9, `${pages}pp: ${thick}`)
      const real = { manga: 17.5, comic: 26, book: 21.5 }[m.kind]
      assert.ok(Math.abs(thick - Math.max(LEAST_THICK, (m.thickness * real) / m.height)) < 1e-9, `${pages}pp is as thick as it really is beside a case`)
      assert.ok(onShelf(m).tall > 12.4 && onShelf(m).tall < 12.4 * 1.3, `and ${onShelf(m).tall} tall: a little taller than one`)
      assert.equal(spineOnShelf(m).spineName, true, 'none is without its name')
      for (const view of ['skewed', 'wave', 'crate', 'floor']) {
        const elsewhere = standing(m, only(view))
        assert.equal(elsewhere.scale[1], elsewhere.scale[2], `${view} never makes it thicker (${pages}pp)`)
        assert.equal(elsewhere.thicker, 1)
      }
    }
  }
})

test('unknown page count uses a usual thickness and settles smoothly without a jump', () => {
  for (const pages of [0, Number.NaN, /** @type {any} */ (null), /** @type {any} */ (undefined)]) {
    assert.equal(effectivePages({ rtl: true, pages }), USUAL_PAGES.manga)
    assert.equal(effectivePages({ rtl: false, pages }), USUAL_PAGES.comic)
    assert.equal(thicknessOf({ rtl: true, pages }), thicknessOf({ rtl: true, pages: USUAL_PAGES.manga }))
  }
  const usual = thicknessOf({ kind: 'manga', rtl: true, pages: 0 })
  const leaflet = thicknessOf({ kind: 'manga', rtl: true, pages: 4 })
  const shown = { thickness: usual }
  let steps = 0
  while (stepThickness(shown, leaflet, 0.016, false) && steps < 300) {
    steps++
    if (steps === 1) assert.ok(Math.abs(shown.thickness - usual) < Math.abs(leaflet - usual) * 0.25, 'first frame moves gently, not a jump')
  }
  assert.ok(steps > 10 && steps < 250, `settles smoothly over frames: ${steps}`)
  assert.equal(shown.thickness, leaflet)
  const instant = { thickness: usual }
  stepThickness(instant, leaflet, 0.016, true)
  assert.equal(instant.thickness, leaflet, 'reduced motion settles immediately')
})

test('right-to-left manga places the spine and cover hinge on the opposite side from LTR', () => {
  const rtl = metricsOf(mangaRtl)
  const ltr = metricsOf(mangaLtr)
  assert.equal(rtl.spineSide, 1)
  assert.equal(ltr.spineSide, -1)
  assert.equal(rtl.hingeX, 11.5 / 2)
  assert.equal(ltr.hingeX, -11.5 / 2)
  assert.equal(rtl.openSign, 1)
  assert.equal(ltr.openSign, -1)
})

test('volume wear is small and always identical for the same volume id', () => {
  const a1 = wearOf('manga-kiri-01')
  const a2 = wearOf('manga-kiri-01')
  const b = wearOf('manga-kiri-02')
  assert.deepEqual(a1, a2)
  assert.notDeepEqual(a1, b)
  assert.ok(a1.yellowing > 0 && a1.yellowing < 0.6)
  assert.ok(a1.edgeWear > 0 && a1.edgeWear < 0.5)
})

test('procedural geometries stay light enough for 20 volumes on a phone and orient RTL/LTR spines properly', () => {
  const mGeo = createMangaGeometry(metricsOf(mangaRtl))
  const cGeo = createComicGeometry(metricsOf(comic32))
  const mTris = Object.values(mGeo).reduce((s, g) => s + triangleCount(g), 0)
  const cTris = Object.values(cGeo).reduce((s, g) => s + triangleCount(g), 0)
  assert.ok(mTris < 500, `manga triangle budget too heavy for 20 on mobile: ${mTris}`)
  assert.ok(cTris < 900, `comic triangle budget too heavy for 20 on mobile: ${cTris}`)

  // Spine outward normals point +X for RTL and -X for LTR, and stay front-facing in Cascade's oblique angle.
  const rtlNormal = mGeo.spine.getAttribute('normal')
  /** The way the middle of a spine looks. @param {import('three').BufferGeometry} spine */
  const middleOf = (spine) => {
    const [uv, normal, bend] = ['uv', 'normal', 'aBend'].map((name) => spine.getAttribute(name))
    const i = Array.from({ length: uv.count }, (_, k) => k).find((k) => bend.getX(k) === 0 && Math.abs(uv.getX(k) - 0.5) < 0.01)
    return normal.getX(/** @type {number} */ (i))
  }
  const rtlNormalX = middleOf(mGeo.spine)
  assert.ok(rtlNormalX > 0.5, `RTL spine normal should face +X, got ${rtlNormalX}`)
  const cascadeEye = new Vector3(0.387, 0.367, 0.846)
  // Its far fold turns away from the eye, as a fold does; of what is seen, no side is lit as if it did.
  const [at, index] = [mGeo.spine.getAttribute('position'), /** @type {import('three').BufferAttribute} */ (mGeo.spine.getIndex())]
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(i + k))
    ;[a, b, c].forEach((p, k) => p.fromBufferAttribute(at, corners[k]))
    if (b.sub(a).cross(c.sub(a)).normalize().dot(cascadeEye) < 0.02) continue
    const dot = corners.reduce((sum, k) => sum + new Vector3().fromBufferAttribute(rtlNormal, k).dot(cascadeEye) / 3, 0)
    assert.ok(dot > -0.15, `RTL glued spine facet ${i / 3} stays front-facing in Cascade view (dot=${dot.toFixed(3)})`)
  }
  const ltrGeo = createMangaGeometry(metricsOf(mangaLtr))
  const ltrNormalX = middleOf(ltrGeo.spine)
  assert.ok(ltrNormalX < -0.5, `LTR spine normal should face -X, got ${ltrNormalX}`)

  for (const g of [...Object.values(mGeo), ...Object.values(cGeo), ...Object.values(ltrGeo)]) g.dispose()
})

test('take-out and opening choreography moves off shelf, opens flat facing viewer, and interrupts cleanly', () => {
  const metrics = metricsOf(mangaRtl)
  const shelfPose = VIEWS.find((v) => v.id === 'shelf')?.place(0, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0 })
  assert.ok(shelfPose)
  const frame = { fov: 42.7, aspect: 16 / 9 }

  const st = createOpenState()
  beginOpen(st)

  // Step halfway through opening, then interrupt cleanly!
  let [prev, went] = [evaluateOpenPose(st, shelfPose, metrics, frame), 0]
  for (let i = 0; i < 24; i++) {
    stepOpen(st, 0.016)
    const cur = evaluateOpenPose(st, shelfPose, metrics, frame)
    went = cur.position.distanceTo(prev.position)
    assert.ok(went < 4.5, 'smooth position during opening')
    prev = cur
  }
  assert.ok(st.pull > 0.5 && st.phase === 'opening', 'mid-flight state reached')

  // Interrupt mid-flight and return to shelf without jumping
  beginClose(st)
  const beforeInterrupt = evaluateOpenPose(st, shelfPose, metrics, frame)
  stepOpen(st, 0.016)
  const afterInterrupt = evaluateOpenPose(st, shelfPose, metrics, frame)
  assert.ok(beforeInterrupt.position.distanceTo(afterInterrupt.position) < went + 0.2, 'no jump on mid-flight interrupt: it goes no faster than it did')
  for (let i = 0; i < 180 && stepOpen(st, 0.016); i++);
  assert.equal(st.phase, 'shelf')
  const backAtShelf = evaluateOpenPose(st, shelfPose, metrics, frame)
  assert.ok(backAtShelf.position.distanceTo(shelfPose.position) < 0.05)

  // Full open ends flat, facing +Z (identity quaternion), ready for reader takeover
  beginOpen(st)
  for (let i = 0; i < 180 && stepOpen(st, 0.016); i++);
  assert.equal(st.phase, 'open')
  const flat = evaluateOpenPose(st, shelfPose, metrics, frame)
  assert.ok(Math.abs(flat.quaternion.dot(new Quaternion())) > 0.9999, 'ends flat facing viewer')
  assert.ok(Math.abs(flat.coverAngle - Math.PI) < 0.01, 'RTL cover opens +PI')

  // Portrait framing centers single page at x = 0
  const portraitTarget = readingTarget(metrics, { fov: 42.7, aspect: 360 / 800 })
  assert.equal(portraitTarget.singlePage, true)
  assert.equal(portraitTarget.x, 0)
  assert.ok(portraitTarget.z < -20)
})

const settle = (/** @type {ReturnType<typeof createOpenState>} */ st) => { for (let i = 0; i < 400 && stepOpen(st, 0.016); i++); }

test('a volume taken out stays shut in the hand, opens only when asked, and closes back to the hand and then to the shelf', () => {
  const st = createOpenState()
  beginTake(st)
  settle(st)
  assert.equal(st.phase, 'held')
  assert.deepEqual([st.pull, st.turn, st.near, st.cover], [1, 1, 0, 0])
  for (let i = 0; i < 60; i++) stepOpen(st, 0.016)
  assert.equal(st.phase, 'held', 'it does not open by itself')
  beginOpen(st)
  settle(st)
  assert.equal(st.phase, 'open')
  beginShut(st)
  settle(st)
  assert.equal(st.phase, 'held')
  assert.equal(st.cover, 0)
  beginClose(st)
  settle(st)
  assert.equal(st.phase, 'shelf')
})

test('the hand turns it as far as its back, a throw dies away, and it opens straight whatever way it was turned', () => {
  for (const volume of [mangaRtl, comic32]) {
    const metrics = metricsOf(volume)
    const shelfPose = VIEWS[0].place(0, { chance: [0.5, 0.5, 0.5], slot: 0, side: 0 })
    const frame = { fov: 30, aspect: 0.46 }
    const faces = () => new Vector3(0, 0, 1).applyQuaternion(evaluateOpenPose(st, shelfPose, metrics, frame).quaternion).z
    const st = createOpenState()
    beginTake(st)
    settle(st)
    assert.ok(faces() > 0.85, 'its front is to the viewer')
    const leans = new Vector3(0, 0, 1).applyQuaternion(evaluateOpenPose(st, shelfPose, metrics, frame).quaternion).x
    assert.equal(Math.sign(leans), -metrics.spineSide, 'its spine is seen a little, at the side it is')
    turnBy(st, Math.PI - 0.1, 0.1, 0.1)
    assert.ok(faces() < -0.7, 'its back is')
    settle(st)
    assert.equal(st.yawSpeed, 0, 'it comes to rest')
    turnBy(st, 0, 9, 0.1)
    assert.ok(st.pitch < Math.PI / 2, 'it never goes over')
    beginOpen(st)
    settle(st)
    assert.ok(Math.abs(evaluateOpenPose(st, shelfPose, metrics, frame).quaternion.dot(new Quaternion())) > 0.9999)
  }
})

test('a hand turns it only while it is shut, and it is shut straight, also when it was not open yet', () => {
  const st = createOpenState()
  beginTake(st)
  settle(st)
  assert.equal(turns(st), true)
  turnBy(st, 2, 0.5, 0.1)
  beginOpen(st)
  assert.equal(turns(st), false)
  for (let i = 0; i < 6; i++) stepOpen(st, 0.016)
  assert.ok(Math.abs(st.yaw) > 0.3, 'half way')
  beginShut(st)
  assert.equal(turns(st), false)
  settle(st)
  assert.deepEqual([st.phase, st.yaw, st.pitch, turns(st)], ['held', 0, 0, true])
})

test('in the hand it is whole in any window, comes as close as it may and no closer, and a hand that rests on it stops it', () => {
  for (const aspect of [0.46, 1, 1.78, 2.4]) for (const volume of [mangaRtl, comic32]) {
    const m = metricsOf(volume)
    const { z } = holdingTarget(m, { fov: 30, aspect })
    const half = -z * Math.tan((15 * Math.PI) / 180)
    assert.ok(m.height / 2 < half * 0.76 && m.width / 2 < half * aspect * 0.74, `${volume.id} at ${aspect}`)
  }
  const st = createOpenState()
  beginTake(st)
  settle(st)
  let done = 1
  for (let i = 0; i < 9; i++) done *= holdCloser(st, 1.5)
  assert.ok(Math.abs(done - st.closer) < 1e-9 && st.closer < 3, 'what was not done is told')
  assert.equal(holdCloser(st, 2), 1)
  turnBy(st, 0.2, 0, 0.016)
  const { yaw } = st
  for (let i = 0; i < 10; i++) stepOpen(st, 0.016, true)
  assert.equal(st.yaw, yaw)
})

test('on a phone on its side the held volume clears the bottom close-up buttons without changing upright phone or desktop', () => {
  const shelfPose = { position: new Vector3(0, 0, -150), quaternion: new Quaternion() }
  const aspect = 851 / 393
  const fov = 30
  const halfTan = Math.tan((fov * Math.PI) / 360)
  for (const volume of [mangaRtl, comic32]) {
    const m = metricsOf(volume)
    const st = createOpenState()
    beginTake(st)
    settle(st)
    const pose = evaluateOpenPose(st, shelfPose, m, { fov, aspect, sideways: true })
    // Project all 8 corners of the held volume to screen Y in [0 (bottom), 1 (top)].
    let lowest = 1
    let highest = 0
    for (const sx of [-0.5, 0.5]) for (const sy of [-0.5, 0.5]) for (const sz of [-0.5, 0.5]) {
      const p = new Vector3(sx * m.width, sy * m.height, sz * m.thickness).applyQuaternion(pose.quaternion).add(pose.position)
      const ndcY = p.y / (-p.z * halfTan)
      const screenY = (ndcY + 1) / 2
      lowest = Math.min(lowest, screenY)
      highest = Math.max(highest, screenY)
    }
    // On an 851x393 phone with 24 px bottom inset + 6 px gap + 48 px buttons, #close-up tops out at ~20% from bottom.
    assert.ok(lowest >= 0.23, `${volume.id} bottom ${lowest.toFixed(3)} sits under close-up buttons`)
    assert.ok(highest <= 0.96, `${volume.id} top ${highest.toFixed(3)} clips the top edge`)
    // Upright phone and desktop (sideways false/omitted) stay identical.
    assert.deepEqual(holdingTarget(m, { fov, aspect: 393 / 851 }), holdingTarget(m, { fov, aspect: 393 / 851, sideways: false }))
    assert.deepEqual(holdingTarget(m, { fov, aspect: 1280 / 800 }), holdingTarget(m, { fov, aspect: 1280 / 800, sideways: false }))
  }
})

test('back from a page that is wider than tall, it is held where it was before it was read', () => {
  const metrics = metricsOf(comic32)
  const shelfPose = { position: new Vector3(0, 0, -150), quaternion: new Quaternion() }
  const frame = { fov: 24.5, aspect: 392 / 822, singlePage: true, margin: 0.98 }
  const reads = { ...metrics, width: metrics.width * 1.3 }
  const st = createOpenState()
  beginTake(st)
  settle(st)
  const before = evaluateOpenPose(st, shelfPose, metrics, frame)
  beginOpen(st)
  settle(st)
  const open = evaluateOpenPose(st, shelfPose, metrics, frame, { reads })
  assert.ok(Math.abs(open.position.z - readingTarget(reads, frame).z) < 0.01, 'where it is read it is as wide as its page')
  beginShut(st)
  settle(st)
  const after = evaluateOpenPose(st, shelfPose, metrics, frame, { reads })
  assert.ok(after.position.distanceTo(before.position) < 0.01, `held at ${after.position.z}, and before at ${before.position.z}`)
})

test('a volume that is out is never nearer nor farther than what is drawn, in any view, window and shape, however close it is held', () => {
  for (const view of VIEWS) for (const [aspect, phone] of /** @type {const} */ ([[392 / 822, true], [822 / 392, true], [0.75, true], [16 / 9, false]])) {
    const fov = lensFor(view.fov, aspect, windowOn(only(view.id), aspect, phone).wide)
    assert.deepEqual(depthsFor(view.fov), [Math.max(4, standBack(view.fov) - 98), standBack(view.fov) + 175], 'with none out, it is as the views need it')
    for (const volume of [mangaRtl, comic32]) for (const shape of [1.2, 1.42, 1.53, 1.8]) {
      const m = metricsOf({ ...volume, shape })
      const half = Math.hypot(m.width, m.height, m.thickness) / 2
      const places = [holdingTarget(m, { fov, aspect }), holdingTarget(m, { fov, aspect }, 2.6), readingTarget(m, { fov, aspect, singlePage: true }), readingTarget({ ...m, width: m.width * 1.3 }, { fov, aspect, singlePage: false })]
      for (const { z } of places) {
        const [near, far] = depthsFor(view.fov, [{ far: -z, half }])
        assert.ok(near > 0 && near <= Math.max(1, -z - half) && far >= -z + half, `${view.id} at ${aspect}: ${-z} of ${near} to ${far}`)
      }
    }
  }
})

test('a volume is as wide as its cover, within what books are', () => {
  const wide = metricsOf({ ...comic32, shape: 1.4 })
  assert.ok(Math.abs(wide.height / wide.width - 1.4) < 0.01)
  assert.ok(metricsOf({ ...comic32, shape: 0.5 }).width < 22)
  assert.ok(metricsOf({ ...comic32, shape: 9 }).width > 13)
})

test('five-view audit runs against unmodified src/views/ and detects real mixed-size issues', () => {
  const desktop = auditViews({ width: 1280, height: 720, phone: false })
  const phone = auditViews({ width: 360, height: 800, phone: true })
  assert.equal(desktop.length, 5)
  assert.equal(phone.length, 5)
  const shelfAudit = desktop.find((a) => a.viewId === 'shelf')
  assert.ok(shelfAudit?.rtlSpineHidden, 'shelf view hides RTL spine unless rotated 180 deg')
  const crateAudit = desktop.find((a) => a.viewId === 'crate')
  assert.ok((crateAudit?.overlapPairs ?? 0) > 0, 'unmodified crate view causes overlaps for taller comics/manga')
  assert.ok(new Vector3(1, 0, 0).length() === 1)
})


test('a volume carries its prepared use marks on all outside materials and can return to new', () => {
  const image = /** @type {any} */ ({ width: 16, height: 24 })
  const pixels = volumeWear(mangaRtl.id, 1, { width: 64, height: 96, rtl: true })
  const book = createVolumeObject(mangaRtl, { room: new Texture(), frontCover: image, dress: { spine: image, back: image, block: image, inside: image }, wearPixels: pixels })
  const covers = /** @type {import('three').ShaderMaterial[]} */ ([])
  book.group.traverse((part) => {
    const material = /** @type {import('three').ShaderMaterial} */ (/** @type {import('three').Mesh} */ (part).material)
    if (material?.uniforms?.uVolumeWear) covers.push(material)
  })
  assert.ok(covers.length >= 3)
  const outer = covers.filter((m) => m.uniforms.uVolumeWearMap.value?.image?.width === 64)
  assert.ok(outer.length >= 3, 'front, spine and back use the prepared marks')
  assert.ok(outer.every((m) => m.uniforms.uVolumeWear.value === 0), 'the new volume starts unchanged')
  book.setWear(0.5)
  assert.ok(outer.every((m) => m.uniforms.uVolumeWear.value === 0.5))
  book.setWear(1)
  assert.ok(outer.every((m) => m.uniforms.uVolumeWear.value === 1))
  book.setWear(0)
  assert.ok(outer.every((m) => m.uniforms.uVolumeWear.value === 0))

  // Face ordering and analytical edge AA follow eye direction and disable while the cover swings open.
  book.setView(new Vector3(0, 0, 40), 1)
  assert.ok(outer.every((m) => m.uniforms.uSoftPad.value === 1), 'closed volume enables analytical edge AA at low level')
  book.setOpen(0.4)
  book.setView(new Vector3(0, 0, 40), 1)
  assert.ok(outer.every((m) => m.uniforms.uSoftPad.value === 0), 'opening cover disables edge expansion')
  book.setOpen(0)
  book.setView(new Vector3(0, 0, 40), 0)
  assert.ok(outer.every((m) => m.uniforms.uSoftPad.value === 0), 'MSAA passes zero softPad')
  // Every thickness from 4 to 450 pages keeps its page block strictly inside its covers and supports wear + soft outlines.
  for (const pages of [4, 24, 60, 200, 450]) {
    const vol = { ...mangaRtl, id: `m-${pages}`, pages }
    const m = metricsOf(vol)
    assert.ok(pageHalfDepthOf(m) < m.thickness / 2, `${pages}pp page block stays strictly inside covers`)
    const book = createVolumeObject(vol, { room: new Texture(), frontCover: image, dress: { spine: image, back: image, block: image, inside: image }, wearPixels: pixels })
    assert.ok(book.triangles < 950, `${pages}pp volume stays light: ${book.triangles} tris`)
    book.setWear(0.7)
    book.setView(new Vector3(0, 0, 40), 1)
    book.dispose()
  }

  book.dispose()
})

test('the plain volume that stands in for a cover asks the graphics for no smaller sizes of its single pixel of wear', () => {
  const image = /** @type {any} */ ({ width: 4, height: 4 })
  const wearOfOne = (/** @type {import('../src/worn.js').VolumeWearPixels} */ marks) => {
    const book = createVolumeObject(mangaRtl, { room: new Texture(), frontCover: image, dress: { spine: image, back: image, block: image, inside: image }, wearPixels: marks })
    const cover = /** @type {any} */ (book.group.getObjectsByProperty('isMesh', true)).find((/** @type {any} */ m) => m.material.uniforms.uVolumeWearMap?.value)
    const { generateMipmaps } = cover.material.uniforms.uVolumeWearMap.value
    book.dispose()
    return generateMipmaps
  }
  // With none, as before its cover comes; and with the one a failed worker leaves.
  assert.equal(wearOfOne(/** @type {any} */ (undefined)), false)
  assert.equal(wearOfOne({ data: new Uint8ClampedArray(4), width: 1, height: 1 }), false)
  assert.equal(wearOfOne({ data: new Uint8ClampedArray(128 * 192 * 4), width: 128, height: 192 }), true)
})

/** Volumes of every binding and thickness, both ways. */
const EVERY = [true, false].flatMap((rtl) => /** @type {const} */ ([['comic', 4], ['comic', 32], ['manga', 58], ['book', 60], ['manga', 64], ['manga', 192], ['book', 240], ['manga', 600]]).map(([kind, pages]) => ({ ...mangaRtl, id: `end-${kind}-${pages}`, kind, pages, rtl })))
const nothing = /** @type {any} */ ({ width: 4, height: 4 })
const bare = (/** @type {import('../src/volume/metrics.js').Volume} */ volume) => createVolumeObject(volume, { room: new Texture(), frontCover: nothing, dress: { spine: nothing, back: nothing, block: nothing, inside: nothing } })

/** The corners of all the triangles that are drawn, where the vertex shader leaves them. @param {ReturnType<typeof bare>} book @param {number} open @returns {Vector3[][]} */
function drawnOf(book, open) {
  const { openSign, kind } = book.metrics
  const flex = Math.sin(open * Math.PI) * (kind === 'comic' ? 0.24 : 0.14)
  book.setOpen(openSign * Math.PI * open, flex, open)
  book.group.updateMatrixWorld(true)
  return /** @type {import('three').Mesh[]} */ (book.group.getObjectsByProperty('isMesh', true)).filter((m) => m.visible).flatMap((mesh) => {
    const { uFlex, uFlatten } = /** @type {import('three').ShaderMaterial} */ (mesh.material).uniforms
    const [pos, bends, index] = [mesh.geometry.getAttribute('position'), mesh.geometry.getAttribute('aBend'), /** @type {import('three').BufferAttribute} */ (mesh.geometry.getIndex())]
    const points = Array.from({ length: pos.count }, (_, i) => {
      const p = new Vector3().fromBufferAttribute(pos, i)
      p.z += (Math.sign(p.z) * Math.min(Math.abs(p.z), 0.14) - p.z) * uFlatten.value * 0.85
      p.z -= Math.sin((bends.getX(i) % 2 || Math.min(1, bends.getX(i))) * Math.PI) * uFlex.value * 1.15
      return p.applyMatrix4(mesh.matrixWorld)
    })
    return Array.from({ length: index.count / 3 }, (_, i) => [0, 1, 2].map((k) => points[index.getX(i * 3 + k)]))
  })
}

test('the cover of a glued volume is one closed card at its head and its tail: from front to back, no edge of it is left alone', () => {
  for (const volume of EVERY.filter((v) => v.pages >= 60)) {
    const book = bare(volume)
    const { width, height, spineSide } = book.metrics
    const all = drawnOf(book, 0).map(([a, b, c]) => new Triangle(a, b, c))
    const [middle, near] = [new Vector3(), new Vector3()]
    let edges = 0
    for (const one of all) for (const [p, q] of [[one.a, one.b], [one.b, one.c], [one.c, one.a]]) {
      // The end of the volume, but for its corners by the fore-edge, where the jacket is folded in.
      if (Math.abs(Math.abs(p.y) - height / 2) > 1e-4 || Math.abs(p.y - q.y) > 1e-4 || Math.min(p.x * spineSide, q.x * spineSide) < -width * 0.45) continue
      edges++
      middle.addVectors(p, q).multiplyScalar(0.5)
      assert.ok(all.some((other) => other !== one && other.closestPointToPoint(middle, near).distanceTo(middle) < 1e-4), `${volume.kind} ${volume.pages} ${volume.rtl ? 'RTL' : 'LTR'}: nothing goes on from ${middle.toArray().map((v) => v.toFixed(3))}`)
    }
    assert.ok(edges > 40, `its ends are there: ${edges}`)
    book.dispose()
  }
})

test('nothing is seen through the ends of the spine, from any side, shut, opening or open', () => {
  for (const volume of EVERY) for (const open of [0, 0.1, 0.5, 0.9]) {
    const book = bare(volume)
    const { height, thickness, hingeX, spineSide, binding, pageInsetY } = book.metrics
    // Open, one does see over the pages and out: there it is what is at their height that has to be whole.
    const level = height / 2 - (open ? pageInsetY + 1e-3 : 0)
    const flat = (/** @type {number} */ z) => z + (Math.sign(z) * Math.min(Math.abs(z), 0.14) - z) * open * 0.85
    const near = drawnOf(book, open).filter((t) => t.some((p) => Math.abs(p.y) > height / 2 - 4))
    const sides = near.map(([a, b, c]) => ({ a, e: b.clone().sub(a), f: c.clone().sub(a) }))
    const [h, q, r] = [new Vector3(), new Vector3(), new Vector3()]
    /** Whether something that is drawn, and so faces the eye, is in the way. @param {Vector3} through @param {Vector3} way */
    const stops = (through, way) => sides.some(({ a, e, f }) => {
      h.crossVectors(way, f)
      const det = e.dot(h)
      if (det < 1e-9) return false // edge on, or its other side
      r.subVectors(through, a)
      const u = r.dot(h) / det
      if (u < -1e-3 || u > 1.001) return false
      q.crossVectors(r, e)
      const v = way.dot(q) / det
      return v >= -1e-3 && u + v <= 1.001
    })
    for (const up of [-1, 1]) for (const lean of [0.25, 0.7, 1.2]) for (let k = 0; k < 8; k++) {
      const turn = ((k + 0.3) / 8) * Math.PI * 2
      const way = new Vector3(Math.cos(turn) * Math.cos(lean), -up * Math.sin(lean), Math.sin(turn) * Math.cos(lean))
      for (const out of [-0.4, -0.06, -0.02, 0.008]) for (const across of [-0.7, -0.35, 0, 0.35, 0.7]) {
        const z = flat(across * (thickness / 2) * (binding === 'stapled' ? 0.8 : 1))
        assert.ok(stops(new Vector3(hingeX + spineSide * out, up * level, z), way), `${volume.kind} ${volume.pages} ${volume.rtl ? 'RTL' : 'LTR'}, open ${open}: seen through at ${out}, ${across}, from ${way.toArray().map((n) => n.toFixed(2))}`)
      }
    }
    book.dispose()
  }
})

test('the ends cost no draw and few triangles, and what is written on the spine stays where it was', () => {
  for (const volume of EVERY) {
    const book = bare(volume)
    const meshes = book.group.getObjectsByProperty('isMesh', true).length
    assert.equal(meshes, book.metrics.binding === 'stapled' ? 7 : book.metrics.flapWidth ? 9 : 7)
    assert.ok(book.triangles < (book.metrics.binding === 'stapled' ? 850 : 420), `${volume.kind} ${volume.pages}: ${book.triangles}`)
    if (book.metrics.binding === 'glued') {
      const { spine } = createMangaGeometry(book.metrics)
      const [pos, uv] = [spine.getAttribute('position'), spine.getAttribute('uv')]
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getY(i)) > book.metrics.height / 2 - 0.1) continue
        assert.ok(Math.abs(uv.getX(i) - (0.5 - (book.metrics.spineSide * pos.getZ(i)) / book.metrics.thickness)) < 1e-6)
      }
    }
    book.dispose()
  }
})

test('a volume uploads its textures at once and restores its shelf cover and blank pages without touching 2D canvases again', () => {
  const image = /** @type {any} */ ({ width: 16, height: 24 })
  const blockPixels = { data: new Uint8Array(16 * 16 * 4), width: 16, height: 16 }
  /** @type {import('three').Texture[]} */
  const uploaded = []
  const book = createVolumeObject(mangaRtl, {
    room: new Texture(),
    frontCover: image,
    dress: { spine: image, back: image, block: blockPixels, inside: image },
    upload: (tex) => uploaded.push(tex)
  })
  assert.ok(uploaded.length >= 7, 'wear, outside, block, page, inside and flap are uploaded right away')
  const blockTex = uploaded.find((t) => /** @type {any} */ (t).isDataTexture && t.image?.width === 16)
  assert.ok(blockTex, 'pixel-backed page blocks become DataTextures')
  assert.equal(blockTex.flipY, true)
  assert.equal(blockTex.generateMipmaps, true)

  const frontMeshes = /** @type {any[]} */ (book.frontPivot.getObjectsByProperty('isMesh', true))
  const frontMat = frontMeshes.find((m) => m.material.uniforms?.uFinish)?.material
  assert.ok(frontMat)
  const shelfFront = frontMat.uniforms.uMap.value

  const nearImage = /** @type {any} */ ({ width: 64, height: 96 })
  const beforeNear = uploaded.length
  book.setCover({ front: nearImage })
  assert.equal(uploaded.length, beforeNear + 1, 'near cover texture is uploaded right away')
  assert.notEqual(frontMat.uniforms.uMap.value, shelfFront)

  const beforeReset = uploaded.length
  book.resetCover()
  assert.equal(uploaded.length, beforeReset, 'restoring shelf cover reuses the GPU texture without re-uploading')
  assert.equal(frontMat.uniforms.uMap.value, shelfFront)

  const pageImage = /** @type {any} */ ({ width: 32, height: 48 })
  book.setPage(pageImage)
  book.setInside(pageImage, true)
  const beforeNull = uploaded.length
  book.setPage(null)
  book.setInside(null, false)
  assert.equal(uploaded.length, beforeNull, 'restoring blank page and inside reuses GPU textures')

  book.dispose()
})

test('a volume goes as far to each side as its cover is, whichever side its spine is on', () => {
  const near = (/** @type {[number, number]} */ all) => all.map((v) => Math.round(v * 100) / 100)
  assert.deepEqual(near(acrossOf(5, -1, 0)), [-5, 5], 'shut')
  assert.deepEqual(near(acrossOf(5, -1, -0.3)), [-5, 5], 'nearly shut, the cover is still over it')
  assert.deepEqual(near(acrossOf(5, -1, -Math.PI)), [-15, 5], 'open, it is at the other side of the spine')
  assert.deepEqual(near(acrossOf(5, 1, Math.PI)), [-5, 15], 'and of a manga, at the right')
})
