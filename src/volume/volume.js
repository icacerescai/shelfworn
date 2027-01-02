// Builds a complete, articulated, disposable 3D Volume object (manga tankōbon or stapled comic)
// from the shared contract `{ id, series, number, title, pages, rtl, at }` and what it wears.
import { meanOf } from '../footing.js'
import { CanvasTexture, DataTexture, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, SRGBColorSpace, Vector4 } from 'three'
import { cardOf, createComicGeometry, createMangaGeometry, createShadowGeometry, hingeDepthOf, triangleCount } from './geometry.js'
import { createCoverMaterial, createPaperMaterial, createShadowMaterial, createStapleMaterial, FINISHES, grain } from './materials.js'
import { metricsOf, pageHalfDepthOf } from './metrics.js'
import { linesOf, sliced } from './soft.js'
import { KEEN } from './stand.js'

/**
 * @typedef {import('./metrics.js').Volume} Volume
 * @typedef {import('./metrics.js').VolumeMetrics} VolumeMetrics
 */

/**
 * @typedef {{
 *   group: Group,
 *   shadow: Mesh,
 *   frontPivot: Group,
 *   volume: Volume,
 *   metrics: VolumeMetrics,
 *   triangles: number,
 *   tintOf: () => [number, number, number],
 *   setOpen: (coverAngle: number, coverFlex?: number, flatness?: number) => void,
 *   setBend: (bend: import('./soft.js').Bend | null) => void,
 *   setPage: (picture: import('./dress.js').Picture | null) => void,
 *   setInside: (picture: import('./dress.js').Picture | null, page?: boolean) => void,
 *   setCover: (pictures: Partial<Record<'front' | 'spine' | 'back', import('./dress.js').Picture | import('three').Texture>>) => void,
 *   resetCover: (parts?: readonly ('front' | 'spine' | 'back')[]) => void,
 *   setFine: (on: boolean) => void,
 *   setHeld: (on: boolean) => void,
 *   setWear: (much: number) => void,
 *   setPlain: (colour: readonly number[] | null, spine?: import('three').Texture | null) => void,
 *   setShelved: (much: number, thicker: number) => void,
 *   setFocus: (much: number, lit?: number) => void,
 *   setView: (localEye: import('three').Vector3, softPad: number, stands?: boolean) => void,
 *   dispose: () => void
 * }} VolumeObject `shadow`: what it leaves on the thing behind it, drawn once those are; `setCover`: its cover anew, with other pixels; `setFine`: with all that is only seen from near; `setHeld`: in the hand, at its own size, where a comic's staples are seen
 */

/**
 * Wraps a Canvas, OffscreenCanvas or pixel buffer into an sRGB texture with mipmaps and anisotropy.
 * @param {import('./dress.js').Picture | import('three').Texture} source one that is a texture already is taken as it is
 * @param {number} anisotropy
 * @param {(texture: import('three').Texture) => void} [upload]
 */
export function makeTexture(source, anisotropy, upload) {
  if ('isTexture' in source) return source
  const tex = 'data' in source
    ? Object.assign(new DataTexture(source.data, source.width, source.height), { flipY: !source.risen, generateMipmaps: Math.max(source.width, source.height) > 1 })
    : new CanvasTexture(/** @type {HTMLCanvasElement} */ (source))
  tex.colorSpace = SRGBColorSpace
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  upload?.(tex)
  return tex
}

/** Page edges with the same pixels share one texture per stage, until the last volume lets go. */
/** @type {WeakMap<object, WeakMap<object, { texture: import('three').Texture, users: number }>>} */
const sharedEdges = new WeakMap()
/** @param {import('./dress.js').Picture} source @param {object | undefined} share @param {number} anisotropy @param {(texture: import('three').Texture) => void} [upload] */
function pageEdges(source, share, anisotropy, upload) {
  if (!share) {
    const texture = makeTexture(source, anisotropy, upload)
    return { texture, release: () => texture.dispose() }
  }
  let byPicture = sharedEdges.get(share)
  if (!byPicture) sharedEdges.set(share, (byPicture = new WeakMap()))
  let entry = byPicture.get(source)
  if (!entry) {
    entry = { texture: makeTexture(source, anisotropy, upload), users: 0 }
    byPicture.set(source, entry)
  } else upload?.(entry.texture)
  entry.users++
  const held = entry
  const cache = byPicture
  return { texture: held.texture, release: () => {
    if (--held.users) return
    cache.delete(source)
    held.texture.dispose()
  } }
}

