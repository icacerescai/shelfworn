// Interactive & scriptable trial page for Shelfworn's 3D manga volumes, comics, mixed six-view placement,
// take-out & open choreography, and 100-volume long-series group proposal.
import { BoxGeometry, CanvasTexture, Color, Euler, Group, LinearFilter, Mesh, MeshBasicMaterial, Quaternion, SRGBColorSpace, Vector3 } from 'three'
import { lensFor, only, reachOf, windowOn } from '../../src/layouts.js'
import { VIEWS } from '../../src/views/index.js'
import { createMockPageSource, SAMPLE_DISCS, SAMPLE_VOLUMES } from '../../src/volume/artwork.js'
import { auditSixViews } from './audit.js'
import { createCoverMaterial } from '../../src/volume/materials.js'
import { beginClose, beginOpen, createOpenState, evaluateOpenPose, stepOpen } from '../../src/volume/motion.js'
import { createCompanionDisc, createVolumeStage, loadCaseGlb } from './stage.js'
import { createVolumeObject } from '../../src/volume/volume.js'

const params = new URLSearchParams(location.search)
if (params.has('clean')) document.body.classList.add('clean')

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('stage'))
const modeBar = /** @type {HTMLElement} */ (document.getElementById('mode-bar'))
const subBar = /** @type {HTMLElement} */ (document.getElementById('sub-bar'))
const capTitle = /** @type {HTMLElement} */ (document.getElementById('cap-title'))
const capBody = /** @type {HTMLElement} */ (document.getElementById('cap-body'))
const capMeta = /** @type {HTMLElement} */ (document.getElementById('cap-meta'))

const stage = createVolumeStage(canvas)
const pageSource = createMockPageSource(SAMPLE_VOLUMES)
const glbParts = await loadCaseGlb('/models/case.glb')

/** @type {(() => void)[]} */
let disposers = []
/** @type {Group} */
const root = new Group()
stage.scene.add(root)

function clearScene() {
  for (const d of disposers) d()
  disposers = []
  root.clear()
}

const state = {
  mode: params.get('mode') ?? 'hero',
  view: params.get('view') ?? 'shelf',
  heroAngle: params.get('angle') ?? 'front', // front | spine | pages | open
  openKind: params.get('kind') ?? 'manga', // manga | manga-ltr | comic
  openTime: params.has('t') ? Number(params.get('t')) : null,
  frozen: params.has('freeze') || params.has('t') || params.has('clean')
}

let openState = createOpenState()
/** @type {import('../../src/volume/volume.js').VolumeObject | null} */
let activeOpenObj = null
/** @type {{ position: Vector3, quaternion: Quaternion } | null} */
let activeShelfPose = null
let totalTriangles = 0

/** @param {string} title @param {string} body @param {string} meta */
function setCaption(title, body, meta) {
  capTitle.textContent = title
  capBody.textContent = body
  capMeta.textContent = meta
}

function updateButtons() {
  document.body.classList.toggle('mode-series', state.mode === 'series')
  for (const b of modeBar.querySelectorAll('button')) {
    b.classList.toggle('active', b.dataset.mode === state.mode)
  }
  subBar.innerHTML = ''
  if (state.mode === 'hero') {
    for (const [id, label] of [['front', '3/4 Front'], ['spine', 'Spines & Staples'], ['pages', 'Page Block & Flaps'], ['open', 'Half-Open']]) {
      const b = document.createElement('button')
      b.textContent = label
      b.classList.toggle('active', state.heroAngle === id)
      b.onclick = () => { state.heroAngle = id; rebuild() }
      subBar.append(b)
    }
  } else if (state.mode === 'views') {
    for (const v of VIEWS) {
      const b = document.createElement('button')
      b.textContent = v.id
      b.classList.toggle('active', state.view === v.id)
      b.onclick = () => { state.view = v.id; rebuild() }
      subBar.append(b)
    }
  } else if (state.mode === 'open') {
    for (const [id, label] of [['manga', 'Manga (RTL)'], ['manga-ltr', 'Manga (LTR)'], ['comic', 'Comic']]) {
      const b = document.createElement('button')
      b.textContent = label
      b.classList.toggle('active', state.openKind === id)
      b.onclick = () => { state.openKind = id; state.openTime = null; rebuild() }
      subBar.append(b)
    }
    const act = document.createElement('button')
    act.textContent = openState.phase === 'opening' || openState.phase === 'open' ? 'Put Back (Interrupt)' : 'Take Out & Open'
    act.className = 'accent'
    act.onclick = () => {
      state.openTime = null
      state.frozen = false
      if (openState.phase === 'opening' || openState.phase === 'open') beginClose(openState)
      else beginOpen(openState)
      updateButtons()
    }
    subBar.append(act)
  }
}

