import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Texture, Vector3 } from 'three'
import { createVolumeObject } from '../src/volume/volume.js'
import { volumeWear } from '../src/worn.js'
import { depthsFor, lensFor, only, standBack, windowOn } from '../src/layouts.js'
import { VIEWS } from '../src/views/index.js'
import { auditSixViews } from '../tools/volume/audit.js'
import { createComicGeometry, createMangaGeometry, triangleCount } from '../src/volume/geometry.js'
import { kindOf, metricsOf, thicknessOf, wearOf } from '../src/volume/metrics.js'
import { beginClose, beginOpen, beginShut, beginTake, createOpenState, evaluateOpenPose, holdCloser, holdingTarget, readingTarget, stepOpen, turnBy } from '../src/volume/motion.js'

const mangaRtl = { id: 'm-1', series: 'KIRI NO MACHI', number: 1, title: 'Lanterns', pages: 192, rtl: true, at: 0 }
const mangaLtr = { id: 'm-2', series: 'PAPER HARBOR', number: 3, title: 'Tide', pages: 192, rtl: false, at: 4 }
const comic32 = { id: 'c-1', series: 'ORBITAL DRIFT', number: 14, title: 'Burn', pages: 32, rtl: false, at: 0 }
const comic60 = { id: 'c-2', series: 'STATIC GARDEN', number: 1, title: 'Bloom', pages: 60, rtl: false, at: 0 }

test('manga and comic dimensions match physical targets and thickness follows page count', () => {
  const m = metricsOf(mangaRtl)
  assert.equal(m.kind, 'manga')
  assert.equal(m.width, 11.5)
  assert.equal(m.height, 17.5)
  assert.ok(Math.abs(m.thickness - 1.7) < 0.02, `192pp manga thickness: ${m.thickness}`)

  const thinManga = thicknessOf({ kind: 'manga', rtl: true, pages: 120 })
  const thickManga = thicknessOf({ kind: 'manga', rtl: true, pages: 320 })
  assert.ok(thinManga < m.thickness && m.thickness < thickManga, `thickness should grow with pages: ${thinManga} < ${m.thickness} < ${thickManga}`)

  const c32 = metricsOf(comic32)
  const c60 = metricsOf(comic60)
  assert.equal(c32.kind, 'comic')
  assert.equal(c32.width, 17.0)
  assert.equal(c32.height, 26.0)
  assert.ok(c32.thickness >= 0.3 && c32.thickness <= 0.5, `32pp comic thickness 3-5mm: ${c32.thickness}`)
  assert.ok(c60.thickness > c32.thickness && c60.thickness <= 0.52, `60pp comic thicker than 32pp: ${c60.thickness} > ${c32.thickness}`)
  assert.equal(c32.staples.length, 2)
  assert.ok(Math.abs(c32.curve) > 0.01 && Math.abs(c32.curve) < 0.05, 'comic has a slight curve, that never looks like a bent sheet')
  assert.equal(kindOf({ rtl: false, pages: 28 }), 'comic')
  assert.equal(kindOf({ rtl: false, pages: 180 }), 'manga')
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

  // Spine outward normals point +X for RTL and -X for LTR
  const rtlNormalX = mGeo.spine.getAttribute('normal').getX(Math.floor(mGeo.spine.getAttribute('normal').count / 2))
  assert.ok(rtlNormalX > 0.5, `RTL spine normal should face +X, got ${rtlNormalX}`)
  const ltrGeo = createMangaGeometry(metricsOf(mangaLtr))
  const ltrNormalX = ltrGeo.spine.getAttribute('normal').getX(Math.floor(ltrGeo.spine.getAttribute('normal').count / 2))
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
  let prev = evaluateOpenPose(st, shelfPose, metrics, frame)
  for (let i = 0; i < 24; i++) {
    stepOpen(st, 0.016)
    const cur = evaluateOpenPose(st, shelfPose, metrics, frame)
    assert.ok(cur.position.distanceTo(prev.position) < 4.5, 'smooth position during opening')
    prev = cur
  }
  assert.ok(st.pull > 0.5 && st.phase === 'opening', 'mid-flight state reached')

  // Interrupt mid-flight and return to shelf without jumping
  beginClose(st)
  const beforeInterrupt = evaluateOpenPose(st, shelfPose, metrics, frame)
  stepOpen(st, 0.016)
  const afterInterrupt = evaluateOpenPose(st, shelfPose, metrics, frame)
  assert.ok(beforeInterrupt.position.distanceTo(afterInterrupt.position) < 1.5, 'no jump on mid-flight interrupt')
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

test('six-view audit runs against unmodified src/views/ and detects real mixed-size issues', () => {
  const desktop = auditSixViews({ width: 1280, height: 720, phone: false })
  const phone = auditSixViews({ width: 360, height: 800, phone: true })
  assert.equal(desktop.length, 6)
  assert.equal(phone.length, 6)
  const shelfAudit = desktop.find((a) => a.viewId === 'shelf')
  assert.ok(shelfAudit?.rtlSpineHidden, 'shelf view hides RTL spine unless rotated 180 deg')
  const floorAudit = desktop.find((a) => a.viewId === 'floor')
  assert.ok((floorAudit?.overlapPairs ?? 0) > 0, 'floor view causes overlaps for taller comics/manga')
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
  book.dispose()
})
