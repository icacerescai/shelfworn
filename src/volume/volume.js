// Builds a complete, articulated, disposable 3D Volume object (manga tankōbon or stapled comic)
// from the shared contract `{ id, series, number, title, pages, rtl, at }` and what it wears.
import { CanvasTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, SRGBColorSpace } from 'three'
import { createComicGeometry, createMangaGeometry, triangleCount } from './geometry.js'
import { createCoverMaterial, createPaperMaterial, createStapleMaterial } from './materials.js'
import { metricsOf, wearOf } from './metrics.js'

/**
 * @typedef {import('./metrics.js').Volume} Volume
 * @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics
 */

/**
 * @typedef {{
 *   group: Group,
 *   frontPivot: Group,
 *   volume: Volume,
 *   metrics: VolumeMetrics,
 *   triangles: number,
 *   setOpen: (coverAngle: number, coverFlex?: number, flatness?: number) => void,
 *   setPage: (picture: import('./dress.js').Canvas) => void,
 *   setInside: (picture: import('./dress.js').Canvas, page?: boolean) => void,
 *   setFocus: (much: number) => void,
 *   dispose: () => void
 * }} VolumeObject
 */

/**
 * Wraps a Canvas or OffscreenCanvas into an sRGB CanvasTexture with mipmaps and anisotropy.
 * @param {HTMLCanvasElement | OffscreenCanvas} source
 * @param {number} anisotropy
 */