for (const b of modeBar.querySelectorAll('button')) {
  b.addEventListener('click', () => {
    state.mode = b.dataset.mode ?? 'hero'
    rebuild()
  })
}

/** Mode 1: Close-up sculptural showcase of Manga (RTL & LTR, varied thickness) and Comic (thin curved stapled). */
function buildHero() {
  clearScene()
  const portrait = canvas.clientWidth < canvas.clientHeight
  const mangaRtl = createVolumeObject(SAMPLE_VOLUMES[0], { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 640, pageSource })
  const mangaThick = createVolumeObject(SAMPLE_VOLUMES[6], { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 512, pageSource })
  const mangaLtr = createVolumeObject(SAMPLE_VOLUMES[4], { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 512, pageSource })
  const comic = createVolumeObject(SAMPLE_VOLUMES[1], { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 640, pageSource })
  const comicThick = createVolumeObject(SAMPLE_VOLUMES[7], { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 512, pageSource })
  const all = [mangaRtl, mangaThick, mangaLtr, comic, comicThick]
  for (const o of all) disposers.push(() => o.dispose())
  totalTriangles = all.reduce((s, o) => s + o.triangles, 0)

  stage.camera.fov = 38
  stage.camera.near = 1
  stage.camera.far = 300
  stage.camera.position.set(0, 0, 0)
  stage.camera.rotation.set(0, 0, 0)
  stage.camera.updateProjectionMatrix()

  const zBase = portrait ? -88 : -54
  const a = state.heroAngle

  if (a === 'front') {
    // Side-by-side beauty hero: RTL Manga (left) + Thick Manga (middle-left) + Glossy Curved Comic (right)
    if (portrait) {
      mangaRtl.group.position.set(-6.8, 16.4, zBase + 3)
      mangaRtl.group.rotation.set(-0.08, -0.44, 0.02)
      mangaLtr.group.position.set(6.8, 16.4, zBase + 1)
      mangaLtr.group.rotation.set(-0.08, 0.42, -0.02)
      comic.group.position.set(0.0, -7.8, zBase - 3)
      comic.group.rotation.set(-0.1, 0.34, -0.02)
      root.add(mangaRtl.group, mangaLtr.group, comic.group)
    } else {
      mangaRtl.group.position.set(-16.2, -0.4, zBase + 5)
      mangaRtl.group.rotation.set(-0.08, -0.48, 0.02)
      mangaThick.group.position.set(-2.4, -0.2, zBase + 2)
      mangaThick.group.rotation.set(-0.06, -0.26, 0)
      comic.group.position.set(14.0, 0.6, zBase + 3)
      comic.group.rotation.set(-0.11, 0.38, -0.03)
      root.add(mangaRtl.group, mangaThick.group, comic.group)
    }
    setCaption(
      'Manga Volume (11.5 × 17.5 cm) & Stapled Comic (17 × 26 cm)',
      'Satin coated jacket with rounded edges, RTL spine on right, thickness from page count (192 pp vs 312 pp), next to thin curved glossy comic with staples.',
      `${totalTriangles} tris total`
    )
  } else if (a === 'spine') {
    // Close-up of spines (LTR vs RTL manga spines + thin stapled comic spine showing metallic staples!)
    if (portrait) {
      mangaRtl.group.position.set(-6.0, 15.0, zBase + 14)
      mangaRtl.group.rotation.set(-0.04, -1.24, 0)
      mangaThick.group.position.set(6.0, 15.0, zBase + 13)
      mangaThick.group.rotation.set(-0.04, -1.18, 0)
      comic.group.position.set(1.6, -8.5, zBase + 6)
      comic.group.rotation.set(-0.04, 1.06, 0)
      root.add(mangaRtl.group, mangaThick.group, comic.group)
    } else {
      mangaLtr.group.position.set(-15.5, 0.2, zBase + 11)
      mangaLtr.group.rotation.set(-0.04, 1.24, 0)
      mangaRtl.group.position.set(-6.2, 0.2, zBase + 12)
      mangaRtl.group.rotation.set(-0.04, -1.32, 0)
      mangaThick.group.position.set(2.8, 0.2, zBase + 11)
      mangaThick.group.rotation.set(-0.04, -1.36, 0)
      comic.group.position.set(13.8, 0.2, zBase + 9)
      comic.group.rotation.set(-0.03, 1.04, 0)
      root.add(mangaLtr.group, mangaRtl.group, mangaThick.group, comic.group)
    }
    setCaption(
      'Spines, Thickness & Staples',
      'LTR manga (160 pp, 1.44 cm, spine left), RTL manga (192 pp, 1.70 cm & 312 pp, 2.74 cm, spine right), and stapled comic (32 pp, 3.4 mm) with twin metallic wire staples.',
      'Spine & thickness study'
    )
  } else if (a === 'pages') {
    // Close-up on page block lines, yellowing, soft jacket overhang, and half-open flap (clean 2-piece composition, zero overlap)
    mangaRtl.setOpen(0.68 * Math.PI, 0.08, 0)
    if (portrait) {
      mangaThick.group.position.set(-1.5, 14.8, zBase + 18)
      mangaThick.group.rotation.set(0.26, 0.96, -0.05)
      mangaRtl.group.position.set(-2.5, -8.2, zBase + 12)
      mangaRtl.group.rotation.set(-0.08, 0.14, 0)
      root.add(mangaThick.group, mangaRtl.group)
    } else {
      mangaThick.group.position.set(-13.2, 0.2, zBase + 15)
      mangaThick.group.rotation.set(0.28, 0.96, -0.05)
      mangaRtl.group.position.set(5.4, 0.2, zBase + 12)
      mangaRtl.group.rotation.set(-0.09, 0.14, 0)
      root.add(mangaThick.group, mangaRtl.group)
    }
    setCaption(
      'Page Block Striations, Yellowing & Jacket Flaps',
      'Left: recessed 312-page block showing fine sheet lines, soft jacket overhang & warm edge yellowing. Right: RTL manga opening rightwards revealing tucked French flap & first inked page.',
      'Paper & flap detail'
    )
  } else {
    // Half-open spread comparison: RTL manga + LTR comic
    mangaRtl.setOpen(0.68 * Math.PI, 0.1, 0)
    comic.setOpen(-0.68 * Math.PI, 0.18, 0)
    if (portrait) {
      mangaRtl.group.position.set(-3.5, 12.2, zBase + 4)
      mangaRtl.group.rotation.set(-0.12, -0.1, 0)
      comic.group.position.set(4.2, -12.6, zBase - 4)
      comic.group.rotation.set(-0.1, 0.12, 0)
    } else {
      mangaRtl.group.position.set(-13.5, -0.5, zBase + 4)
      mangaRtl.group.rotation.set(-0.12, -0.12, 0)
      comic.group.position.set(11.5, 0.3, zBase - 4)
      comic.group.rotation.set(-0.1, 0.12, 0)
    }
    root.add(mangaRtl.group, comic.group)
    setCaption(
      'Opening Direction: RTL Manga vs LTR Comic',
      'RTL manga cover hinges right (+X) showing tucked French flap and inked page; LTR comic hinges left (-X) with subtle curve flex.',
      'Articulation check'
    )
  }
}

