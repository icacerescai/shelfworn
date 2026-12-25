import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { VIEWS } from '../src/views/index.js'
import { auditSixViews } from '../tools/volume/audit.js'
import { createComicGeometry, createMangaGeometry, triangleCount } from '../src/volume/geometry.js'
import { kindOf, metricsOf, thicknessOf, wearOf } from '../src/volume/metrics.js'
import { beginClose, beginOpen, createOpenState, evaluateOpenPose, readingTarget, stepOpen } from '../src/volume/motion.js'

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
  assert.ok(Math.abs(c32.curve) > 0.1, 'comic has a slight curve')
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
  assert.equal(flat.readyForReader, true)
  assert.ok(Math.abs(flat.quaternion.dot(new Quaternion())) > 0.9999, 'ends flat facing viewer')
  assert.ok(Math.abs(flat.coverAngle - Math.PI) < 0.01, 'RTL cover opens +PI')

  // Portrait framing centers single page at x = 0
  const portraitTarget = readingTarget(metrics, { fov: 42.7, aspect: 360 / 800 })
  assert.equal(portraitTarget.singlePage, true)
  assert.equal(portraitTarget.x, 0)
  assert.ok(portraitTarget.z < -20)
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