function makeTexture(source, anisotropy) {
  const tex = new CanvasTexture(/** @type {HTMLCanvasElement} */ (source))
  tex.colorSpace = SRGBColorSpace
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

/**
 * Creates a complete 3D manga volume or stapled comic ready for placement in Shelfworn's 6 views
 * and smooth articulated opening into the reader. Every GPU resource created is released by `dispose()`.
 * @param {Volume} volume
 * @param {{
 *   room: import('three').Texture,
 *   anisotropy?: number,
 *   frontCover: import('./dress.js').Canvas,
 *   dress: import('./dress.js').Dress
 * }} options `dress`: what the rest of it wears
 * @returns {VolumeObject}
 */
export function createVolumeObject(volume, { room, anisotropy = 4, frontCover, dress }) {
  const metrics = metricsOf(volume)
  const wear = wearOf(volume.id)
  const group = new Group()
  group.name = `volume:${volume.id}`

  /** @type {import('three').BufferGeometry[]} */
  const geometries = []
  /** @type {import('three').ShaderMaterial[]} */
  const materials = []
  /** @type {import('three').Texture[]} */
  const textures = []

  const trackGeo = (/** @type {import('three').BufferGeometry} */ g) => (geometries.push(g), g)
  const trackMat = (/** @type {import('three').ShaderMaterial} */ m) => (materials.push(m), m)
  const trackTex = (/** @type {import('three').Texture} */ t) => (textures.push(t), t)

  const frontTex = trackTex(makeTexture(frontCover, anisotropy))
  const backTex = trackTex(makeTexture(dress.back, anisotropy))
  const spineTex = trackTex(makeTexture(dress.spine, anisotropy))
  const blockTex = trackTex(makeTexture(dress.block, anisotropy))
  let pageTex = makeTexture(dress.page ?? dress.inside, anisotropy)

  const frontPivot = new Group()
  frontPivot.name = 'frontPivot'

  const isComic = metrics.kind === 'comic'
  const gloss = isComic ? 0.88 : 0.34
  const wide = isComic ? 0.1 : 0.28

  const frontMat = trackMat(createCoverMaterial({ room, map: frontTex, gloss, wide, sheen: wear.sheen, wear: wear.edgeWear, openSign: metrics.openSign }))
  const backMat = trackMat(createCoverMaterial({ room, map: backTex, gloss: gloss * 0.92, wide: wide + 0.03, sheen: wear.sheen, wear: wear.edgeWear, openSign: metrics.openSign }))
  const spineMat = trackMat(createCoverMaterial({ room, map: spineTex, gloss: gloss * 0.85, wide: wide + 0.04, sheen: wear.sheen, wear: wear.spineRub, openSign: metrics.openSign }))
  const blockMat = trackMat(createPaperMaterial({ room, map: blockTex, isPageBlock: true, openSign: metrics.openSign }))
  const pageMat = trackMat(createPaperMaterial({ room, map: pageTex, gutterSide: metrics.spineSide, openSign: metrics.openSign }))

  /** @type {import('three').ShaderMaterial[]} */
  const flexMaterials = [frontMat]
  /** @type {import('three').ShaderMaterial[]} */
  const flattenMaterials = [frontMat, backMat, spineMat, pageMat, blockMat]

  /** @type {Mesh | null} */
  let firstPageMesh = null
  /** @type {import('three').ShaderMaterial} */
  let insideMat
  /** @type {Mesh | null} */
  let flap = null

  if (isComic) {
    const g = createComicGeometry(metrics)
    const innerTex = trackTex(makeTexture(dress.inside, anisotropy))
    const innerMat = trackMat(createPaperMaterial({ room, map: innerTex, gutterSide: -metrics.spineSide, openSign: metrics.openSign }))
    const stapleMat = trackMat(createStapleMaterial(room))
    insideMat = innerMat
    flexMaterials.push(innerMat)
    flattenMaterials.push(innerMat)

    group.add(new Mesh(trackGeo(g.spine), spineMat))
    group.add(new Mesh(trackGeo(g.backCover), backMat))
    group.add(new Mesh(trackGeo(g.pageBlock), blockMat))
    group.add(new Mesh(trackGeo(g.staples), stapleMat))
    firstPageMesh = new Mesh(trackGeo(g.firstPage), pageMat)
    firstPageMesh.visible = false
    group.add(firstPageMesh)

    frontPivot.position.set(metrics.hingeX, 0, 0)
    frontPivot.add(new Mesh(trackGeo(g.frontCover), frontMat))
    frontPivot.add(new Mesh(trackGeo(g.innerCover), innerMat))
    group.add(frontPivot)
  } else {
    const g = createMangaGeometry(metrics)
    const boardTex = trackTex(makeTexture(dress.inside, 1))
    const flapTex = trackTex(makeTexture(dress.flap ?? dress.back, anisotropy))
    const boardMat = trackMat(createPaperMaterial({ room, map: boardTex, gutterSide: -metrics.spineSide, openSign: metrics.openSign }))
    const flapMat = trackMat(createCoverMaterial({ room, map: flapTex, gloss: 0.25, wide: 0.32, sheen: wear.sheen * 0.85, wear: wear.edgeWear, openSign: metrics.openSign }))
    insideMat = boardMat
    flexMaterials.push(boardMat, flapMat)
    flattenMaterials.push(boardMat, flapMat)

    group.add(new Mesh(trackGeo(g.spine), spineMat))
    group.add(new Mesh(trackGeo(g.backCover), backMat))
    group.add(new Mesh(trackGeo(g.pageBlock), blockMat))
    group.add(new Mesh(trackGeo(g.backFlap), flapMat))
    firstPageMesh = new Mesh(trackGeo(g.firstPage), pageMat)
    firstPageMesh.visible = false
    group.add(firstPageMesh)

    frontPivot.position.set(metrics.hingeX, 0, metrics.thickness / 2)
    frontPivot.add(new Mesh(trackGeo(g.frontCover), frontMat))
    frontPivot.add(new Mesh(trackGeo(g.innerBoard), boardMat))
    flap = new Mesh(trackGeo(g.flap), flapMat)
    frontPivot.add(flap)
    frontPivot.add(new Mesh(trackGeo(g.edgeCap), frontMat))
    group.add(frontPivot)
  }

  let disposed = false

  /** Replaces the interior first page picture . @param {import('./dress.js').Canvas} picture */
  function setPage(picture) {
    if (disposed) return
    // Another size needs another texture: the card keeps the room of the first.
    pageTex.dispose()
    pageTex = makeTexture(picture, anisotropy)
    pageMat.uniforms.uMap.value = pageTex
  }
  /** What the inside of the cover shows: the page already read, when it is open at two. @type {import('three').Texture | null} */
  let insideTex = null
  /** @param {import('./dress.js').Canvas} picture @param {boolean} [page] it is a page, which the flap would cover */
  function setInside(picture, page = false) {
    if (disposed) return
    insideTex?.dispose()
    insideTex = makeTexture(picture, anisotropy)
    insideMat.uniforms.uMap.value = insideTex
    if (flap) flap.visible = !page
  }

  /**
   * Updates the articulated cover opening angle, organic paper flex, and final reader flatness.
   * @param {number} coverAngle radians around Y at the spine hinge (negative for LTR, positive for RTL)
   * @param {number} [coverFlex] 0..0.3 gentle paper bow mid-turn, 0 at rest
   * @param {number} [flatness] 0..1 eases curve & oblique reflections out as the volume ends flat for the reader
   */
  function setOpen(coverAngle, coverFlex = 0, flatness = 0) {
    frontPivot.rotation.y = coverAngle
    if (firstPageMesh) firstPageMesh.visible = Math.abs(coverAngle) > 0.004
    for (const m of flexMaterials) m.uniforms.uFlex.value = coverFlex
    for (const m of flattenMaterials) {
      if (m.uniforms.uFlatten) m.uniforms.uFlatten.value = flatness
      if (m.uniforms.uFlatness) m.uniforms.uFlatness.value = flatness
    }
  }

  /** Stands out a little, as the one the keyboard is on. @param {number} much from 0 to 1 */
  function setFocus(much) {
    for (const m of [frontMat, spineMat, backMat]) m.uniforms.uFocus.value = much
  }

  const triangles = geometries.reduce((sum, geo) => sum + triangleCount(geo), 0)

  function dispose() {
    if (disposed) return
    disposed = true
    for (const g of geometries) g.dispose()
    for (const m of materials) m.dispose()
    for (const t of textures) t.dispose()
    pageTex.dispose()
    insideTex?.dispose()
    group.clear()
  }

  return { group, frontPivot, volume, metrics, triangles, setOpen, setPage, setInside, setFocus, dispose }
}