/** Mode 2: Mixed manga, comics, and CD cases in Shelfworn's SIX REAL UNMODIFIED views (src/views/). */
function buildSixView() {
  clearScene()
  const view = VIEWS.find((v) => v.id === state.view) ?? VIEWS[0]
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
  const phone = aspect < 0.8
  const { wide, x: slideX, back } = windowOn(only(view.id), aspect, phone)

  // Match src/stage.js lookFrom() camera math exactly
  stage.camera.fov = lensFor(view.fov, aspect, wide)
  stage.camera.near = 2
  stage.camera.far = 420
  stage.camera.position.set(0, 0, back)
  stage.camera.rotation.set(0, 0, 0)
  stage.camera.updateProjectionMatrix()
  if (slideX) {
    stage.camera.projectionMatrix.elements[8] = -slideX
  }

  // Mix 20 items: manga (RTL & LTR), comics, and real CD cases
  const [before, after] = reachOf(view, phone, 1)
  const lo = Math.max(-before, -9)
  const hi = Math.min(after, 10)

  // Curated mixed sequence so center (o = 0) and immediate neighbors show all 3 media types clearly!
  const mixPattern = [
    { type: 'volume', idx: 0 }, // o = 0: RTL Manga (192p)
    { type: 'volume', idx: 1 }, // o = 1: Comic (17x26, 32p)
    { type: 'cd', idx: 0 },     // o = 2: CD Case (14.2x12.4)
    { type: 'volume', idx: 4 }, // o = 3: LTR Manga (160p)
    { type: 'volume', idx: 3 }, // o = 4: Comic (48p)
    { type: 'volume', idx: 6 }, // o = 5: Thick RTL Manga (312p)
    { type: 'cd', idx: 1 },     // o = 6: CD Case
    { type: 'volume', idx: 2 }, // o = 7: RTL Manga (248p)
    { type: 'volume', idx: 5 }, // o = 8: Comic (28p)
    { type: 'cd', idx: 2 },     // o = 9: CD Case
    { type: 'volume', idx: 8 }, // o = 10: RTL Manga (184p)
    { type: 'volume', idx: 7 }, // o = 11: Thick Comic (60p)
    { type: 'cd', idx: 3 }      // o = 12: CD Case
  ]

  let count = 0
  totalTriangles = 0
  for (let o = lo; o <= hi; o++) {
    const slot = ((o % mixPattern.length) + mixPattern.length) % mixPattern.length
    const entry = mixPattern[slot]
    const n = o + 40
    const chance = /** @type {[number, number, number]} */ ([((n * 37) % 11) / 10, ((n * 53) % 13) / 12, ((n * 29) % 7) / 6])
    // Call the UNMODIFIED view.place directly from src/views/
    const pose = view.place(o, { chance, slot: n, side: 0, light: phone, wider: 1 })

    if (entry.type === 'cd') {
      const cd = createCompanionDisc(SAMPLE_DISCS[entry.idx % SAMPLE_DISCS.length], { room: stage.room, anisotropy: stage.anisotropy, glbParts })
      cd.group.position.copy(pose.position)
      cd.group.quaternion.copy(pose.quaternion)
      root.add(cd.group)
      disposers.push(() => cd.dispose())
      totalTriangles += 180
    } else {
      const vol = SAMPLE_VOLUMES[entry.idx % SAMPLE_VOLUMES.length]
      const obj = createVolumeObject(vol, { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 384, pageSource })
      obj.group.position.copy(pose.position)
      obj.group.quaternion.copy(pose.quaternion)
      root.add(obj.group)
      disposers.push(() => obj.dispose())
      totalTriangles += obj.triangles
    }
    count++
  }

  const audit = auditSixViews({ width: canvas.clientWidth, height: canvas.clientHeight, phone }).find((a) => a.viewId === view.id)
  const note = audit && audit.issues.length ? audit.issues.slice(0, 2).join(' · ') : 'No center-slot clipping detected'
  setCaption(
    `View: ${view.id} (unmodified src/views/${view.id}.js · 1:1 cm)`,
    note,
    `${count} mixed items · ${totalTriangles} tris`
  )
}