/**
 * Creates a complete 3D manga volume or stapled comic ready for placement in Shelfworn's 6 views
 * and smooth articulated opening into the reader. `dispose()` releases its resources; shared edges go with their last volume.
 * @param {Volume} volume
 * @param {{
 *   room: import('three').Texture,
 *   anisotropy?: number,
 *   fine?: boolean,
 *   frontCover: import('./dress.js').Picture,
 *   wearPixels?: import('../worn.js').VolumeWearPixels,
 *   screen?: import('three').Vector2,
 *   dress: import('./dress.js').Dress & { paper?: import('./dress.js').Picture },
 *   soft?: { hard: boolean } | null,
 *   share?: object,
 *   upload?: (texture: import('three').Texture) => void
 * }} options `dress`: what the rest of it wears, and its `paper`, which a spine too thin for its name is of where it has its own thickness; `soft`: its paper has a grain, and its cover bends unless it is hard; `share`: the stage whose page edges can be shared; `upload`: sends each texture to the card right away
 * @returns {VolumeObject}
 */
export function createVolumeObject(volume, { room, anisotropy = 4, fine = true, frontCover, dress, wearPixels, screen, soft = null, share, upload }) {
  const metrics = metricsOf(volume)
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

  // Prepared with the volume, not when it is taken out: the same fixed marks grow with use.
  const marks = wearPixels ?? { data: new Uint8ClampedArray(4), width: 1, height: 1 }
  const wearTexture = trackTex(new DataTexture(new Uint8Array(marks.data.buffer), marks.width, marks.height))
  wearTexture.minFilter = LinearMipmapLinearFilter
  wearTexture.magFilter = LinearFilter
  // As in skinTexture: a volume that waits for its cover has a single pixel here, and some phones close the app when asked for smaller sizes of it.
  wearTexture.generateMipmaps = Math.max(marks.width, marks.height) > 1
  wearTexture.needsUpdate = true
  upload?.(wearTexture)

  /** The colour of its spine, as light: taken before the card has the picture, for then the page lets it go. */
  const tint = meanOf(/** @type {any} */ (dress.spine).image ?? /** @type {any} */ (dress.spine))
  const paper = metrics.spineName || !dress.paper ? null : meanOf(/** @type {any} */ (dress.paper))
  // Shelf textures stay on the card so returning from the hand never reads a 2D canvas again.
  const shelf = {
    front: makeTexture(frontCover, anisotropy, upload),
    spine: makeTexture(dress.spine, anisotropy, upload),
    back: makeTexture(dress.back, anisotropy, upload)
  }
  const outside = { ...shelf }
  const edges = pageEdges(dress.block, share, anisotropy, upload)
  const blockTex = edges.texture
  const blankPage = trackTex(makeTexture(dress.page ?? dress.inside, anisotropy, upload))
  /** @type {import('three').Texture | null} */
  let pageTex = null

  const hinge = hingeDepthOf(metrics)
  const frontPivot = new Group()
  frontPivot.name = 'frontPivot'

  const isStapled = metrics.binding === 'stapled'
  const { width, height, thickness, openSign } = metrics
  const card = { finish: FINISHES[metrics.kind], openSign, fine, grain: grain(), board: Boolean(volume.hard), thick: cardOf(metrics), wearMap: wearTexture, ...(screen ? { screen } : {}) }

  const frontMat = trackMat(createCoverMaterial({ ...card, map: outside.front, size: [width, height], creased: isStapled ? 0 : 1 }))
  const backMat = trackMat(createCoverMaterial({ ...card, map: outside.back, size: [width, height], creased: isStapled ? 0 : 1 }))
  const spineMat = trackMat(createCoverMaterial({ ...card, map: outside.spine, size: [thickness, height], rounded: true }))
  const blockMat = trackMat(createPaperMaterial({ map: blockTex, block: [(width - metrics.pageInsetX - 0.04) / 2, height / 2 - metrics.pageInsetY, pageHalfDepthOf(metrics)], openSign, fine, ...(screen ? { screen } : {}) }))
  const pageMat = trackMat(createPaperMaterial({ map: blankPage, gutterSide: metrics.spineSide, openSign, fine, ...(screen ? { screen } : {}) }))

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
  /** @type {Mesh | null} */
  let staples = null
  /** @type {Mesh} */
  let frontMesh
  /** @type {Mesh} */
  let backMesh
  /** @type {Mesh} */
  let spineMesh
  /** @type {Mesh} */
  let blockMesh

  let heldNow = false
  let fineNow = fine

  /** @type {import('three').Texture} */
  let blankInside
  let disposed = false

  if (isStapled) {
    const g = createComicGeometry(metrics)
    blankInside = trackTex(makeTexture(dress.inside, anisotropy, upload))
    const innerMat = trackMat(createPaperMaterial({ map: blankInside, gutterSide: -metrics.spineSide, openSign: metrics.openSign }))
    const stapleMat = trackMat(createStapleMaterial(room))
    insideMat = innerMat
    flexMaterials.push(innerMat)
    flattenMaterials.push(innerMat)

    spineMesh = new Mesh(trackGeo(g.spine), spineMat)
    backMesh = new Mesh(trackGeo(g.backCover), backMat)
    blockMesh = new Mesh(trackGeo(g.pageBlock), blockMat)
    group.add(spineMesh, backMesh, blockMesh)
    staples = new Mesh(trackGeo(g.staples), stapleMat)
    staples.visible = fineNow
    group.add(staples)
    firstPageMesh = new Mesh(trackGeo(g.firstPage), pageMat)
    firstPageMesh.visible = false
    group.add(firstPageMesh)

    frontPivot.position.set(metrics.hingeX, 0, hinge)
    frontMesh = new Mesh(trackGeo(g.frontCover), frontMat)
    frontPivot.add(frontMesh)
    frontPivot.add(new Mesh(trackGeo(g.innerCover), innerMat))
    group.add(frontPivot)
  } else {
    const g = createMangaGeometry(metrics)
    blankInside = trackTex(makeTexture(dress.inside, 1, upload))
    const flapTex = trackTex(makeTexture(dress.flap ?? dress.back, anisotropy, upload))
    const boardMat = trackMat(createPaperMaterial({ map: blankInside, gutterSide: -metrics.spineSide, openSign: metrics.openSign }))
    const flapMat = trackMat(createCoverMaterial({ ...card, wearMap: null, map: flapTex, size: [Math.max(0.1, metrics.flapWidth), height] }))
    insideMat = boardMat
    flexMaterials.push(boardMat, flapMat)
    flattenMaterials.push(boardMat, flapMat)

    spineMesh = new Mesh(trackGeo(g.spine), spineMat)
    backMesh = new Mesh(trackGeo(g.backCover), backMat)
    blockMesh = new Mesh(trackGeo(g.pageBlock), blockMat)
    group.add(spineMesh, backMesh, blockMesh)
    if (g.backFlap) {
      // It does not go with the front: to bend with the back it needs its own.
      const backFlapMat = soft ? trackMat(createCoverMaterial({ ...card, wearMap: null, map: flapTex, size: [Math.max(0.1, metrics.flapWidth), height] })) : flapMat
      const backFlapMesh = new Mesh(trackGeo(g.backFlap), backFlapMat)
      backFlapMesh.renderOrder = -1
      group.add(backFlapMesh)
    }
    firstPageMesh = new Mesh(trackGeo(g.firstPage), pageMat)
    firstPageMesh.visible = false
    group.add(firstPageMesh)

    frontPivot.position.set(metrics.hingeX, 0, hinge)
    frontMesh = new Mesh(trackGeo(g.frontCover), frontMat)
    frontPivot.add(frontMesh)
    frontPivot.add(new Mesh(trackGeo(g.innerBoard), boardMat))
    if (g.flap) {
      flap = new Mesh(trackGeo(g.flap), flapMat)
      flap.renderOrder = -1
      frontPivot.add(flap)
    }
    const capMesh = new Mesh(trackGeo(g.edgeCap), flapMat)
    capMesh.renderOrder = -1
    frontPivot.add(capMesh)
    group.add(frontPivot)
  }

  if (soft) for (const m of materials) {
    m.defines = { ...m.defines, SOFT: 1 }
    m.uniforms.uBow = { value: new Vector4(0, flexMaterials.includes(m) ? 0 : width / 2, 0, width) }
    if (m !== blockMat && m !== pageMat && m !== insideMat) continue
    m.uniforms.uGrain = { value: grain() }
  }

  /** Its pieces as they are, for the time that those which can bend are in their place. @type {Map<Mesh, import('three').BufferGeometry> | null} */
  let stiff = null
  /** Bends it, or with nothing leaves it straight, and as light as it was. @type {VolumeObject['setBend']} */
  function setBend(bend) {
    if (!soft || soft.hard || disposed) return
    if (!bend) {
      if (!stiff) return
      for (const [mesh, geo] of stiff) {
        mesh.geometry.dispose()
        mesh.geometry = geo
      }
      stiff = null
      for (const m of materials) if (m.uniforms.uBow) m.uniforms.uBow.value.x = 0
      return
    }
    if (!stiff) {
      const pieces = /** @type {{ mesh: Mesh, geo: import('three').BufferGeometry, spine: number }[]} */ ([])
      for (const [of, spine] of /** @type {[Group, number][]} */ ([[group, metrics.hingeX], [frontPivot, 0]])) for (const mesh of of.children) {
        if (mesh instanceof Mesh && mesh !== staples && mesh !== spineMesh) pieces.push({ mesh, geo: mesh.geometry, spine })
      }
      const lines = linesOf(pieces, width, openSign * -1)
      stiff = new Map(pieces.map(({ mesh, geo }) => [mesh, geo]))
      for (const { mesh, geo, spine } of pieces) mesh.geometry = sliced(geo, lines.map((s) => spine - openSign * s * width).sort((a, b) => a - b))
    }
    const shut = 1 - Math.min(1, Math.abs(frontPivot.rotation.y) / Math.PI)
    for (const m of materials) {
      if (!m.uniforms.uBow) continue
      const front = flexMaterials.includes(m)
      m.uniforms.uBow.value.x = front ? bend.cover + bend.body : bend.body
      m.uniforms.uBow.value.z = front ? frontPivot.position.z * shut : 0
    }
  }

  // It is drawn apart, after what it falls on.
  const shadow = new Mesh(trackGeo(createShadowGeometry(metrics)), trackMat(createShadowMaterial()))

  /** @type {VolumeObject['setCover']} */
  function setCover(pictures) {
    if (disposed) return
    for (const [part, material] of /** @type {const} */ ([['front', frontMat], ['spine', spineMat], ['back', backMat]])) {
      const picture = pictures[part]
      if (!picture || outside[part] === picture || outside[part].image === picture) continue
      if (outside[part] !== shelf[part]) outside[part].dispose()
      outside[part] = makeTexture(picture, anisotropy, upload)
      material.uniforms.uMap.value = outside[part]
    }
  }
  /** Restores the shelf textures kept on the card, without touching any 2D canvas. @type {VolumeObject['resetCover']} */
  function resetCover(parts = /** @type {const} */ (['front', 'spine', 'back'])) {
    if (disposed) return
    for (const [part, material] of /** @type {const} */ ([['front', frontMat], ['spine', spineMat], ['back', backMat]])) {
      if (!parts.includes(part) || outside[part] === shelf[part]) continue
      outside[part].dispose()
      outside[part] = shelf[part]
      material.uniforms.uMap.value = shelf[part]
    }
  }
  let shelved = 0
  /**
   * On the shelf it is pressed between the others, as thick as it takes for its name to be read; elsewhere it is as thick as it is, and too thin for a name.
   * @param {number} much from 0 to 1 @param {number} thicker how many times thicker it is drawn now
   */
  function setShelved(much, thicker) {
    if (isStapled && much !== shelved) for (const m of materials) {
      if (!m.uniforms.uPress) continue
      const moves = flexMaterials.includes(m)
      m.uniforms.uPress.value.set(metrics.curve * much, moves ? 0 : (metrics.spineSide * width) / 2, -metrics.spineSide / width, 1 / height)
      m.uniforms.uSquare.value.set(much, moves ? hinge : 0)
    }
    // Its wire stays as thin as it is, and goes in under the name.
    staples?.scale.set(1 - 0.02 * much, 1, 1 / thicker)
    shelved = much
    spineMat.uniforms.uKeen.value = KEEN * much
    if (paper && !plainNow) spineMat.uniforms.uPlain.value.set(...paper, 1 - shelved)
  }
  /** @param {boolean} on */
  function setHeld(on) {
    heldNow = on
    if (staples) staples.visible = heldNow || fineNow
  }
  /** @param {boolean} on */
  function setFine(on) {
    fineNow = on
    if (staples) staples.visible = heldNow || fineNow
    for (const m of materials) {
      if (!m.defines || !('uSize' in m.uniforms) || ('FINE' in m.defines) === on) continue
      // Ahead of the others, as where they are made: three.js takes the same ones in another order for another program.
      if (on) m.defines = { FINE: 1, ...m.defines }
      else delete m.defines.FINE
      m.needsUpdate = true
    }
  }

  /** Replaces the interior first page picture, or restores the blank paper. @param {import('./dress.js').Picture | null} picture */
  function setPage(picture) {
    if (disposed) return
    // Another size needs another texture: the card keeps the room of the first.
    pageTex?.dispose()
    pageTex = picture ? makeTexture(picture, anisotropy, upload) : null
    pageMat.uniforms.uMap.value = pageTex ?? blankPage
  }
  let [flapShows, left] = [true, false]
  /** What the inside of the cover shows: the page already read, when it is open at two. @type {import('three').Texture | null} */
  let insideTex = null
  /** @param {import('./dress.js').Picture | null} picture @param {boolean} [page] it is a page, which the flap would cover */
  function setInside(picture, page = false) {
    if (disposed) return
    insideTex?.dispose()
    insideTex = picture ? makeTexture(picture, anisotropy, upload) : null
    insideMat.uniforms.uMap.value = insideTex ?? blankInside
    flapShows = !page
    if (flap) flap.visible = flapShows && !left
  }

  /**
   * Updates the articulated cover opening angle, organic paper flex, and final reader flatness.
   * @param {number} coverAngle radians around Y at the spine hinge (negative for LTR, positive for RTL)
   * @param {number} [coverFlex] 0..0.3 gentle paper bow mid-turn, 0 at rest
   * @param {number} [flatness] 0..1 eases curve & oblique reflections out as the volume ends flat for the reader
   */
  function setOpen(coverAngle, coverFlex = 0, flatness = 0) {
    frontPivot.rotation.y = coverAngle
    // The rest lies flatter as it opens: the hinge goes with it, or the cover would come off its spine.
    frontPivot.position.z = hinge + (Math.min(hinge, 0.14) - hinge) * flatness * 0.85
    if (firstPageMesh) firstPageMesh.visible = Math.abs(coverAngle) > 0.004
    // Boards stand out over the pages, and the reader has its page as large as the volume: it comes to that as it opens.
    if (firstPageMesh && volume.hard) {
      const [across, up] = [width / (width - 2 * metrics.pageInsetX), height / (height - 2 * metrics.pageInsetY)].map((k) => 1 + (k - 1) * flatness)
      firstPageMesh.scale.set(across, up, 1)
      firstPageMesh.position.x = metrics.hingeX * (1 - across)
    }
    for (const m of flexMaterials) m.uniforms.uFlex.value = coverFlex
    for (const m of flattenMaterials) {
      if (m.uniforms.uFlatten) m.uniforms.uFlatten.value = flatness
      if (m.uniforms.uFlatness) m.uniforms.uFlatness.value = flatness
    }
  }

  /** Stands out a little, as the one the keyboard is on. @param {number} much from 0 to 1 @param {number} [lit] how much more light it takes than the others, for it is the one in front */
  function setFocus(much, lit = 0) {
    for (const m of [frontMat, spineMat, backMat]) {
      m.uniforms.uFocus.value = much
      m.uniforms.uLit.value = lit
    }
  }

  /** Whether it has the words of another on, and whether it is of one colour. */
  let [lent, plainNow] = [false, false]
  /** All of it in one colour, as light: for one that stands in the place of many. @param {readonly number[] | null} colour @param {import('three').Texture | null} [spine] the words of the one it stands for */
  function setPlain(colour, spine = null) {
    for (const m of [frontMat, backMat, spineMat]) m.uniforms.uPlain.value.set(colour?.[0] ?? 0, colour?.[1] ?? 0, colour?.[2] ?? 0, colour && !(m === spineMat && spine) ? 1 : 0)
    if (spine || lent) spineMat.uniforms.uMap.value = spine ?? outside.spine
    lent = Boolean(spine)
    plainNow = Boolean(colour)
    if (paper && !plainNow) spineMat.uniforms.uPlain.value.set(...paper, 1 - shelved)
  }

  /** @param {number} much */
  function setWear(much) {
    for (const material of [frontMat, backMat, spineMat]) material.uniforms.uVolumeWear.value = Math.max(0, Math.min(1, much))
  }

  /** Orders the outer faces back-to-front relative to the eye and toggles analytical edge AA when MSAA is off. @param {import('three').Vector3} localEye @param {number} softPad @param {boolean} [stands] it is shut between others: what is turned away or inside is not drawn */
  function setView(localEye, softPad, stands = false) {
    const pad = Math.abs(frontPivot.rotation.y) < 0.01 ? softPad : 0
    for (const m of [frontMat, backMat, spineMat, blockMat]) m.uniforms.uSoftPad.value = pad
    const spineAway = localEye.x * metrics.spineSide < width / 2
    frontMat.uniforms.uAlone.value = backMat.uniforms.uAlone.value = spineAway ? 1 : 0
    for (const [m, away] of /** @type {const} */ ([[frontMat, localEye.z < thickness / 2], [backMat, localEye.z > -thickness / 2], [spineMat, spineAway]])) m.uniforms.uAway.value = away ? 1 : 0
    const faces = /** @type {[Mesh, number][]} */ ([
      [frontMesh, localEye.z],
      [backMesh, -localEye.z],
      [spineMesh, localEye.x * metrics.spineSide],
      [blockMesh, -localEye.x * metrics.spineSide + Math.abs(localEye.y) * 0.25]
    ]).sort((a, b) => a[1] - b[1])
    for (let i = 0; i < faces.length; i++) faces[i][0].renderOrder = i
    leave(stands && Math.abs(frontPivot.rotation.y) < 0.004, localEye)
  }

  /** The pieces that only an open volume shows. */
  const within = [...group.children, ...frontPivot.children].filter((o) => o !== frontPivot && ![frontMesh, backMesh, spineMesh, blockMesh, staples, firstPageMesh, flap].includes(/** @type {Mesh} */ (o)))
  /** @param {boolean} shut @param {import('three').Vector3} localEye */
  function leave(shut, localEye) {
    if (!shut && !left) return
    left = shut
    for (const o of within) o.visible = !shut
    if (flap) flap.visible = !shut && flapShows
    frontMesh.visible = !shut || localEye.z > thickness / 2
    backMesh.visible = !shut || localEye.z < -thickness / 2
    blockMesh.visible = !shut || Math.abs(localEye.y) > height / 2
  }

  const triangles = geometries.reduce((sum, geo) => sum + triangleCount(geo), 0)

  function dispose() {
    if (disposed) return
    setBend(null)
    disposed = true
    for (const g of geometries) g.dispose()
    for (const m of materials) m.dispose()
    for (const t of new Set([...textures, ...Object.values(shelf), ...Object.values(outside)])) t.dispose()
    edges.release()
    pageTex?.dispose()
    insideTex?.dispose()
    group.clear()
  }

  return { tintOf: () => tint, group, shadow, frontPivot, volume, metrics, triangles, setOpen, setBend, setPage, setInside, setCover, resetCover, setFine, setHeld, setFocus, setWear, setPlain, setShelved, setView, dispose }
}