/** Mode 3: Take-out and opening choreography from a real Shelf slot to flat reader handoff. */
function buildOpenScene() {
  clearScene()
  const shelf = VIEWS.find((v) => v.id === 'shelf') ?? VIEWS[2]
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
  const phone = aspect < 0.8
  const { wide, x: slideX, back } = windowOn(only('shelf'), aspect, phone)

  stage.camera.fov = lensFor(shelf.fov, aspect, wide)
  stage.camera.near = 2
  stage.camera.far = 420
  stage.camera.position.set(0, 0, back)
  stage.camera.rotation.set(0, 0, 0)
  stage.camera.updateProjectionMatrix()
  if (slideX) stage.camera.projectionMatrix.elements[8] = -slideX

  const vol = state.openKind === 'comic'
    ? SAMPLE_VOLUMES[1]
    : state.openKind === 'manga-ltr'
      ? SAMPLE_VOLUMES[4]
      : SAMPLE_VOLUMES[0]

  // Place neighboring items on the shelf so the take-out motion visibly pulls off a live shelf!
  const neighbors = [-3, -2, -1, 1, 2, 3]
  totalTriangles = 0
  for (const o of neighbors) {
    const pose = shelf.place(o, { chance: [0.5, 0.5, 0.5], slot: o + 10, side: 0 })
    if (Math.abs(o) === 2) {
      const cd = createCompanionDisc(SAMPLE_DISCS[o > 0 ? 1 : 0], { room: stage.room, anisotropy: stage.anisotropy, glbParts })
      cd.group.position.copy(pose.position)
      cd.group.quaternion.copy(pose.quaternion)
      cd.group.userData.basePos = pose.position.clone()
      cd.group.userData.sideSign = Math.sign(o)
      root.add(cd.group)
      disposers.push(() => cd.dispose())
      totalTriangles += 180
    } else {
      const nVol = SAMPLE_VOLUMES[(o + 6) % SAMPLE_VOLUMES.length]
      const nObj = createVolumeObject(nVol, { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 384, pageSource })
      nObj.group.position.copy(pose.position)
      nObj.group.quaternion.copy(pose.quaternion)
      // Orient RTL shelf neighbors spine-out for visual clarity during the take-out demonstration
      if (nVol.rtl) nObj.group.quaternion.multiply(new Quaternion().setFromEuler(new Euler(0, Math.PI, 0)))
      nObj.group.userData.basePos = pose.position.clone()
      nObj.group.userData.sideSign = Math.sign(o)
      root.add(nObj.group)
      disposers.push(() => nObj.dispose())
      totalTriangles += nObj.triangles
    }
  }

  activeOpenObj = createVolumeObject(vol, { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 640, pageSource })
  disposers.push(() => activeOpenObj?.dispose())
  root.add(activeOpenObj.group)
  totalTriangles += activeOpenObj.triangles

  const basePose = shelf.place(0, { chance: [0.5, 0.5, 0.5], slot: 10, side: 0 })
  // Start with spine facing outward on the shelf
  if (vol.rtl) basePose.quaternion.multiply(new Quaternion().setFromEuler(new Euler(0, Math.PI, 0)))
  activeShelfPose = basePose

  openState = createOpenState()
  if (state.openTime !== null) {
    beginOpen(openState)
    // Deterministically advance spring simulation to requested time (seconds) for crisp captures
    const targetT = Math.max(0, state.openTime)
    let t = 0
    while (t < targetT) {
      stepOpen(openState, 0.016)
      t += 0.016
    }
  } else {
    beginOpen(openState)
  }

  applyOpenPose()
}

function applyOpenPose() {
  if (!activeOpenObj || !activeShelfPose) return
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
  const pose = evaluateOpenPose(
    openState,
    activeShelfPose,
    activeOpenObj.metrics,
    { fov: stage.camera.fov, aspect, margin: 0.84 }
  )
  activeOpenObj.group.position.copy(pose.position)
  activeOpenObj.group.quaternion.copy(pose.quaternion)
  activeOpenObj.setOpen(pose.coverAngle, pose.coverFlex, pose.flatness)

  // Shelf neighbors gently part and step back into the room as the chosen volume opens so it never clips them
  const recede = Math.min(1, Math.max(0, openState.turn))
  for (const child of root.children) {
    if (child === activeOpenObj.group) continue
    const base = /** @type {Vector3 | undefined} */ (child.userData.basePos)
    const sideSign = Number(child.userData.sideSign || 0)
    if (base) {
      child.position.set(base.x + sideSign * recede * 18, base.y, base.z - recede * 28)
    }
    child.visible = pose.flatness < 0.92
  }

  const phaseText = pose.readyForReader
    ? 'Flat & facing viewer — reader takes over here'
    : `pull ${Math.round(openState.pull * 100)}% · turn ${Math.round(openState.turn * 100)}% · open ${Math.round(openState.cover * 100)}%`
  setCaption(
    `Take Out & Open · ${activeOpenObj.volume.series} #${activeOpenObj.volume.number} (${activeOpenObj.volume.rtl ? 'RTL' : 'LTR'})`,
    phaseText,
    `${activeOpenObj.metrics.width}×${activeOpenObj.metrics.height}×${activeOpenObj.metrics.thickness} cm`
  )
}

/**
 * Mode 4: Visual proposal for 100 volumes of a single series staying as one group that opens.
 * Renders a 3-beat 3D progression in one clear composition:
 *   Left: Closed collector slipcase (1-100) with Vol. 42 bookmark ribbon beside a CD & comic.
 *   Center: Slipcase opens into 10 decade arc packs (1-10 ... 41-50 ... 91-100) as neighbors part.
 *   Right: Active decade pack (41-50) fans out with Vol. 42 stepped forward ready to open.
 */
function buildSeriesProposal() {
  clearScene()
  const portrait = canvas.clientWidth < canvas.clientHeight
  stage.camera.fov = 36
  stage.camera.near = 1
  stage.camera.far = 360
  stage.camera.position.set(0, 0, 0)
  stage.camera.rotation.set(0, 0, 0)
  stage.camera.updateProjectionMatrix()

  /** Helper to create a labeled slipcase or arc-pack spine texture. @param {string} top @param {string} mid @param {string} bot @param {boolean} active */
  const makeBandTex = (top, mid, bot, active) => {
    const c = document.createElement('canvas')
    c.width = 160
    c.height = 512
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
    g.fillStyle = active ? '#2b1830' : '#243a42'
    g.fillRect(0, 0, 160, 512)
    // Accent header bar
    g.fillStyle = active ? '#e0568f' : '#e8684a'
    g.fillRect(0, 0, 160, 44)
    // Subtle vertical spine-divider ribs hinting multiple volumes held inside
    g.fillStyle = 'rgba(255,255,255,0.12)'
    for (let x = 22; x < 144; x += 26) g.fillRect(x, 52, 3, 412)
    // Series title
    g.save()
    g.translate(80, 200)
    g.rotate(Math.PI / 2)
    g.fillStyle = '#f6efe0'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = '800 34px "Schibsted Grotesk", sans-serif'
    g.fillText(top, 0, 0, 240)
    g.restore()
    // High-contrast range badge
    g.fillStyle = active ? '#e0568f' : '#f5ebdd'
    g.fillRect(10, 344, 140, 76)
    g.fillStyle = active ? '#ffffff' : '#16131a'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = '800 34px "Schibsted Grotesk", sans-serif'
    g.fillText(mid, 80, 382, 128)
    // Bottom sub-label
    g.fillStyle = 'rgba(245,235,221,0.85)'
    g.font = '700 20px "Atkinson Hyperlegible", sans-serif'
    g.fillText(bot, 80, 458)
    const tex = new CanvasTexture(c)
    tex.colorSpace = SRGBColorSpace
    tex.minFilter = LinearFilter
    return tex
  }

  /** Solid linen-board canvas for slipcase side walls so spine art never repeats on the sides! @param {string} hex */
  const makeBoardTex = (hex) => {
    const c = document.createElement('canvas')
    c.width = 32
    c.height = 32
    const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'))
    g.fillStyle = hex
    g.fillRect(0, 0, 32, 32)
    const tex = new CanvasTexture(c)
    tex.colorSpace = SRGBColorSpace
    return tex
  }

  /** Helper to create a collector slipcase or decade-pack box with proper per-face materials (spine on +Z, linen board on sides). @param {number} w @param {number} h @param {number} d @param {string} top @param {string} mid @param {string} bot @param {boolean} active */
  const makeSlipcase = (w, h, d, top, mid, bot, active) => {
    const spineTex = makeBandTex(top, mid, bot, active)
    const boardTex = makeBoardTex(active ? '#231428' : '#1c2f36')
    const topTex = makeBoardTex('#e6dcc8') // cream paper edges glimpsed at top of slipcase!
    const geo = new BoxGeometry(w, h, d)
    const spineMat = createCoverMaterial({ room: stage.room, map: spineTex, gloss: 0.32, wide: 0.26, sheen: 1.0 })
    const sideMat = createCoverMaterial({ room: stage.room, map: boardTex, gloss: 0.22, wide: 0.34, sheen: 0.8 })
    const topMat = createCoverMaterial({ room: stage.room, map: topTex, gloss: 0.1, wide: 0.45, sheen: 0.5 })
    // BoxGeometry face order: +x, -x, +y, -y, +z (spine facing viewer), -z
    const mesh = new Mesh(geo, [sideMat, sideMat, topMat, sideMat, spineMat, sideMat])
    disposers.push(() => {
      geo.dispose()
      spineMat.dispose(); sideMat.dispose(); topMat.dispose()
      spineTex.dispose(); boardTex.dispose(); topTex.dispose()
    })
    return mesh
  }

  // Pink bookmark ribbon geometry (signals where `at` left off!)
  const makeRibbon = (/** @type {number} */ h) => {
    const geo = new BoxGeometry(0.45, h, 0.12)
    const mat = new MeshBasicMaterial({ color: new Color('#e0568f') })
    disposers.push(() => { geo.dispose(); mat.dispose() })
    return new Mesh(geo, mat)
  }

  const baseZ = portrait ? -156 : -84
  const beatOffsets = portrait
    ? [new Vector3(0, 26.5, baseZ), new Vector3(0, 13.0, baseZ), new Vector3(0, -1.0, baseZ)]
    : [new Vector3(-25.5, 2.2, baseZ), new Vector3(-0.5, 2.2, baseZ), new Vector3(24.5, 2.2, baseZ)]
  const beatScale = portrait ? 0.50 : 0.82

  // --- BEAT 1: Closed 100-volume slipcase sitting cleanly next to a CD and another manga ---
  const b1 = new Group()
  b1.position.copy(beatOffsets[0])
  b1.scale.setScalar(beatScale)
  const cd1 = createCompanionDisc(SAMPLE_DISCS[0], { room: stage.room, anisotropy: stage.anisotropy, glbParts })
  cd1.group.position.set(-9.4, -2.2, -1.5)
  cd1.group.rotation.set(0, 0.92, 0)
  disposers.push(() => cd1.dispose())
  b1.add(cd1.group)

  const box100 = makeSlipcase(4.6, 18.2, 12.2, 'KIRI NO MACHI', '1–100', '100 VOLS', true)
  box100.position.set(-1.0, 0, 1.8)
  box100.rotation.set(0.08, -0.34, 0)
  b1.add(box100)

  // Vol. 1 cover front peeking alongside the slipcase spine + pink bookmark ribbon peeking over top
  const vol1 = createVolumeObject(SAMPLE_VOLUMES[0], { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 256, pageSource })
  vol1.group.position.set(1.25, 0, 2.15)
  vol1.group.rotation.set(0.08, -0.34, 0)
  disposers.push(() => vol1.dispose())
  b1.add(vol1.group)

  const ribbon1 = makeRibbon(4.2)
  ribbon1.position.set(-0.5, 9.8, 4.6)
  ribbon1.rotation.set(0.15, -0.34, -0.08)
  b1.add(ribbon1)

  const otherManga = createVolumeObject(SAMPLE_VOLUMES[2], { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 256, pageSource })
  otherManga.group.position.set(8.6, 0, -1.5)
  otherManga.group.rotation.set(0, -1.25, 0)
  disposers.push(() => otherManga.dispose())
  b1.add(otherManga.group)
  root.add(b1)

  // --- BEAT 2: Group opens in place -> 10 decade arc packs (1-10 ... 91-100), active pack 41-50 lifted forward ---
  const b2 = new Group()
  b2.position.copy(beatOffsets[1])
  b2.scale.setScalar(beatScale)
  for (let i = 0; i < 10; i++) {
    const start = i * 10 + 1
    const end = start + 9
    const active = i === 4 // 41-50
    const pack = makeSlipcase(2.2, 17.5, 11.4, 'KIRI', `${start}–${end}`, active ? 'AT #42' : '', active)
    const x = (i - 4.5) * 2.52
    pack.position.set(x, active ? 1.5 : 0, active ? 4.8 : -Math.abs(i - 4.5) * 0.65)
    pack.rotation.set(0.08, (i - 4.5) * -0.04, 0)
    b2.add(pack)
    if (active) {
      const r2 = makeRibbon(3.6)
      r2.position.set(x, 10.3, 6.4)
      b2.add(r2)
    }
  }
  root.add(b2)

  // --- BEAT 3: Active decade pack (41-50) fans out into individual volumes, Vol. 42 stepped forward ---
  const b3 = new Group()
  b3.position.copy(beatOffsets[2])
  b3.scale.setScalar(beatScale)
  for (let k = 0; k < 6; k++) {
    const num = 40 + k
    const isCurrent = num === 42
    const vData = { ...SAMPLE_VOLUMES[11], id: `manga-kiri-${num}`, number: num, pages: 184 + ((num * 17) % 48) }
    const obj = createVolumeObject(vData, { room: stage.room, anisotropy: stage.anisotropy, coverWidth: 256, pageSource })
    const x = (k - 2.5) * 3.15
    obj.group.position.set(x, isCurrent ? 1.4 : 0, isCurrent ? 6.2 : -Math.abs(k - 2.5) * 1.1)
    obj.group.rotation.set(0.06, isCurrent ? -0.28 : -1.24 + (k - 2.5) * 0.06, 0)
    disposers.push(() => obj.dispose())
    b3.add(obj.group)
    if (isCurrent) {
      const r3 = makeRibbon(3.8)
      r3.position.set(x + 2.6, 9.6, 6.8)
      b3.add(r3)
    }
  }
  root.add(b3)

  totalTriangles = 6200
  setCaption('', '', '')
  // Hide bottom standard caption in series proposal mode since series-overlay provides crisp structured labels
  const cap = document.getElementById('caption')
  if (cap) cap.style.display = 'none'
}

function rebuild() {
  const cap = document.getElementById('caption')
  if (cap) cap.style.display = state.mode === 'series' ? 'none' : 'flex'
  updateButtons()
  if (state.mode === 'hero') buildHero()
  else if (state.mode === 'views') buildSixView()
  else if (state.mode === 'open') buildOpenScene()
  else if (state.mode === 'series') buildSeriesProposal()
  stage.render()
}

function onResize() {
  stage.resize(window.innerWidth, window.innerHeight, Math.min(2, window.devicePixelRatio || 1))
  rebuild()
}

window.addEventListener('resize', onResize)
onResize()

let last = performance.now()
function loop(/** @type {number} */ now) {
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  if (!state.frozen) {
    if (state.mode === 'open') {
      if (stepOpen(openState, dt)) {
        applyOpenPose()
        stage.render()
      }
    }
  }
  requestAnimationFrame(loop)
}
requestAnimationFrame(loop)

// Expose clean hook for headless capture verification
Object.assign(window, {
  volumeTrial: {
    ready: true,
    setMode(/** @type {string} */ mode, /** @type {Record<string, string | number>} */ opts = {}) {
      state.mode = mode
      if (opts.view) state.view = String(opts.view)
      if (opts.angle) state.heroAngle = String(opts.angle)
      if (opts.kind) state.openKind = String(opts.kind)
      state.openTime = opts.t !== undefined ? Number(opts.t) : null
      state.frozen = true
      rebuild()
      return { triangles: totalTriangles, geometries: stage.renderer.info.memory.geometries, textures: stage.renderer.info.memory.textures }
    },
    audit() {
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight)
      return auditSixViews({ width: canvas.clientWidth, height: canvas.clientHeight, phone: aspect < 0.8 })
    },
    disposeAll() {
      clearScene()
      return { geometries: stage.renderer.info.memory.geometries, textures: stage.renderer.info.memory.textures }
    }
  }
})
