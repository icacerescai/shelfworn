// Draws the cases. One set of meshes is drawn once per visible case, far to near: so each case sees
// the ones behind it through its plastic, and a collection costs textures, not geometry.
import {
  AdditiveBlending, BackSide, Box3, BoxGeometry, BufferGeometry, CanvasTexture, Color, CustomBlending, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, FrontSide, HalfFloatType, InstancedBufferAttribute, InstancedMesh,
  Matrix3, RGFormat, WebGLCubeRenderTarget, UnsignedInt101111Type, RGBFormat, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Matrix4, Mesh, MeshBasicMaterial, NoBlending, NoColorSpace, NormalBlending, NoToneMapping, OneFactor, OneMinusSrcAlphaFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry,
  Ray, RepeatWrapping, Scene, ShaderMaterial, SrcAlphaFactor, SRGBColorSpace, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget, ZeroFactor
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { hairlines } from './art.js'
import { wearMap } from './worn.js'
import { around, inLayers, touch } from './layers.js'
import { depthsFor, lensFor } from './layouts.js'
import { fineness, isSoftware, mixesBadly, shownOf } from './quality.js'
import { KEEN } from './volume/stand.js'
import { bevelsOf, onEdges } from './bevels.js'
import { createCast } from './footing.js'
import { createJoined } from './volume/joined.js'
import { ROOM, BEFORE, BLUR, FINISH, FULL, GLASS, HALF, RIBBON, SHADE, SOLID, STRETCH } from './shaders.js'
import { inksOf } from './inks.js'
import { CREAM, isLight, lit, NIGHT, onTheme, themed } from './theme.js'
import { longOf, onItsSide, pagesOf, PRINT } from './tracklist.js'
import { createHaste, createWaking, SOON } from './waking.js'
import { DOUBLE_SPINE, showFrontSpineLabel, showSideSpineLabel, SIDE_SPINE } from './case-display.js'

/** The one in front of a shelf: how much more light it takes than the others, how much of the line of light round it, and of the shade it leaves. */
const CHOSEN = { light: 0.16, line: 0.2, shade: 0.9 }
/** Where the disc lies in the model, in centimetres (blender/case.py). */
const DISC = new Vector2(0.73, 0)
const DISC_RADIUS = 5.65
/** Cases less tall than this, in picture heights, are drawn the cheap way. */
const SMALL = 0.2
/** Cases less tall than this, in picture heights, are drawn without the rings in their corners. */
const FAR = 0.1
/** And under this one that stands between others loses how round its corners are. */
const EDGE_FAR = 0.36
/** Milliseconds a card that went away is waited for, before there is anything to show. */
const AWAY = 8000
/** Copies of the picture that wake the card: about as much work as half a light picture. */
const CALLS = 6
/** The lid turns about the middle of the spine column, so its edge ends against the spine. */
const HINGE_X = -6.35
const DISC_BOX = new Box3(new Vector3(DISC.x - 5.7, -5.7, -0.1), new Vector3(DISC.x + 5.7, 5.7, 0.35))
const BOX = new Box3(new Vector3(-7.1, -6.25, -0.63), new Vector3(7.1, 6.25, 0.63))
/** The case of two discs goes further back: the second tray lies lower (blender/case.py). */
const BOX_DOUBLE = new Box3(new Vector3(-7.1, -6.25, -1.5), new Vector3(7.1, 6.25, 0.63))
/** What the first tray of a double case sweeps as it swings out from the spine, until it lies on the lid. */
const FAN = new Box3(new Vector3(-21.4, -6.25, -1.5), new Vector3(7.1, 6.25, 9.5))
/** And its discs, with the second tray still: where a double case's discs are. */
const DISC_BOX_DOUBLE = new Box3(new Vector3(DISC.x - 5.7, -5.7, -1.0), new Vector3(DISC.x + 5.7, 5.7, 0.35))
/** How far below the first disc the second one lies in a double case (blender/case.py). */
const DROP = 0.92
/** The booklet's sheet, a hair in front of the track list, against the lid's inner face. Seen from inside, the list is nearer. */
const BOOKLET_Z = 0.497
const OPEN_LID = new Box3(new Vector3(-19.8, -6.25, -0.63), new Vector3(-7.1, 6.25, 0))
/** The track list, a hair in front of the lid's inner face. With the lid shut its left is the case's right. */
const LIST = { left: 6.98, top: PRINT.height / 2, z: 0.486 }
/** The sheet it is printed on: behind it, and over the back of the booklet where there is one. */
const SHEET_Z = 0.4915
/** Where the words of its song are, when they are there: src/verses.js. */
const WORDS = new Box3(new Vector3(-27.6, -8.3, 0), new Vector3(-9.2, 9.1, 0))
/** The back of the first tray of a double case, which is what is seen of it once it lies on the lid: a sheet there, and its ink. */
const BACK_Z = -0.215
/** How large that sheet is against the lid's: it leaves a rim of the tray round it, and nearer to the eye its letters are as large as the others. */
const BACK_SIZE = 0.965
/** A point of the lid's sheet, from its middle, on the tray's. @param {number} x @param {number} y @param {number} size @returns {[number, number]} */
const aboutMiddle = (x, y, size) => [LIST.left - PRINT.width / 2 + (x - LIST.left + PRINT.width / 2) * size, y * size]
/** How much of what is under it the sheet on that back covers: the disc of CD 1 is hardly seen there, and the letters are read over it. */
const VEIL = 0.95
/** The plate of that tray, from the spine to its far edge, and half as high as it is; and half as high as the case (blender/case.py). */
const TRAY = { near: -5.54, far: 6.94, half: 6.04, z: -0.02 }
/** The same with its disc and its rings, in its own place. */
const TRAY_BOX = new Box3(new Vector3(TRAY.near, -TRAY.half, -0.25), new Vector3(TRAY.far, TRAY.half, 0.35))
const EDGE = { x: 7.1, half: 6.2 }
/** Half as wide as the column of the spine. */
const SPINE = 0.8
/** Everything the lid sweeps while it turns. */
const SWEEP = new Box3(new Vector3(-21.4, -6.3, -0.7), new Vector3(7.2, 6.3, 14.5))
const SWEEP_DOUBLE = new Box3(new Vector3(-21.4, -6.3, -1.55), new Vector3(7.2, 6.3, 14.5))
/** The box of a case's body, and its disc's. @param {Placed} c */
const boxOf = (c) => c.book?.box ?? (c.double ? BOX_DOUBLE : BOX)

/**
 * @typedef {import('three').Texture} Texture
 * @typedef {{ print: Texture, print2?: Texture, front?: Texture, label: Texture, native: number, blind?: boolean }} Skin `print`: the disc's, or the first disc's; `print2`: the second disc's, in a case of two; `front`: the cover as the booklet's front, in the classic skin; `native`: the pixels the cover really has; `blind`: it has one that could not be seen when this was made
 * @typedef {{ x: number, y: number, width: number, height: number }} Row
 * @typedef {import('./layers.js').Rect} Rect
 * @typedef {{ page: number, left: number[], ink: Texture, inks: import('./inks.js').Inks, rolls: number, lit: { rect: Row | null, amount: number }[], mark: number, told: { x: number, y: number } | null, plays: number, bars: { high: number[] }, layout: import('./tracklist.js').Layout, folds: import('./tracklist.js').Folds, slide: { at: number } }} List its lines that stand out: `lit`, three at most; `mark`: how strong the rule under the third is; `inks`: the colours of its paper and its letters; `rolls`: whether it slides now; `told`: where the mark of the first is; `plays`: 1 while it sounds and 0 paused; `bars`: how high its three bars are; `slide`: how far down it the lid shows, in centimetres
 * @typedef {{ z: number, x: number, y: number }} Zoom how many times closer, and how far the picture moved, in half pictures
 * A volume, as `src/volume/` makes it: `box`, what it takes in its own centimetres, and all that its cover goes through; `across`, how far it is to each side with the cover where it is now. @typedef {{ scene: Scene, group: import('three').Group, shadow: Scene, shade: import('three').Object3D, box: Box3, across: [number, number], out: boolean, setWear: (much: number) => void, setView?: (localEye: Vector3, softPad: number, stands?: boolean) => void, setFocus: (much: number, lit?: number) => void }} Book `shadow`, `shade`: what it leaves on the things behind it, and its scene; `out`: it is out of the row, over the rest
 * @typedef {{ position: Vector3, quaternion: import('three').Quaternion, skin: Skin, open: number, spin: number, pivot?: number, list?: List | null, double?: boolean, leaf?: number, spin2?: number, playing?: number, tall?: boolean, focus?: number, lit?: number, tint?: readonly number[], waits?: boolean, fade?: number, seen?: boolean, bare?: boolean, words?: import('three').Quaternion, book?: Book, scale?: Vector3, wear?: number, wearSeed?: [number, number, number, number], out?: number }} Placed `lit`: how much it is the one in front of a shelf, that takes more light than the others and leaves its shade on what is behind it; `tint`: the colour of its spine, as light; `waits`: that is all it has until its own paper comes; `out`: a case on its way to the hand, 1, or back to the shelf, 0: it is over the rest, which grows dark; `book`: a comic or a manga in the place of a case, with `scale` for its own centimetres; `bare`: the disc alone, without its case; `playing`: which of the two discs sounds, 0 or 1; `double`: a case of two discs, whose first tray swings from the spine as far as `leaf` says, in half turns, and whose second disc is turned `spin2`; `words`: its song's are beside it, and how they stand, whichever way it is turned; `tall`: it opens on its side, and its list is read that way; `focus`: lit as the one the keyboard is on; `fade`: how much of it there is, 1 if nothing is said; `seen`: filled in by draw; `wear`: 0..1 shelfwear amount; `wearSeed`: per-album UV transform for the shared wear map
 */

const full = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

/** Laid out from the top down, as the model's own coordinates are. @param {import('./painter.js').Pixels} image @param {number} anisotropy */
export function skinTexture({ data, width, height }, anisotropy) {
  const t = new DataTexture(new Uint8Array(data.buffer), width, height)
  t.needsUpdate = true
  // A plain colour is a single pixel: it has no smaller sizes, and the graphics of some phones close the app when asked for them.
  t.generateMipmaps = Math.max(width, height) > 1
  t.magFilter = LinearFilter
  t.colorSpace = SRGBColorSpace
  t.minFilter = LinearMipmapLinearFilter
  t.anisotropy = anisotropy
  return t
}

/** Pixels on each side of the finest map of the room. */
const ROOM_SIDE = 256

/** The triangles that are part of a case's large flat faces, or the rest of them. @param {BufferGeometry} from @param {boolean} flat */
function facesOf(from, flat) {
  const n = from.getAttribute('normal')
  const index = /** @type {import('three').BufferAttribute} */ (from.getIndex()).array
  const faces = (/** @type {number} */ i) => Math.abs(n.getZ(i)) > 0.9995
  const kept = []
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = index.subarray(i, i + 3)
    if ((faces(a) && faces(b) && faces(c) && n.getZ(a) * n.getZ(b) > 0 && n.getZ(a) * n.getZ(c) > 0) === flat) kept.push(a, b, c)
  }
  return from.clone().setIndex(kept)
}

/** Its triangles larger than so many square centimetres: without the others a case keeps its walls, and loses how round its corners are. @param {BufferGeometry} from @param {number} least */
function largeOf(from, least) {
  const p = from.getAttribute('position')
  const index = /** @type {import('three').BufferAttribute} */ (from.getIndex()).array
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  const kept = []
  for (let i = 0; i < index.length; i += 3) {
    for (const [k, v] of [a, b, c].entries()) v.fromBufferAttribute(p, index[i + k])
    if (b.sub(a).cross(c.sub(a)).length() / 2 > least) kept.push(index[i], index[i + 1], index[i + 2])
  }
  return from.clone().setIndex(kept)
}

/** Masks, not colours. @param {import('./painter.js').Pixels} image @param {number} anisotropy */
export function maskTexture(image, anisotropy) {
  const t = skinTexture(image, anisotropy)
  t.colorSpace = NoColorSpace
  return t
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ night?: string, light?: (card: string) => boolean, phone?: boolean, taken?: () => void, given?: () => void, doubles?: boolean, watched?: () => boolean }} [how] `watched`: whether something else is drawn while this starts, which must not be held up; `night`: its ground when the page is dark; `phone`: whether its card draws in tiles, and goes through all of them again for each copy made in the middle of a picture; `light`: whether to draw for the levels of LIGHT, given what draws; `taken`, `given`: when the graphics card is taken away from the page, and when it is back; `doubles`: whether there are cases of two discs to draw
 */
export async function createStage(canvas, { night: byNight = NIGHT, light: modest = () => false, phone = false, taken, given, doubles = false, watched = () => true } = {}) {
  /** What is where nothing is drawn. */
  const ground = new Vector3()
  const grounded = () => void ground.set(...lit(isLight() ? CREAM : byNight))
  grounded()
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' })
  renderer.autoClear = false
  renderer.toneMapping = NoToneMapping
  renderer.outputColorSpace = LinearSRGBColorSpace // FINISH converts
  renderer.info.autoReset = false
  const gl = /** @type {WebGL2RenderingContext} */ (renderer.getContext())
  /** Whether the card is away: its driver starts again, or it has no memory left. It can go at any moment, also before there is a stage. */
  let lost = false
  let back = () => {}
  canvas.addEventListener('webglcontextlost', () => (lost = true))
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false
    back()
  })
  const card = gl.getExtension('WEBGL_debug_renderer_info')
  const name = String(gl.getParameter(card ? card.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  /** Whether it draws for the levels of LIGHT. It follows the video settings: `setLight` makes the buffers again. */
  let light = modest(name)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  const load = async (/** @type {string} */ file) => {
    /** @type {Record<string, BufferGeometry>} */
    const parts = {}
    ;(await new GLTFLoader().loadAsync(file)).scene.traverse((o) => {
      if (o instanceof Mesh) parts[o.name] = o.geometry
    })
    return parts
  }
  // The case of two discs is another model, and only a collection that has one pays for it.
  const [single, twin] = await Promise.all([load('/models/case.glb'), doubles ? load('/models/double.glb') : null])
  // What comes now is made on the card: if it went meanwhile, it is waited for.
  if (lost) await new Promise((resolve, reject) => {
    back = () => resolve(null)
    setTimeout(reject, AWAY, new Error('The card did not come back'))
  })

  // Kept as pixels, not a live 2D canvas that a hidden page or context restore can empty.
  const lines = hairlines()
  const hairPixels = typeof lines?.getContext === 'function' ? /** @type {OffscreenCanvasRenderingContext2D | null} */ (lines.getContext('2d'))?.getImageData?.(0, 0, lines.width, lines.height) : null
  const hair = hairPixels ? Object.assign(new DataTexture(new Uint8Array(hairPixels.data.buffer), hairPixels.width, hairPixels.height), { flipY: true, generateMipmaps: true }) : new CanvasTexture(lines)
  hair.wrapS = hair.wrapT = RepeatWrapping
  hair.minFilter = LinearMipmapLinearFilter
  hair.magFilter = LinearFilter
  hair.anisotropy = anisotropy
  hair.needsUpdate = true

  const roomMap = new WebGLCubeRenderTarget(ROOM_SIDE, { type: HalfFloatType, format: RGFormat, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: false, depthBuffer: false })
  const spreads = Math.log2(ROOM_SIDE) + 1
  roomMap.texture.mipmaps = Array.from({ length: spreads }, (_, i) => /** @type {any} */ ({ width: ROOM_SIDE >> i, height: ROOM_SIDE >> i, data: null }))
  /** Lights the room: once, and again if the card was taken away. */
  function lightRoom() {
    const uniforms = { uFace: { value: new Matrix3() }, uWide: { value: 0 } }
    const material = new ShaderMaterial({ ...ROOM, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, side: DoubleSide })
    const scene = new Scene().add(Object.assign(new Mesh(full, material), { frustumCulled: false }))
    // Across, up and forward on each face, as cards have them.
    const faces = [[0, 0, -1, 0, -1, 0, 1, 0, 0], [0, 0, 1, 0, -1, 0, -1, 0, 0], [1, 0, 0, 0, 0, 1, 0, 1, 0], [1, 0, 0, 0, 0, -1, 0, -1, 0], [1, 0, 0, 0, -1, 0, 0, 0, 1], [-1, 0, 0, 0, -1, 0, 0, 0, -1]]
    for (let spread = 0; spread < spreads; spread++) {
      uniforms.uWide.value = (2 ** spread - 1) / 100
      faces.forEach((axes, face) => {
        uniforms.uFace.value.fromArray(axes)
        roomMap.viewport.set(0, 0, ROOM_SIDE >> spread, ROOM_SIDE >> spread)
        renderer.setRenderTarget(roomMap, face, spread)
        renderer.render(scene, flat)
      })
    }
    renderer.setRenderTarget(null)
    material.dispose()
  }

  /** The pixels of the picture being drawn, and those the buffers were made for: `size` is less while a weak card draws what moves. */
  const size = new Vector2(1, 1)
  const whole = new Vector2(1, 1)
  const zoomPixels = new Vector2(1, 1)
  const shared = {
    uClose: { value: 0 },
    uDisc: { value: DISC },
    uRadius: { value: DISC_RADIUS },
    uSpin: { value: 0 },
    uFocus: { value: 0 },
    uLit: { value: 0 },
    uKeen: { value: 0 },
    uPlain: { value: new Vector4(0, 0, 0, 0) },
    uDim: { value: 0 },
    uRoom: { value: roomMap.texture },
    uPrint: { value: /** @type {Texture | null} */ (null) },
    uLabel: { value: /** @type {Texture | null} */ (null) },
    uFront: { value: /** @type {Texture | null} */ (null) },
    uBehind: { value: /** @type {Texture | null} */ (null) },
    uBooklet: { value: 0 },
    uHairlines: { value: hair },
    uSize: { value: size },
    uBend: { value: 0.006 },
    uShine: { value: 1 },
    uShelfFrost: { value: 0 },
    uWear: { value: 0 },
    uWearSeed: { value: new Vector4(0, 0, 1, 0) },
    uWearMap: { value: /** @type {Texture | null} */ (null) }
  }
  const solid = (/** @type {string} */ fragmentShader, extra = {}, side = /** @type {import('three').Side} */ (DoubleSide), worn = false) =>
    themed(new ShaderMaterial({ vertexShader: SOLID.vertexShader, fragmentShader, uniforms: { ...shared, ...extra }, ...(worn ? { defines: { WORN: 1 } } : {}), blending: NoBlending, side }))
  const PLASTIC = phone ? { ...GLASS, fragmentShader: HALF + GLASS.fragmentShader } : GLASS
  /** Light added to what is there; on a light page, where there is no room for more, it can also be taken. */
  const ADDS = { light: { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }, dark: { blending: AdditiveBlending } }
  const glass = (/** @type {number} */ tint, { lines = false, face = false, worn = false } = {}) =>
    themed(new ShaderMaterial({
      ...(lines ? PLASTIC : GLASS),
      uniforms: { ...shared, uTint: { value: tint } },
      side: DoubleSide,
      ...(lines ? { defines: { LINES: 1 }, transparent: true, depthWrite: false, forceSinglePass: true } : { defines: { ...(face ? { FACE: 1 } : {}), ...(worn ? { WORN: 1 } : {}) }, blending: NoBlending })
    }), lines ? ADDS : undefined)

  const ribbonOf = () => themed(new ShaderMaterial({ ...RIBBON, uniforms: shared, side: DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true }), ADDS)
  const ribbon = ribbonOf()

  /** It lets through what is already there instead of bending it, so nothing has to be averaged for it: in the views, and close up for cases too small for their bends to be seen. */
  const plain = (/** @type {number} */ tint, face = false, worn = false) =>
    themed(new ShaderMaterial({
      ...PLASTIC, uniforms: { ...shared, uTint: { value: tint } }, defines: { PLAIN: 1, ...(face ? { FACE: 1 } : {}), ...(worn ? { WORN: 1 } : {}) }, side: DoubleSide, forceSinglePass: true,
      transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: SrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor
    }))
  /**
   * Only its depth: of a clear piece, just the wall nearest to the eye is seen. A hair further back than it is: the wall is
   * then drawn by another program, and where the last digit of the two came out different it was full of holes, others in each picture.
   */
  const hollow = new ShaderMaterial({ vertexShader: GLASS.vertexShader, fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }', side: DoubleSide, colorWrite: false, polygonOffset: true, polygonOffsetUnits: 16 })

  const caseMatrix = new Matrix4()
  const lidMatrix = new Matrix4()
  const wordsMatrix = new Matrix4()
  /** The first tray of a case of two discs, which swings from the spine as the lid does. */
  const leafMatrix = new Matrix4()
  /** @param {[BufferGeometry, import('three').Material][]} items @param {Matrix4} matrix */
  const group = (items, matrix) => {
    const scene = new Scene()
    scene.matrixWorldAutoUpdate = false
    for (const [geometry, material] of items) {
      const mesh = new Mesh(geometry, material)
      mesh.matrixAutoUpdate = false
      mesh.matrixWorld = matrix
      mesh.frustumCulled = false
      scene.add(mesh)
    }
    return scene
  }
  const frontPaper = solid(SOLID.paper, { uBlank: { value: 0 }, uWide: { value: 1 }, uCard: { value: 0 } })
  const sidePaper = solid(SOLID.paper, { uBlank: { value: 0 }, uWide: { value: 1 }, uCard: { value: 0 } })
  const bare = solid(SOLID.paper, { uBlank: { value: 1 }, uWide: { value: 1 }, uCard: { value: 0 } })
  const dim = new MeshBasicMaterial({ color: new Color(0.012, 0.011, 0.011), side: BackSide })
  /** Those of the walls of the cases, which are only there by day. @type {Set<Mesh>} */
  const lining = new Set()
  /** What those that stand between others have the same is drawn at once for all of them. A material is for one way of drawing: these are for that one. */
  const together = { ribbon: ribbonOf(), hollow: hollow.clone(), plain: plain(0.1), bare: Object.assign(solid(SOLID.paper, bare.uniforms), { defines: { MANY: 1 } }), dim: dim.clone() }
  /** The parts whose edges, when too thin, are left to the ribbons. The tray's are inside the base's, a hair away, and have none of their own; a tray that hangs from the spine has its own. */
  const EDGED = ['base', 'lid', 'tray', 'tray_a']
  /**
   * Everything a case is drawn with, from the parts of its model: the discs and papers, and the plastic in pieces.
   * @param {Record<string, BufferGeometry>} parts @param {boolean} leaf whether it has a second tray, hung from the spine, with the first disc
   */
  function modelOf(parts, leaf) {
    const merged = (/** @type {string[]} */ ...names) =>
      mergeGeometries(
        names.map((name) => {
          const g = parts[name].clone()
          for (const key of Object.keys(g.attributes)) if (key !== 'position' && key !== 'normal') g.deleteAttribute(key)
          // Between the rim of the lid's walls and the base's there are 0.3 millimetres.
          const z = g.getAttribute('position')
          g.setAttribute('slit', new Float32BufferAttribute(Array.from({ length: z.count }, (_, i) => (name === 'lid' && Math.abs(z.getZ(i)) < 1e-3 ? 0.03 : 0)), 1))
          const edged = EDGED.includes(name) ? onEdges(z.array, g.getAttribute('normal').array, /** @type {import('three').BufferAttribute} */ (g.getIndex()).array) : new Float32Array(z.count)
          return g.setAttribute('edged', new Float32BufferAttribute(edged, 1))
        })
      )
    /** The edges of a part. @param {string} name */
    const ribbons = (name) => {
      const from = merged(name)
      const made = bevelsOf(from.getAttribute('position').array, from.getAttribute('normal').array, /** @type {import('three').BufferAttribute} */ (from.getIndex()).array)
      const g = new BufferGeometry().setIndex(made.index)
      for (const [key, list, each] of /** @type {const} */ ([['position', made.position, 3], ['normal', made.normal, 3], ['along', made.along, 3], ['reach', made.reach, 1]])) g.setAttribute(key, new Float32BufferAttribute(list, each))
      return /** @type {[BufferGeometry, ShaderMaterial]} */ ([g, ribbon])
    }
    /** What a piece of plastic is drawn with. @param {BufferGeometry} whole @param {number} tint @param {Matrix4} matrix @param {[BufferGeometry, ShaderMaterial]} edges */
    const looks = (whole, tint, matrix, edges) => {
      const [flat, rest] = [facesOf(whole, true), facesOf(whole, false)]
      return {
        lines: group([[rest, glass(0, { lines: true })], edges], matrix),
        surface: group([[rest, glass(tint)], [flat, glass(tint, { face: true })]], matrix),
        hollow: group([[whole, hollow]], matrix),
        plain: group([[rest, plain(tint)], [flat, plain(tint, true)]], matrix),
        /** Saved references so worn variants reuse the exact same geometries only when wear is turned on. */
        wearParts: { flat, rest, tint, matrix },
        worn: /** @type {{ surface: Scene, plain: Scene } | null} */ (null)
      }
    }
    const solids = group(
      [
        [parts.print, solid(SOLID.print, {}, FrontSide)], // only one side of the disc is ever seen
        [parts.mirror, solid(SOLID.mirror, {}, FrontSide)],
        [parts.edge, solid(SOLID.edge)],
        [parts.label_front, frontPaper],
        [parts.label_side, sidePaper],
        [parts.paper_right, bare],
        [parts.paper_back, bare]
      ],
      caseMatrix
    )
    const disc = group([[parts.print, solid(SOLID.print, {}, FrontSide)], [parts.mirror, solid(SOLID.mirror, {}, FrontSide)], [parts.edge, solid(SOLID.edge)]], caseMatrix)
    const baseEdges = ribbons('base')
    const lidEdges = ribbons('lid')
    const body = merged('base', 'tray', 'rings', 'hub', 'inner')
    /** Without the rings in its corners, which have half of all its triangles. */
    const simple = merged('base', 'tray', 'hub')
    const lid = merged('lid')
    const pieces = {
      body: {
        edges: baseEdges[0],
        ...looks(body, 0.1, caseMatrix, baseEdges),
        few: group([[facesOf(simple, false), glass(0, { lines: true })], baseEdges], caseMatrix),
        /** The outside edge still catches the light when the tray's fine lines are left out in a view change. */
        edgeOnly: group([baseEdges], caseMatrix),
        /** With rings of fewer triangles, for a telephone that cannot keep up. */
        coarse: phone ? looks(merged('base', 'tray', 'rings_few', 'hub', 'inner'), 0.1, caseMatrix, baseEdges) : null,
        /** Without the rings in the corners, which have half of all its triangles: for a case too far to show them. */
        far: looks(simple, 0.1, caseMatrix, baseEdges)
      },
      lid: { edges: lidEdges[0], ...looks(lid, 0.045, lidMatrix, lidEdges), few: group([lidEdges], lidMatrix) }
    }
    // The second tray, hanging from the spine with the first disc: it swings out like the page of a book.
    const hang = () => {
      const edges = ribbons('tray_a')
      const simpler = merged('tray_a', 'hub_a')
      return {
        ...looks(merged('tray_a', 'rings_a', 'hub_a', 'inner_a'), 0.1, leafMatrix, edges),
        few: group([[facesOf(simpler, false), glass(0, { lines: true })], edges], leafMatrix),
        coarse: phone ? looks(merged('tray_a', 'rings_few_a', 'hub_a', 'inner_a'), 0.1, leafMatrix, edges) : null,
        far: looks(simpler, 0.1, leafMatrix, edges)
      }
    }
    const leafDisc = leaf ? group([[parts.print_a, solid(SOLID.print, {}, FrontSide)], [parts.mirror_a, solid(SOLID.mirror, {}, FrontSide)], [parts.edge_a, solid(SOLID.edge)]], leafMatrix) : null
    return {
      parts, leaf, solids, disc, shell: merged('base', 'lid'), pieces: { ...pieces, leaf: leaf ? hang() : null }, leafDisc,
      worn: /** @type {{ solids: Scene, shelfSolids: Scene, disc: Scene, leafDisc: Scene | null } | null} */ (null)
    }
  }
  /**
   * A case that stands between others, seen by its spine: the shell, its paper, the cover, and dark inside. The disc and the tray
   * are not seen there, and they are nearly all of what it takes to draw one. @param {ReturnType<typeof modelOf>} model @param {number} deep how much deeper it is than the case of one disc
   */
  function edgeOf({ parts, pieces, shell }, deep) {
    const inside = new BoxGeometry(13.2, 11.8, 0.86 + deep).translate(0.2, 0, -0.05 - deep / 2)
    // The far walls of the case and of the hair of air beside it, dark: by day the page is seen through the plastic, as light teeth between one paper and the next. By night it is as dark as they are.
    const walls = new BoxGeometry(13.6, 12.3, 1.36 + deep).translate(0.2, 0, 0.06 - deep / 2)
    const papers = (/** @type {ShaderMaterial} */ side) => lined(group([[parts.label_side, side], [inside, bare], [walls, dim]], caseMatrix))
    const shellOf = (/** @type {BufferGeometry} */ walls) => group([[pieces.body.edges, ribbon], [pieces.lid.edges, ribbon], [walls, hollow], [facesOf(walls, false), plain(0.1)]], caseMatrix)
    /** The most of them that are drawn at once. */
    const MOST = 1024
    const places = new InstancedBufferAttribute(new Float32Array(16 * MOST), 16).setUsage(DynamicDrawUsage)
    const tints = new InstancedBufferAttribute(new Float32Array(3 * MOST), 3).setUsage(DynamicDrawUsage)
    inside.setAttribute('tint', tints)
    const lined = (/** @type {Scene} */ scene) => {
      for (const mesh of scene.children) if (mesh instanceof Mesh && mesh.geometry === walls) lining.add(Object.assign(mesh, { visible: isLight() }))
      return scene
    }
    /** @param {[BufferGeometry, import('three').Material][]} items */
    const many = (items) => {
      const scene = new Scene()
      scene.matrixWorldAutoUpdate = false
      for (const [geometry, material] of items) {
        const mesh = Object.assign(new InstancedMesh(geometry, material, 0), { matrixAutoUpdate: false, frustumCulled: false })
        mesh.instanceMatrix = places
        scene.add(mesh)
      }
      return scene
    }
    const shellsOf = (/** @type {BufferGeometry} */ walls) => many([[pieces.body.edges, together.ribbon], [pieces.lid.edges, together.ribbon], [walls, together.hollow], [facesOf(walls, false), together.plain]])
    // Nine of ten of its triangles are how round its corners are. Where those are thinner than what is drawn along them, nobody sees them, and there can be hundreds of cases.
    return { papers: papers(sidePaper), worn: /** @type {Scene | null} */ (null), dress: papers, shell: shellOf(shell), far: shellOf(largeOf(shell, 0.03)),
      all: {
        most: MOST, places, tints, count: 0, high: 0,
        label: group([[parts.label_side, sidePaper]], caseMatrix), wornLabel: /** @type {Scene | null} */ (null), dressLabel: (/** @type {ShaderMaterial} */ side) => group([[parts.label_side, side]], caseMatrix),
        insides: lined(many([[inside, together.bare], [walls, together.dim]])), shells: shellsOf(shell), far: shellsOf(largeOf(shell, 0.03))
      }
    }
  }
  const models = { single: modelOf(single, false), double: twin ? modelOf(twin, true) : null }
  const edges = { single: edgeOf(models.single, 0), double: models.double ? edgeOf(models.double, DROP) : null }
  /** The booklet of the classic skin, a sheet of paper against the inside of the lid, turning with it: the cover in front, black card behind. */
  const sheetGeometry = (() => {
    const half = 5.82
    const [x0, x1, y0, y1] = [DISC.x - half, DISC.x + half, -half, half]
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([x0, y0, BOOKLET_Z, x1, y0, BOOKLET_Z, x1, y1, BOOKLET_Z, x0, y0, BOOKLET_Z, x1, y1, BOOKLET_Z, x0, y1, BOOKLET_Z], 3))
    g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, 1]).flat(), 3))
    g.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2))
    return g
  })()
  const sheetOf = group([[sheetGeometry, solid(SOLID.front)]], lidMatrix)
  /** Lazily created worn scenes and shared wear texture: nothing is allocated or compiled while wear is off. */
  /** @type {Scene | null} */
  let wornSheetOf = null
  /** @type {Scene[]} */
  let wornGroups = []
  let wearReady = false
  /** The marks of use, one map for all the cases. @type {import('./worn.js').WearMap | null} */
  let marks = null
  /** They take about a fifth of a second to work out, and four times that on a slow machine: a worker does it. */
  const marksMade = () => new Promise((done, wrong) => {
    const worker = new Worker('/src/volume/wear-worker.js', { type: 'module' })
    const end = (/** @type {() => void} */ then) => {
      worker.terminate()
      then()
    }
    worker.onmessage = ({ data }) => end(() => (data.map ? done(data.map) : wrong(new Error(data.error))))
    worker.onerror = () => end(() => wrong(new Error('wear worker')))
    worker.postMessage({ job: 0, map: 1024 })
  })
  function ensureWorn() {
    if (wearReady) return
    wearReady = true
    const { data, width, height } = marks ?? wearMap(1024)
    marks = null // the card has them from here on
    const tex = new DataTexture(data, width, height)
    tex.wrapS = tex.wrapT = RepeatWrapping
    tex.magFilter = LinearFilter
    tex.minFilter = LinearMipmapLinearFilter
    tex.generateMipmaps = true
    tex.colorSpace = NoColorSpace
    tex.anisotropy = Math.min(4, anisotropy)
    tex.needsUpdate = true
    shared.uWearMap.value = tex

    const wornFrontPaper = solid(SOLID.paper, { uBlank: frontPaper.uniforms.uBlank, uWide: frontPaper.uniforms.uWide, uCard: frontPaper.uniforms.uCard }, DoubleSide, true)
    const wornSidePaper = solid(SOLID.paper, { uBlank: sidePaper.uniforms.uBlank, uWide: sidePaper.uniforms.uWide, uCard: sidePaper.uniforms.uCard }, DoubleSide, true)
    for (const edge of [edges.single, edges.double]) if (edge) {
      edge.worn = edge.dress(wornSidePaper)
      edge.all.wornLabel = edge.all.dressLabel(wornSidePaper)
    }
    const wornPrint = solid(SOLID.print, {}, FrontSide, true)
    const wornMirror = solid(SOLID.mirror, {}, FrontSide, true)
    const edgeMat = solid(SOLID.edge)
    const plainPrint = solid(SOLID.print, {}, FrontSide)
    const plainMirror = solid(SOLID.mirror, {}, FrontSide)
    wornSheetOf = group([[sheetGeometry, solid(SOLID.front, {}, DoubleSide, true)]], lidMatrix)

    /** @param {{ wearParts: { flat: BufferGeometry, rest: BufferGeometry, tint: number, matrix: Matrix4 }, worn: { surface: Scene, plain: Scene } | null }} piece */
    const dressPiece = (piece) => {
      const { flat, rest, tint, matrix } = piece.wearParts
      piece.worn = {
        surface: group([[rest, glass(tint, { worn: true })], [flat, glass(tint, { face: true, worn: true })]], matrix),
        plain: group([[rest, plain(tint, false, true)], [flat, plain(tint, true, true)]], matrix)
      }
      wornGroups.push(piece.worn.surface, piece.worn.plain)
    }

    wornGroups = [wornSheetOf]
    for (const model of [models.single, models.double]) {
      if (!model) continue
      const { parts, leaf, pieces } = model
      model.worn = {
        solids: group(
          [[parts.print, wornPrint], [parts.mirror, wornMirror], [parts.edge, edgeMat], [parts.label_front, wornFrontPaper], [parts.label_side, wornSidePaper], [parts.paper_right, bare], [parts.paper_back, bare]],
          caseMatrix
        ),
        shelfSolids: group(
          [[parts.print, plainPrint], [parts.mirror, plainMirror], [parts.edge, edgeMat], [parts.label_front, wornFrontPaper], [parts.label_side, wornSidePaper], [parts.paper_right, bare], [parts.paper_back, bare]],
          caseMatrix
        ),
        disc: group([[parts.print, wornPrint], [parts.mirror, wornMirror], [parts.edge, edgeMat]], caseMatrix),
        leafDisc: leaf ? group([[parts.print_a, wornPrint], [parts.mirror_a, wornMirror], [parts.edge_a, edgeMat]], leafMatrix) : null
      }
      wornGroups.push(model.worn.solids, model.worn.shelfSolids, model.worn.disc, ...(model.worn.leafDisc ? [model.worn.leafDisc] : []))
      dressPiece(pieces.body)
      if (pieces.body.coarse) dressPiece(pieces.body.coarse)
      dressPiece(pieces.lid)
      if (pieces.leaf) {
        dressPiece(pieces.leaf)
        if (pieces.leaf.coarse) dressPiece(pieces.leaf.coarse)
      }
    }
  }

  /** The classic case's tray card: what is seen from behind, over the disc, as in a jewel case that has one. It is only seen from the back. @param {number} deep how far back the case goes */
  const trayCardOf = (deep) => {
    const [x0, x1, y0, y1, z] = [-5.55, 6.95, -6.05, 6.05, -deep + 0.14]
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([x0, y0, z, x1, y1, z, x1, y0, z, x0, y0, z, x0, y1, z, x1, y1, z], 3))
    g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, -1]).flat(), 3))
    return group([[g, solid(SOLID.card, {}, FrontSide)]], caseMatrix)
  }
  const trayCards = { single: trayCardOf(0.625), double: trayCardOf(0.625 + DROP) }

  const listInk = {
    uList: { value: /** @type {Texture | null} */ (null) },
    uRows: { value: [new Vector4(), new Vector4(), new Vector4()] },
    uLit: { value: [0, 0, 0] },
    uInks: { value: [new Color(), new Color(), new Color()] },
    uHead: { value: 0 },
    uRolls: { value: 0 },
    uInk: { value: 0 },
    uMark: { value: new Vector2() },
    uTold: { value: new Vector4() },
    uBars: { value: new Vector3() },
    uSlide: { value: new Vector2(0, 1) },
    uPage: { value: new Vector2(0, 1) },
    uFolds: { value: new Vector3(1, 1, 0) },
    uLeaf: { value: new Matrix4() },
    uHangs: { value: 0 },
    uWhole: { value: 0 }
  }
  /** @param {(at: { x: number, y: number }) => { x: number, y: number }} [read] @param {number} [z] @param {number} [size] */
  const sheet = (read = (at) => at, z = LIST.z, size = 1) => {
    const corners = [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]].map(([x, y]) => ({ x: x * PRINT.width, y: y * PRINT.height }))
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(corners.flatMap(({ x, y }) => [...aboutMiddle(LIST.left - x, LIST.top - y, size), z]), 3))
    g.setAttribute('normal', new Float32BufferAttribute(corners.flatMap(() => [0, 0, -1]), 3))
    g.setAttribute('uv', new Float32BufferAttribute(corners.map(read).flatMap(({ x, y }) => [x / PRINT.width, y / PRINT.height]), 2))
    return g
  }
  const uPaper = { value: new Color() }
  const paperOf = group([[sheet(undefined, SHEET_Z), solid(SOLID.sheet, { uPaper, uVeil: { value: 1 }, uAside: { value: 0 } })]], lidMatrix)
  const paperOnItsSide = group([[sheet(onItsSide, SHEET_Z), solid(SOLID.sheet, { uPaper, uVeil: { value: 1 }, uAside: { value: 1 } })]], lidMatrix)
  const backPaper = (/** @type {boolean} */ aside) => {
    const g = group([[sheet(aside ? onItsSide : undefined, BACK_Z, BACK_SIZE), solid(SOLID.sheet, { uPaper, uVeil: { value: VEIL }, uAside: { value: aside ? 1 : 0 } })]], leafMatrix)
    g.traverse((/** @type {any} */ m) => { if (m.material) Object.assign(m.material, { transparent: true, blending: NormalBlending }) })
    return g
  }
  const [backSheet, backSheetOnItsSide] = [backPaper(false), backPaper(true)]
  /** Whether the back of the first tray is what is seen of it. @param {Placed} c */
  const backSeen = (c) => Boolean(c.double && models.double && c.leaf && c.open > 0.55) && eye.set(0, 0, 0).applyMatrix4(inverse.copy(leafMatrix).invert()).z < BACK_Z
  /** Of a list that is not there yet: the grey one. */
  const UNPRINTED = inksOf(null).paper
  const toColour = (/** @type {Color} */ to, /** @type {number[]} */ [r, g, b]) => to.setRGB(r / 255, g / 255, b / 255, SRGBColorSpace)
  const inkMaterial = (last = false) => themed(new ShaderMaterial({
    vertexShader: SOLID.vertexShader, fragmentShader: SOLID.list, uniforms: { ...shared, ...listInk }, defines: last ? { LAST: 1 } : {},
    side: DoubleSide, forceSinglePass: true, blending: NormalBlending, transparent: true, depthWrite: false, depthTest: !last
  }))
  const listMaterial = inkMaterial()
  const listPrint = group([[sheet(), listMaterial]], lidMatrix)
  const listOnItsSide = group([[sheet(onItsSide), listMaterial]], lidMatrix)
  const [backPrint, backPrintOnItsSide] = [group([[sheet(undefined, BACK_Z - 0.005, BACK_SIZE), listMaterial]], leafMatrix), group([[sheet(onItsSide, BACK_Z - 0.005, BACK_SIZE), listMaterial]], leafMatrix)]
  /**
   * The same, for after the last pass. The case is drawn with as many pixels as the card can keep up with, half of the screen's on some
   * phones: letters drawn among them were blurred, and larger they were as blurred. On the finished picture they have every pixel there is.
   */
  const lastMaterial = inkMaterial(true)
  const lastPrint = group([[sheet(), lastMaterial]], lidMatrix)
  const lastOnItsSide = group([[sheet(onItsSide), lastMaterial]], lidMatrix)
  const [backLast, backLastOnItsSide] = [group([[sheet(undefined, BACK_Z - 0.005, BACK_SIZE), lastMaterial]], leafMatrix), group([[sheet(onItsSide, BACK_Z - 0.005, BACK_SIZE), lastMaterial]], leafMatrix)]
  /** The case whose list waits for the last pass. @type {Placed | null} */
  let lettered = null
  /** Whether its list can be drawn last: it is open and seen from the front, so that nothing of the case is before it but the tray that hangs from the spine. @param {Placed} c */
  function bareList(c) {
    if (!c.list || c.open <= 0.98 || (c.fade ?? 1) < 1 || (c.out ?? 1) < 1) return false
    setMatrices(c)
    return eye.set(0, 0, 0).applyMatrix4(inverse.copy(caseMatrix).invert()).normalize().z > 0.3
  }
  /** The part of a list that shows: that of the CD it is open at, or that of the other, as it was left. @param {List} list @param {number} [cd] 0 or 1 */
  function toPage({ page, left, slide, layout }, cd = page) {
    listInk.uSlide.value.set(cd === page ? slide.at : left[cd], longOf(layout)).divideScalar(PRINT.height)
    listInk.uPage.value.set(pagesOf(layout)[cd] ?? 0, layout.high).divideScalar(PRINT.height)
  }
  /** @param {List} list @param {number} open @param {number} [cd] which CD's part of it, in a case of two */
  function inkList(list, open, cd) {
    const { ink, inks, lit, mark, rolls, layout, folds, told, plays, bars } = list
    listInk.uTold.value.set(told?.x ?? 0, told?.y ?? (lit[0].rect?.height ?? 0) / 2, layout.size, plays)
    listInk.uBars.value.fromArray(bars.high)
    toPage(list, cd)
    listInk.uFolds.value.set(folds.n, folds.tall / PRINT.height, folds.pad / PRINT.height)
    const under = lit[2].rect
    listInk.uMark.value.set(mark, under ? under.height - layout.first / 2 + layout.size * 0.56 : 0)
    listInk.uRolls.value = rolls
    listInk.uHead.value = (layout.title.y + layout.title.height) / PRINT.height
    listInk.uList.value = ink
    ;[inks.ink, inks.on, inks.soft].forEach((c, i) => toColour(listInk.uInks.value[i], c))
    listInk.uInk.value = Math.min(1, Math.max(0, (open - 0.55) / 0.45)) ** 2
    lit.forEach(({ rect, amount }, i) => {
      listInk.uLit.value[i] = rect ? amount : 0
      if (rect) listInk.uRows.value[i].set(rect.x / PRINT.width, rect.y / PRINT.height, rect.width / PRINT.width, rect.height / PRINT.height)
    })
  }

  /** Half the weight, for light drawing: its dark tones are coarser, and the last pass's noise hides it. */
  const wide = mixesBadly(name) && drawsWide()
  const LIGHTER = wide ? { type: HalfFloatType } : { type: UnsignedInt101111Type, format: RGBFormat }
  /** The same, for the buffers of many samples. */
  const LIGHTEST = wide ? gl.RGBA16F : gl.R11F_G11F_B10F
  /** Whether the card can draw into RGBA16F, with samples and without: asked with a picture of one pixel. */
  function drawsWide() {
    if (!(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES)?.[0] >= 2)) return false
    const [framebuffer, colour] = [gl.createFramebuffer(), gl.createRenderbuffer()]
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.bindRenderbuffer(gl.RENDERBUFFER, colour)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour)
    const can = [0, 2].every((samples) => {
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA16F, 1, 1)
      return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    })
    gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    renderer.setRenderTarget(null)
    gl.deleteFramebuffer(framebuffer)
    gl.deleteRenderbuffer(colour)
    return can
  }
  const picture = () => ({ ...(light ? LIGHTER : { type: HalfFloatType }), minFilter: LinearFilter, magFilter: LinearFilter })
  /**
   * Where the cases are drawn, with several samples a pixel: their bevels are thinner than one. `copy` is
   * that picture with the samples averaged, for the plastic to bend; `shown`, for the last pass, is apart
   * from it because `copy` is in use while only part of the picture is drawn.
   */
  function createCanvas(lighter = light) {
    const how = { ...picture(), ...(lighter ? LIGHTER : {}), depthBuffer: false }
    const [target, copy, shown] = [0, 1, 2].map(() => new WebGLRenderTarget(1, 1, how))
    const own = () => {
      const many = gl.createFramebuffer()
      // From the start, and not once it has a size: three makes its own for one that has none, and then takes for its own, and
      // deletes, the one that is there when the size changes. A page that starts out of sight has no size until it is seen.
      // Missing from three's types; made for headsets, which bring their own framebuffer too.
      ;/** @type {any} */ (renderer).setRenderTargetFramebuffer(target, many)
      return { many, colour: gl.createRenderbuffer(), depth: gl.createRenderbuffer() }
    }
    const made = {
      target, copy, shown, samples: 0, ...own(),
      /** After the card was taken away. */
      again: () => void Object.assign(made, own()),
      /** Gives back all it took of the card. */
      dispose() {
        for (const t of [target, copy, shown]) t.dispose()
        gl.deleteFramebuffer(made.many)
        gl.deleteRenderbuffer(made.colour)
        gl.deleteRenderbuffer(made.depth)
      },
      /** @param {number} w @param {number} h @param {number} samples @param {boolean} asks whether the card has to say if there was room @returns {boolean} false when it says there was not */
      resize(w, h, samples, asks) {
        for (const t of [target, copy, shown]) t.setSize(w, h)
        renderer.state.bindFramebuffer(gl.FRAMEBUFFER, made.many)
        for (const [buffer, format, at] of /** @type {const} */ ([[made.colour, lighter ? LIGHTEST : gl.RGBA16F, gl.COLOR_ATTACHMENT0], [made.depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]])) {
          gl.bindRenderbuffer(gl.RENDERBUFFER, buffer)
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h)
          if (at === gl.COLOR_ATTACHMENT0) made.samples = gl.getRenderbufferParameter(gl.RENDERBUFFER, gl.RENDERBUFFER_SAMPLES)
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, buffer)
        }
        gl.bindRenderbuffer(gl.RENDERBUFFER, null)
        const whole = !asks || gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
        renderer.initRenderTarget(copy)
        renderer.initRenderTarget(shown)
        return whole
      }
    }
    return made
  }
  let fine = createCanvas()
  /** For the first pictures of a movement, while the card wakes. */
  let quick = light ? null : createCanvas(true)
  /** Whether recreating `quick` failed at the current size and light mode: never retried until either changes. */
  let quickFailed = false
  /** For what stands still, a held volume or a shelf at rest: full resolution with smoothing even when the shelf runs at a low level. @type {ReturnType<typeof createCanvas> | null} */
  let solo = null
  let soloFailed = false
  /** With how many samples that one has fitted, at the size of now; -1 until the card has been asked. */
  let soloFits = -1
  let soloDrawn = false
  let soloPending = false
  const soloSize = new Vector2(1, 1)
  let soloShows = 1
  /** The canvas's pixels for each of the page's when it has all of the screen's. */
  let fullShows = 1
  /** Whether the last picture had letters on the canvas itself. */
  let letters = false
  let soloSamples = 0
  let soloNeeded = false
  let baseShows = 1
  let baseW = 1
  let baseH = 1
  const baseTexel = new Vector2()
  const zero = new Vector2(0, 0)
  /** The one being drawn on. */
  let on = fine
  const blurred = () => new WebGLRenderTarget(1, 1, { ...picture(), depthBuffer: false })
  let [softA, half, softB] = [blurred(), blurred(), blurred()]

  const pass = (/** @type {{ vertexShader: string, fragmentShader: string }} */ shader, /** @type {Record<string, { value: any }>} */ uniforms) => {
    const mesh = new Mesh(full, themed(new ShaderMaterial({ ...shader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending })))
    mesh.frustumCulled = false
    return { scene: new Scene().add(mesh), uniforms }
  }
  const blur = pass(BLUR, { uFrom: { value: null }, uStep: { value: new Vector2() } })
  const finish = pass({ ...FINISH, fragmentShader: phone ? `#define PHONE\n${FINISH.fragmentShader}` : FINISH.fragmentShader }, { uSharp: { value: fine.shown.texture }, uSoft: { value: softA.texture }, uTexel: { value: new Vector2() }, uFade: { value: 1 }, uMist: { value: 1 }, uZoom: { value: new Vector3(1, 0, 0) }, uPart: { value: new Vector2(1, 1) }, uLast: { value: new Vector2(1, 1) }, uBehind: { value: 0 }, uGround: { value: ground } })
  /** The same without what a picture with no haze has no use for. */
  const plainly = pass({ ...FINISH, fragmentShader: `#define PLAIN\n${phone ? '#define PHONE\n' : ''}${FINISH.fragmentShader}` }, finish.uniforms)
  // The finished picture, where the screen has more pixels than are drawn.
  const finished = new WebGLRenderTarget(1, 1, { depthBuffer: false })
  const stretch = pass(STRETCH, { uFrom: { value: finished.texture }, uDrawn: { value: size }, uEdge: { value: 0.5 }, uSimply: { value: false } })
  let stretched = false

  // Puts back what was behind a case, as much as the case is gone.
  const before = new ShaderMaterial({ ...BEFORE, uniforms: { uBefore: { value: fine.shown.texture }, uSize: { value: whole }, uGone: { value: 0 } }, depthTest: false, depthWrite: false, transparent: true, blending: NormalBlending })
  const veil = new Scene().add(Object.assign(new Mesh(full, before), { frustumCulled: false }))

  lightRoom()
  const camera = new PerspectiveCamera(42.7, 1, 1, 400)

  /** The most samples a pixel can have on this card. */
  const mostOf = () => /** @type {Int32Array | null} */ (gl.getInternalformatParameter(gl.RENDERBUFFER, light ? LIGHTEST : gl.RGBA16F, gl.SAMPLES))?.[0] ?? 0 // a card that is away says nothing
  let most = mostOf()
  /** What the buffers were made for. */
  let made = ''
  /** The most samples the card has said there was room for. */
  let room = 0
  /** Whether the rings in the corners go without their lines. */
  let fewer = false
  /** Whether we are at the lowest quality level (no MSAA). */
  let least = false
  /** How many of the pixels, each way, while the shelf moves: under 1 on a telephone that cannot keep up, whose rings have fewer triangles too. */
  let moving = 1
  const haste = createHaste()
  /** Whether the last picture had only those. */
  let hasty = false
  // The low shelf fades its edge frost in and out, rather than blinking as a drag begins or ends.
  let frostMix = 1
  let frostAt = 0
  let frostChanging = false
  /** The video settings that are drawn, and not made. */
  const looked = { haze: true, detail: 0 }
  /**
   * The settings of the video menu that are drawn and not made: they hold from the next picture, with nothing to wait for.
   * @param {{ shine?: 'off' | 'soft' | 'full', shadows?: 'off' | 'on', detail?: number }} how `detail`: the nearest cases drawn at their best, 0 for all
   */
  function look({ shine, shadows, detail }) {
    if (shine) shared.uShine.value = shine === 'full' ? 1 : shine === 'soft' ? 0.5 : 0
    if (shadows) looked.haze = shadows === 'on'
    if (detail !== undefined) looked.detail = detail
  }

  /** Gives back the light buffer kept only for waking from rest; made again on the next movement that wants it. */
  function dropSolo() {
    if (!solo) return
    if (on === solo) on = fine
    solo.dispose()
    solo = null
    soloDrawn = false
  }
  /** Whether what stands still would be drawn finer than it moves. A telephone's memory is small: there only what is in the hand is. Without a card one such picture takes seconds. @param {boolean} [inHand] */
  const canRest = (inHand = false) => (!phone || inHand) && soloNeeded && !soloFailed && !isSoftware(name)
  function setCanvasScale(/** @type {number} */ shows) {
    const pw = Math.floor(baseW * shows)
    const ph = Math.floor(baseH * shows)
    if (renderer.domElement.width !== pw || renderer.domElement.height !== ph) {
      renderer.setPixelRatio(shows)
      renderer.setSize(baseW, baseH, false)
    }
  }
  /**
   * Without a card Chrome never gives back what a canvas took before it changed its size, and each volume taken in the hand would
   * change it twice. So from the first one on it keeps the larger size, and the shelf is stretched over it here and not by the page.
   */
  let holds = false
  function holdCanvas() {
    holds = true
    if (!light || baseShows >= soloShows) return
    baseShows = soloShows
    stretched = true
    finished.setSize(whole.x, whole.y)
  }
  function shed() {
    dropSolo()
    if (!quick) return
    if (on === quick) on = fine
    quick.dispose()
    quick = null
  }
  /**
   * Something else covers all of it, for minutes: what it is drawn on is given back, until the next `resize`. What is drawn stays on the card.
   * Without a card Chrome never gives back what a canvas took before it changed its size, so there the canvas stays.
   */
  function unseen() {
    shed()
    fine.resize(1, 1, 0, false)
    made = ''
    if (isSoftware(name)) return
    renderer.setSize(1, 1, false)
    renderer.setRenderTarget(null)
    renderer.clear() // the page takes its new size with a picture
  }

  /**
   * Draws light or not from now on, as it would have from the start: the buffers are made again, of the other
   * kind, at the next `resize`. @param {boolean} next @returns {boolean} whether it changed
   */
  function setLight(next) {
    if (next === light) return false
    light = next
    renew()
    return true
  }
  /** All that is drawn on is made again, at the next `resize`. */
  function renew() {
    dropSolo()
    soloFailed = false
    soloFits = -1
    for (const c of quick ? [fine, quick] : [fine]) c.dispose()
    for (const t of [softA, half, softB]) t.dispose()
    fine = createCanvas()
    quick = light ? null : createCanvas(true)
    quickFailed = false
    on = fine
    ;[softA, half, softB] = [blurred(), blurred(), blurred()]
    finish.uniforms.uSharp.value = before.uniforms.uBefore.value = fine.shown.texture
    finish.uniforms.uSoft.value = softA.texture
    shared.uBehind.value = fine.copy.texture
    most = mostOf()
    made = ''
    room = 0
    quickFailed = false
  }
  /** Pictures drawn. */
  let pictures = 0
  /** Whether the card refuses the picture, though it is not away. It is only asked now and then: the answer waits for the card. @param {() => void} picture draws one */
  function refuses(picture) {
    // The card itself is asked too: the page is told a little after it goes. As it comes back all is drawn again anyway.
    if (lost || gl.isContextLost()) return false
    while (gl.getError() !== gl.NO_ERROR); // of before
    const before = pictures
    picture()
    if (gl.isContextLost()) return false
    return pictures === before || gl.getError() !== gl.NO_ERROR
  }

  /** The shape of the window, at once. The buffers stay: while a window is being stretched the page stretches the picture, drawn for its new shape. */
  function reshape() {
    camera.aspect = (canvas.clientWidth || 1) / (canvas.clientHeight || 1)
  }

  /**
   * Makes the buffers for the window as it is now, unless they already are. Heavy: once the window is still.
   * @param {import('./quality.js').Level} level @returns {boolean} false when the card has no room for them
   */
  function resize({ sharp, samples: wished, clear = false, fullSize = false, moving: part = 1 }) {
    const samples = Math.min(wished, most)
    reshape()
    fewer = clear
    least = wished === 0 || samples === 0
    moving = phone ? part : 1
    const ratio = light ? Math.min(phone ? 3 : 2, window.devicePixelRatio || 1) : window.devicePixelRatio || 1
    const w = canvas.clientWidth || 1
    const h = canvas.clientHeight || 1
    const wanted = [w, h, ratio, sharp, samples, fullSize].join()
    if (lost || wanted === made) return true
    made = wanted
    quickFailed = false
    dropSolo()
    soloFailed = false
    soloFits = -1
    const own = (w * h * ratio * ratio) / 1e6
    const k = fineness(own, sharp, fullSize)
    whole.set(Math.round(w * ratio * k), Math.round(h * ratio * k))
    size.copy(whole)
    // The canvas has the screen's pixels whatever the level. On a weak card the page itself stretches it.
    const shows = ratio * (light ? Math.min(1, k) : shownOf(own))
    baseShows = shows
    baseW = w
    baseH = h
    const fullK = fineness(own, 1, false)
    soloSize.set(Math.round(w * ratio * fullK), Math.round(h * ratio * fullK))
    soloShows = ratio * (light ? Math.min(1, fullK) : shownOf(own))
    fullShows = ratio * shownOf(own)
    soloSamples = Math.min(4, most)
    stretched = !light && k < shownOf(own)
    if (holds) holdCanvas()
    // A canvas that changes its size is wiped. With letters on it, it has the screen's pixels at any level: it stays.
    setCanvasScale(letters ? Math.max(baseShows, fullShows) : baseShows)
    // A slower frame must not let a pinch go past what the print can show when the
    // phone draws at full quality again. Keep the PC's existing drawing dimensions.
    if (phone) zoomPixels.set(w, h).multiplyScalar(ratio * fineness(own, 1)).floor()
    else zoomPixels.set(renderer.domElement.width, renderer.domElement.height).min(size)
    finished.setSize(stretched ? size.x : 1, stretched ? size.y : 1)
    // Asking the card waits for all it has been given to do, half a second when it is slow. What has fitted once is not asked again.
    const asks = size.x * size.y * samples > room
    if (asks) while (gl.getError() !== gl.NO_ERROR); // not ours
    let full = !fine.resize(size.x, size.y, samples, asks)
    if (quick && !quick.resize(size.x, size.y, 2, asks)) full = true
    soloNeeded = fine.samples < soloSamples || whole.x < soloSize.x || whole.y < soloSize.y
    half.setSize(Math.round((540 * w) / h), 540)
    softA.setSize(Math.round((270 * w) / h), 270)
    softB.setSize(Math.round((270 * w) / h), 270)
    // With a pixel for each of the canvas's, there is nothing to average.
    baseTexel.set(1 / size.x, 1 / size.y).multiplyScalar(k > 1 ? 1 : 0)
    finish.uniforms.uTexel.value.copy(baseTexel)
    // Only the lack of memory counts: after the card comes back, letting go of what it had is an error too.
    if (asks) for (let e = gl.getError(); e !== gl.NO_ERROR; e = gl.getError()) full ||= e === gl.OUT_OF_MEMORY
    room = full ? 0 : Math.max(room, size.x * size.y * samples)
    return !full
  }

  // three makes its own things again when the card comes back; the buffers of many samples are ours.
  canvas.addEventListener('webglcontextlost', () => taken?.())
  canvas.addEventListener('webglcontextrestored', () => {
    most = mostOf()
    made = ''
    room = 0
    quickFailed = false
    dropSolo()
    soloFailed = false
    soloFits = -1
    fine.again()
    quick?.again()
    lightRoom()
    given?.()
  })

  /** Averages part of the picture: into `copy`, for a case's plastic to bend, or to be shown. @param {Rect} rect */
  function keepBehind([x, y, w, h], into = on.copy) {
    const averaged = /** @type {{ __webglFramebuffer: WebGLFramebuffer }} */ (renderer.properties.get(into)).__webglFramebuffer
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, on.many)
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, averaged)
    gl.blitFramebuffer(x, y, x + w, y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    renderer.setRenderTarget(on.target)
  }

  /** What grows dark behind a volume or a case that is out. */
  const dark = new ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform float uMuch; uniform vec3 uGround; void main() { gl_FragColor = vec4(uGround, uMuch); }',
    uniforms: { uMuch: { value: 0 }, uGround: { value: ground } }, transparent: true, depthTest: false, depthWrite: false
  })
  const night = new Scene()
  night.add(Object.assign(new Mesh(full, dark), { frustumCulled: false }))

  /** Where a shelf ends: what goes past it, at its sides or to another row, goes into the page. */
  const ends = new ShaderMaterial({
    vertexShader: FULL,
    fragmentShader: `varying vec2 vUv; uniform vec4 uFrame; uniform vec3 uSoft; uniform vec3 uZoom; uniform float uMuch; uniform vec3 uGround;
void main() {
  vec2 p = (vUv * 2.0 - 1.0 - uZoom.yz) / uZoom.x;
  float inside = 1.0 - smoothstep(uFrame.x - uSoft.x, uFrame.x, abs(p.x - uFrame.y));
  inside *= smoothstep(uFrame.z - uSoft.y, uFrame.z - uSoft.y * 0.4, p.y) * (1.0 - smoothstep(uFrame.w + uSoft.z * 0.5, uFrame.w + uSoft.z, p.y));
  gl_FragColor = vec4(uGround, uMuch * (1.0 - inside));
}`,
    uniforms: { uFrame: { value: new Vector4() }, uSoft: { value: new Vector3() }, uZoom: { value: new Vector3() }, uMuch: { value: 0 }, uGround: { value: ground } }, transparent: true, depthTest: false, depthWrite: false
  })
  const past = new Scene()
  past.add(Object.assign(new Mesh(full, ends), { frustumCulled: false }))

  /** What is drawn under all the cases, instead of black. @type {Scene | null} */
  let under = null
  /** The same, over the shelf, as the shelf goes and one volume stays in the hand: `much` of it, up to all. @type {{ scene: Scene, much: { value: number } } | null} */
  let over = null
  function behind(/** @type {Scene | null} */ scene, /** @type {typeof over} */ instead = null) {
    under = scene
    over = scene && instead
    finish.uniforms.uBehind.value = scene ? 1 : 0
  }
  // Whoever draws is told too, and asks for a picture.
  onTheme((light) => {
    grounded()
    for (const mesh of lining) mesh.visible = light
    dropSolo()
  })
  const corner = new Vector3()
  /** The pixels a case can touch, and `pad` half pictures more, or null when it is off screen. @param {Box3} box @param {number} [pad] @returns {Rect | null} */
  function coverage(box, pad = 0) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(caseMatrix)
      if (corner.z > -camera.near) return [0, 0, size.x, size.y] // too near the eye to project
      corner.project(camera)
      x0 = Math.min(x0, corner.x)
      x1 = Math.max(x1, corner.x)
      y0 = Math.min(y0, corner.y)
      y1 = Math.max(y1, corner.y)
    }
    const px = (/** @type {number} */ v, /** @type {number} */ s) => Math.min(1, Math.max(0, v * 0.5 + 0.5)) * s
    const [ax, ay] = [px(x0 - pad, size.x), px(y0 - pad, size.y)].map(Math.floor)
    const [bx, by] = [px(x1 + pad, size.x), px(y1 + pad, size.y)].map(Math.ceil)
    return bx > ax && by > ay ? [ax, ay, bx - ax, by - ay] : null
  }

  /** What the plastic bends in from outside its case, in half pictures. */
  const BENT = 0.04
  /** The pixels some discs cover, and `pad` picture heights more. @param {Placed[]} cases @param {number} pad @returns {Rect} */
  function aroundDiscs(cases, pad) {
    const rects = cases.map((c) => (setMatrices(c), coverage(c.double ? (c.leaf ? FAN : DISC_BOX_DOUBLE) : DISC_BOX, BENT * scale))).filter((rect) => rect !== null)
    if (!rects.length) return [0, 0, 0, 0]
    const [x, y, w, h] = around(rects)
    const more = Math.round(pad * size.y)
    const [x0, y0] = [Math.max(0, x - more), Math.max(0, y - more)]
    return [x0, y0, Math.min(size.x, x + w + more) - x0, Math.min(size.y, y + h + more) - y0]
  }

  const one = new Vector3(1, 1, 1)
  const step = new Matrix4()
  function setMatrices(/** @type {Placed} */ p) {
    caseMatrix.compose(p.position, p.quaternion, p.scale ?? one)
    // `pivot`: the opened pair turns about its own middle, not the tray's.
    if (p.pivot) caseMatrix.multiply(step.makeTranslation(p.pivot, 0, 0))
    lidMatrix.copy(caseMatrix)
    if (p.open > 0) {
      lidMatrix.multiply(step.makeTranslation(HINGE_X, 0, 0)).multiply(step.makeRotationY(-Math.PI * p.open)).multiply(step.makeTranslation(-HINGE_X, 0, 0))
    }
    leafMatrix.copy(caseMatrix)
    if (p.leaf) leafMatrix.multiply(step.makeTranslation(HINGE_X, 0, 0)).multiply(step.makeRotationY(-Math.PI * p.leaf)).multiply(step.makeTranslation(-HINGE_X, 0, 0))
  }
  /** What a case is drawn with: the model of two discs, when it is one and has been loaded. @param {Placed} c */
  const modelFor = (c) => (c.double && models.double) || models.single

  const eye = new Vector3()
  const inverse = new Matrix4()
  let drawn = 0
  let scale = 1

  /** Whether a case draws with wear right now; sets shared uniforms lazily if so. @param {Placed} c @param {boolean} allow */
  function setWear(c, allow) {
    const w = allow && c.wear && c.wear > 0 ? Math.min(1, c.wear) : 0
    if (w <= 0) return false
    ensureWorn()
    shared.uWear.value = w
    const s = c.wearSeed
    if (s) shared.uWearSeed.value.set(s[0], s[1], s[2], s[3])
    else shared.uWearSeed.value.set(0, 0, 1, 0)
    return true
  }

  /** Whether they stand one beside the other now, and are drawn as what is seen between two others. */
  let stands = false
  /** @param {Placed} c */
  const edged = (c) => {
    if (!stands || c.book || c.bare || c.open > 0 || c.out !== undefined) return false
    eye.set(0, 0, 0).applyMatrix4(inverse.copy(caseMatrix).invert())
    return -eye.x > 0.8 * eye.length()
  }
  const NONE = [0.05, 0.05, 0.05]
  /** @param {Scene} scene of pieces of many @param {number} n how many there are now */
  function counted(scene, n) {
    for (const mesh of scene.children) /** @type {InstancedMesh} */ (mesh).count = n
    return scene
  }
  const [volumesJoined, papersJoined] = [createJoined(kindOf), createJoined(() => 0)]
  /**
   * Draws volumes that stand between others all together. One by one, each changed the card's program three times, its shape and its numbers, and that was most of what a shelf took on graphics without a card of their own.
   * @param {Placed[]} volumes the farthest first
   */
  const shelve = (volumes) => volumesJoined.draw(renderer, camera, (add) => {
    for (const c of volumes) {
      setMatrices(c)
      // The same one can be in more than one place, and those with no cover yet share what stands for them: each is given as it is there.
      dressed(c).scene.traverseVisible((mesh) => { if (mesh instanceof Mesh) add(mesh) })
    }
  })
  /** And the papers of the spines of cases that stand so. @param {Placed[]} cases @param {boolean} close */
  const label = (cases, close) => papersJoined.draw(renderer, camera, (add) => {
    for (const c of cases) {
      setMatrices(c)
      const { all } = (c.double && edges.double) || edges.single
      const worn = setWear(c, close || !least)
      labelled(c)
      add(/** @type {Mesh} */ (((worn && all.wornLabel) || all.label).children[0]))
      shared.uPlain.value.w = 0
    }
  })
  /** What the paper of a spine says, and how wide it is. @param {Placed} c */
  function labelled(c) {
    shared.uLabel.value = c.skin.label
    if (c.waits && c.tint) shared.uPlain.value.set(c.tint[0], c.tint[1], c.tint[2], 1)
    sidePaper.uniforms.uBlank.value = 0
    sidePaper.uniforms.uWide.value = c.double ? DOUBLE_SPINE : SIDE_SPINE
    bare.uniforms.uCard.value = c.skin.front ? 1 : 0
  }
  /** One number for all that is drawn with the same program. @param {Mesh} mesh */
  function kindOf({ material }) {
    const { defines = {} } = /** @type {ShaderMaterial} */ (material)
    return 'ROUNDED' in defines ? 0 : 'BLOCK' in defines ? 2 : 1
  }
  /** A volume as it is now: its wear, its light, and which of its sides are seen. @param {Placed} c */
  function dressed(c) {
    const book = /** @type {Book} */ (c.book)
    book.setWear(c.wear ?? 0)
    const front = c.lit ?? 0
    book.setFocus(Math.max(c.focus ?? 0, front * CHOSEN.line), front * CHOSEN.light)
    if (book.setView) {
      const localEye = eye.set(0, 0, 0).applyMatrix4(inverse.copy(caseMatrix).invert())
      book.setView(localEye, on.samples === 0 ? 1.0 : 0, stands && !book.out)
    }
    book.group.matrix.copy(caseMatrix)
    book.scene.updateMatrixWorld(true)
    return book
  }
  /** The disc and the papers of the case the matrices are set for. @param {Placed} c @param {boolean} close @param {boolean} [among] what it has the same as the others is drawn with theirs */
  function printed(c, close, among = false) {
    if (c.book) return renderer.render(dressed(c).scene, camera)
    const model = modelFor(c)
    const worn = setWear(c, close || !least)
    if (edged(c)) {
      const edge = (c.double && edges.double) || edges.single
      labelled(c)
      if (!among) renderer.render((worn && edge.worn) || edge.papers, camera)
      shared.uPlain.value.w = 0
      if (!c.skin.front) return
      shared.uFront.value = c.skin.front
      return void renderer.render(sheetOf, camera)
    }
    // In a case of two, the one that lies on the base is the second: the first hangs from the spine.
    const twin = !c.bare && model.leafDisc !== null
    shared.uPrint.value = twin ? c.skin.print2 ?? c.skin.print : c.skin.print
    shared.uLabel.value = c.skin.label
    const localEye = eye.set(0, 0, 0).applyMatrix4(inverse.copy(caseMatrix).invert())
    const sideFacing = -localEye.x > Math.abs(localEye.z)
    frontPaper.uniforms.uBlank.value = showFrontSpineLabel(Boolean(c.skin.front), sideFacing) ? 0 : 2
    sidePaper.uniforms.uBlank.value = showSideSpineLabel(Boolean(c.skin.front), localEye) ? 0 : 2
    // The double case is deeper, and its paper as much wider: the lettering is as large as on the single case.
    sidePaper.uniforms.uWide.value = c.double ? DOUBLE_SPINE : SIDE_SPINE
    shared.uSpin.value = twin ? c.spin2 ?? 0 : c.spin
    bare.uniforms.uCard.value = c.skin.front ? 1 : 0
    const solidsScene = worn && model.worn ? (close ? model.worn.solids : model.worn.shelfSolids) : model.solids
    const discScene = worn && close && model.worn ? model.worn.disc : model.disc
    renderer.render(c.bare ? discScene : solidsScene, camera)
    if (twin && model.leafDisc) {
      shared.uPrint.value = c.skin.print
      shared.uSpin.value = c.spin
      renderer.render(worn && close && model.worn?.leafDisc ? model.worn.leafDisc : model.leafDisc, camera)
    }
    if (c.skin.front && !c.bare) {
      shared.uFront.value = c.skin.front
      renderer.render(worn && close && wornSheetOf ? wornSheetOf : sheetOf, camera)
      renderer.render(c.double && models.double ? trayCards.double : trayCards.single, camera)
    }
  }

  const cast = createCast()
  const onLight = new ShaderMaterial({ ...SHADE, uniforms: { uBox: { value: new Vector4() }, uDeep: { value: 0 }, uRound: { value: 0 }, uMuch: { value: 1 }, uClear: { value: 0 } }, side: DoubleSide, transparent: true, depthWrite: false })
  const shadeMesh = Object.assign(new Mesh(new PlaneGeometry(2, 2), onLight), { frustumCulled: false, matrixAutoUpdate: false })
  const shadeScene = new Scene().add(shadeMesh)
  /** On a light page all that is there leaves one. @param {Placed} c */
  function shadeOnLight(c) {
    setMatrices(c)
    const { min, max } = c.book ? c.book.box : c.bare ? (c.double ? DISC_BOX_DOUBLE : DISC_BOX) : c.double ? BOX_DOUBLE : BOX
    const opened = c.book || c.bare ? 0 : Math.max(0, Math.min(1, (c.open - 0.5) * 2))
    const [left, right] = c.book?.across ?? [min.x + (OPEN_LID.min.x - min.x) * opened * opened * (3 - 2 * opened), max.x]
    onLight.uniforms.uBox.value.set((left + right) / 2, (min.y + max.y) / 2, (right - left) / 2, (max.y - min.y) / 2)
    onLight.uniforms.uDeep.value = min.z - 0.03
    onLight.uniforms.uRound.value = c.bare ? DISC_RADIUS : 0
    onLight.uniforms.uClear.value = c.book || c.bare ? 0 : 0.94
    // Of a case seen by its edge there is no wall behind to be in shade: it would be a smear.
    eye.set(0, 0, 0).applyMatrix4(inverse.copy(caseMatrix).invert())
    const facing = Math.max(0, Math.min(1, (Math.abs(eye.z) / eye.length() - 0.04) / 0.3))
    onLight.uniforms.uMuch.value = (c.fade ?? 1) ** 2 * facing
    shadeMesh.matrix.copy(caseMatrix)
    shadeMesh.matrixWorld.copy(caseMatrix)
    renderer.render(shadeScene, camera)
  }
  /** The shadow a volume leaves on what is behind it, which has to be there already. @param {Placed} c */
  function shade(c) {
    if (isLight()) return shadeOnLight(c)
    if (!c.book) return
    setMatrices(c)
    c.book.shade.matrix.copy(caseMatrix)
    c.book.shadow.updateMatrixWorld(true)
    renderer.render(c.book.shadow, camera)
  }

  /** What was there before, kept in `shown`, comes through what has been drawn over it. @param {Seen['rect']} rect @param {number} fade how much of that is seen */
  function veiled(rect, fade) {
    before.uniforms.uGone.value = 1 - fade
    on.target.scissorTest = true
    on.target.scissor.set(...rect)
    renderer.setRenderTarget(on.target)
    renderer.render(veil, flat)
    on.target.scissorTest = false
    renderer.setRenderTarget(on.target)
  }

  /** A case in the picture. @typedef {import('./layers.js').Covers & { c: Placed, fade: number, small: boolean, lean: boolean, far: boolean }} Seen `lean`: not one of the nearest, drawn without the plastic's own lines; `far`: too small for the rings in its corners to be seen: it is drawn without them */
  /**
   * Draws a case, the matrices set for it. It stops where its plastic bends what is behind: the picture so
   * far has to be in `copy`, and the matrices its own again. @param {Seen} seen @param {boolean} close @param {boolean} clear @param {boolean} printedFirst @param {boolean} spareBody
   */
  function* drawCase({ c, rect, fade, small, lean, far }, close, clear, printedFirst, spareBody) {
    // `shown` is free until the end: the picture without this case waits there.
    if (fade < 1) keepBehind(rect, on.shown)
    if (c.book) {
      if (!stands) shade(c) // while it moves too: it would be seen to go and to come back
      printed(c, close)
      return
    }
    const edge = edged(c)
    if (isLight() && !edge) shade(c)
    if (!printedFirst) printed(c, close)
    if (c.bare) return
    if (edge) {
      shared.uBooklet.value = 0
      shared.uShelfFrost.value = 0
      const of = (c.double && edges.double) || edges.single
      renderer.render(rect[3] < EDGE_FAR * size.y ? of.far : of.shell, camera)
      if (fade < 1) veiled(rect, fade)
      return
    }
    // Nothing is seen of it until the lid stands on its edge; from behind, only once it is open: before that the lid shows what it always did.
    if (c.open > 0.98 || (c.open > 0 && eye.set(0, 0, 0).applyMatrix4(inverse.copy(lidMatrix).invert()).z < SHEET_Z)) {
      toColour(uPaper.value, c.list?.inks.paper ?? UNPRINTED)
      renderer.render(c.tall ? paperOnItsSide : paperOf, camera)
    }
    const { pieces } = modelFor(c)
    const fromFront = eye.set(0, 0, 0).applyMatrix4(inverse.copy(caseMatrix).invert()).z > 0
    // Seen from inside, the ink lies on the plastic; from outside, the plastic covers it.
    const inside = eye.set(0, 0, 0).applyMatrix4(inverse.copy(lidMatrix).invert()).z < LIST.z
    // Far to near: the lid is in front of the tray that hangs from the spine, and that of the one that does not.
    const back = backSeen(c)
    const order = pieces.leaf ? (c.leaf ?? 0) > 0.5 ? [pieces.body, pieces.lid, pieces.leaf] : [pieces.body, pieces.leaf, pieces.lid] : [pieces.body, pieces.lid]
    const allowPlasticWear = close || (!least && !far && !lean)
    shared.uShelfFrost.value = least && clear ? Math.min(1, c.wear ?? 0) * frostMix : 0
    for (const piece of fromFront ? order : order.reverse()) {
      shared.uBooklet.value = piece === pieces.lid && c.skin.front ? 1 : 0
      renderer.render(spareBody && piece === pieces.body ? pieces.body.edgeOnly : spareBody && piece === pieces.lid ? pieces.lid.few : !close && (lean || (fewer && piece !== pieces.lid)) ? piece.few : piece.lines, camera)
      const list = piece === pieces.lid && c.open > 0.55 ? c.list : null
      if (list) inkList(list, c.open, c.double ? 0 : undefined)
      const print = c.tall ? listOnItsSide : listPrint
      if (list && !inside) renderer.render(print, camera)
      if (small || (piece === pieces.lid && !close)) {
        const { far: simple, coarse } = /** @type {any} */ (piece)
        const drawn = /** @type {{ hollow: import('three').Scene, plain: import('three').Scene, worn?: { plain: import('three').Scene } | null }} */ ((far && simple) || (moving < 1 && coarse) || piece)
        if (!(spareBody && piece === pieces.body)) {
          renderer.render(drawn.hollow, camera)
          const worn = setWear(c, allowPlasticWear)
          renderer.render(worn && drawn.worn ? drawn.worn.plain : drawn.plain, camera)
        }
      } else {
        yield
        const worn = setWear(c, allowPlasticWear)
        renderer.render(worn && piece.worn ? piece.worn.surface : piece.surface, camera)
      }
      if (list && inside && c !== lettered) renderer.render(print, camera)
      if (back && piece === pieces.leaf) {
        toColour(uPaper.value, c.list?.inks.paper ?? UNPRINTED)
        renderer.render(c.tall ? backSheetOnItsSide : backSheet, camera)
        if (c.list && c !== lettered) {
          inkList(c.list, c.open, 1)
          renderer.render(c.tall ? backPrintOnItsSide : backPrint, camera)
        }
      }
    }
    if (fade < 1) veiled(rect, fade)
  }

  const farthest = new Vector3()
  /** How far the volume that is out is, and how far it goes from its middle, whichever way it is turned. @param {Placed} c */
  const depthOf = ({ position, scale, book }) => {
    const { min, max } = /** @type {Book} */ (book).box
    farthest.set(Math.max(-min.x, max.x), Math.max(-min.y, max.y), Math.max(-min.z, max.z)).multiply(scale ?? one)
    return { far: -position.z, half: farthest.length() }
  }
  /** Points the eye as a view asks. @param {{ fov: number, wide: number, zoom: Zoom, slide?: number, lift?: number, frame?: { far: number } | null }} view as for `draw` @param {Placed[]} [cases] what is going to be drawn */
  function lookFrom(view, cases = []) {
    camera.fov = lensFor(view.fov, camera.aspect, view.wide)
    // A longer lens stands further away: its depth range follows.
    ;[camera.near, camera.far] = depthsFor(view.fov, cases.filter((c) => c.book?.out).map(depthOf), view.frame?.far)
    camera.updateProjectionMatrix()
    // The eye stays where it is and the picture grows: nothing turns nor changes its shape.
    const { z, x, y } = view.zoom
    camera.projectionMatrix.premultiply(step.set(z, 0, 0, x + z * (view.slide ?? 0), 0, z, 0, y + z * (view.lift ?? 0), 0, 0, 1, 0, 0, 0, 0, 1))
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }
  /** Whether a closed case would be seen, or nearly: `pad` half pictures away. @param {Pick<Placed, 'position' | 'quaternion' | 'book' | 'scale'>} pose @param {number} pad */
  function inFrame(pose, pad) {
    caseMatrix.compose(pose.position, pose.quaternion, pose.scale ?? one)
    return coverage(boxOf(/** @type {Placed} */ (pose)), pad) !== null
  }

  /**
   * @param {Placed[]} cases
   * @param {{ fov: number, wide: number, fade: number, close: number, bend: number, dim: number, flat: number, zoom: Zoom, slide?: number, lift?: number, feet?: Scene | null, frame?: (import('./views/shelf.js').Room['frame'] & { much: number, normal: number, far: number }) | null, stands?: boolean, live?: boolean, trip?: boolean, dusk?: number, rests?: boolean }} view `rests`: the shelf has stood still for a while; `trip`: cases travel into a dense view; `dusk`: how dark it is behind the volume or the case that is out, up to 1, when nothing else is seen; `slide`: how far aside the whole picture goes, in half windows; `lift`: how far up; `feet`: what is seen under things that stand; `frame`: where their shelf ends, how `much` it is there, the size it is seen at when it is `normal`, and how `far` from the eye it goes; `stands`: they stand one beside the other, by their spines; `live`: one of many, in movement: it may be light while the card wakes; `wide`: the narrowest window it fits in, by its width over its height; `bend`: how much the plastic bends what is behind, from 0 to 1: only close up, as it moves what is seen through it, and every picture of a movement has to have each thing in its place; `flat`: how much the cases lie at their own depths on one plane, instead of around the viewer
   * @param {Placed[]} [turned] when nothing but these discs moved since the last picture, only they are drawn again
   */
  function draw(cases, view, turned) {
    if (lost || !made) return // the page can ask for a picture before there is anything to draw it on
    renderer.info.reset()
    lookFrom(view, cases)
    const { z } = view.zoom
    scale = z
    finish.uniforms.uZoom.value.set(z, view.zoom.x, view.zoom.y)
    shared.uClose.value = view.close
    shared.uDim.value = view.dim
    shared.uBend.value = 0.0035 * view.bend * z
    // Only what moves can be light: nobody sees it then. What stands still is always whole.
    const far = howFar(cases, view.zoom)
    lightness = view.live && !light && !quickFailed && !turned ? waking.next(performance.now(), far) : 0
    const dusk = view.dusk ?? 0
    const alone = dusk > 0.996 && cases.some((c) => Boolean(c.book?.out))
    const haze = !view.close && !alone && looked.haze
    const still = !view.live || far < 0.01
    // The level is what the card can do while things move. Still, there is time for a whole picture, and it is looked at.
    // Not with letters on a canvas that the page stretches: they need all of the screen's pixels.
    // A telephone's picture is the light one, and what is in its hand has the edges that show the most.
    const rests = Boolean(view.rests) && canRest(view.close === 1) && !(view.close && light && !phone)
    const wasSolo = soloDrawn
    let soloNow = false
    if ((alone || rests) && still && soloNeeded && !soloFailed) {
      if (!solo) {
        const candidate = createCanvas(light)
        let ok = false
        // Asking the card waits for all it has been given to do, and the shelf stops many times: what has fitted once is not asked again.
        if (soloFits >= 0) ok = candidate.resize(soloSize.x, soloSize.y, soloFits, false)
        else for (const trySamples of [soloSamples, Math.min(2, soloSamples), 0]) {
          while (gl.getError() !== gl.NO_ERROR);
          ok = candidate.resize(soloSize.x, soloSize.y, trySamples, true)
          for (let e = gl.getError(); e !== gl.NO_ERROR; e = gl.getError()) if (e === gl.OUT_OF_MEMORY) ok = false
          if (ok) {
            soloFits = trySamples
            break
          }
        }
        if (ok) solo = candidate
        else {
          candidate.dispose()
          soloFailed = true
        }
      }
      soloNow = Boolean(solo)
    }
    if (!alone && !rests && dusk < 0.004) dropSolo()
    if (soloNow && !holds && isSoftware(name)) holdCanvas()
    // Letters are drawn on the canvas itself: it has the screen's pixels while there are any. Without a card it would never give them back.
    letters = view.close === 1 && cases.some((c) => c.list && c.open > 0.98) && !isSoftware(name)
    const shows = soloNow ? soloShows : baseShows
    setCanvasScale(letters ? Math.max(shows, fullShows) : shows)
    // Said for each picture anew, and not as the case is drawn: when only discs moved, or nothing did, the case is not drawn again.
    lettered = view.close === 1 && !alone ? cases.find(bareList) ?? null : null
    soloDrawn = soloNow
    const hurries = (haste.next(far) || Boolean(view.trip)) && moving < 1 && Boolean(view.live) && !view.close && !haze && !alone
    // What was drawn with fewer pixels is not there to be drawn over.
    if (hurries || hasty || soloNow !== wasSolo || (soloNow && alone)) turned = undefined
    hasty = hurries
    size.copy(soloNow ? soloSize : whole)
    // Dense view changes cover more of the picture with plastic than a drag does.
    if (hasty) size.multiplyScalar(moving * (view.trip ? 0.64 : 1)).round()
    const ref = soloNow ? soloSize : whole
    before.uniforms.uSize.value = ref
    finish.uniforms.uPart.value.copy(size).divide(ref)
    finish.uniforms.uLast.value.copy(size).subScalar(0.5).divide(ref)
    finish.uniforms.uTexel.value.copy(soloNow ? zero : baseTexel)
    if (!soloNow && lightness > 1 && !quick) {
      quick = createCanvas(true)
      while (gl.getError() !== gl.NO_ERROR);
      let ok = quick.resize(size.x, size.y, 2, true)
      for (let e = gl.getError(); e !== gl.NO_ERROR; e = gl.getError()) if (e === gl.OUT_OF_MEMORY) ok = false
      if (!ok) {
        quick.dispose()
        quick = null
        quickFailed = true
        lightness = 0
      }
    }
    on = soloNow && solo ? solo : lightness > 1 && quick ? quick : fine
    on.target.viewport.set(0, 0, size.x, size.y)
    shared.uBehind.value = on.copy.texture
    finish.uniforms.uSharp.value = before.uniforms.uBefore.value = on.shown.texture
    stretch.uniforms.uSimply.value = light || lightness > 0
    const changed = turned ? aroundDiscs(turned, 0.02 * z) : null
    // Near the edge of what is drawn the plastic bends in an old picture: that rim is not shown.
    const part = turned ? aroundDiscs(turned, 0.08 * z) : null
    on.target.scissorTest = Boolean(part)
    if (part) on.target.scissor.set(...part)
    renderer.setRenderTarget(on.target)
    renderer.setClearColor(new Color(ground.x, ground.y, ground.z), 1)
    renderer.clear()
    if (under) renderer.render(under, flat)
    stands = Boolean(view.stands)
    shared.uKeen.value = stands ? KEEN : 0
    if (view.feet && !alone) renderer.render(view.feet, camera)
    drawn = 0
    const depth = (/** @type {Vector3} */ p) => (p.x * p.x + p.y * p.y) * (1 - view.flat) + p.z * p.z
    const order = [...cases].sort((a, b) => depth(b.position) - depth(a.position))
    // One case close up is cheap, and the whole picture: that one bends what is behind.
    const clear = !view.close
    const spareBody = phone && moving < 1 && Boolean(view.live && view.trip) && clear
    const frostNow = performance.now()
    const frostTarget = !view.live || far < 1 || spareBody ? 1 : 0
    const frostStep = frostAt ? Math.min(0.1, Math.max(0, (frostNow - frostAt) / 700)) : 1
    frostAt = frostNow
    if (!view.live) frostMix = 1
    else frostMix = Math.max(0, Math.min(1, frostMix + Math.sign(frostTarget - frostMix) * Math.min(frostStep, Math.abs(frostTarget - frostMix))))
    frostChanging = least && clear && cases.some((c) => (c.wear ?? 0) > 0) && Math.abs(frostTarget - frostMix) > 0.001
    /** @type {Seen[]} */
    const seen = []
    /** Those that stand out from a shelf, drawn after all the others. @type {Seen[]} */
    const fronts = []
    /** @type {Placed[]} */
    const outs = []
    for (const c of order) {
      const out = dusk > 0 && (Boolean(c.book?.out) || c.out !== undefined)
      if (out) outs.push(c)
      if (alone || out) continue
      setMatrices(c)
      const box = c.open > 0.01 ? (c.double ? SWEEP_DOUBLE : SWEEP) : boxOf(c)
      const rect = coverage(box, BENT * z)
      c.seen = Boolean(rect)
      const fade = c.fade ?? 1
      if (!rect || fade < 0.004 || (part && !touch(rect, part))) continue
      ;(stands && c.lit ? fronts : seen).push({ c, rect, own: coverage(box) ?? rect, fade, alone: fade < 1, small: clear || phone || (rect[3] < SMALL * size.y && c.open === 0), lean: false, far: false })
    }
    drawn = seen.length + fronts.length
    // The cases are in order, the farthest first: the last few are the nearest.
    if (looked.detail > 0) for (let i = 0; i < seen.length - looked.detail; i++) seen[i].lean = true
    for (const s of seen) s.far = !view.close && (s.lean || (s.c.open === 0 && s.rect[3] < FAR * size.y))
    // With nothing to bend, discs and papers can go first, the nearest before: the card skips what they cover.
    // Volumes go back-to-front in layers so each casts its contact shadow on the one behind and feathers its edge over it.
    const first = clear && seen.every((s) => !s.alone) // what goes away has to show what is behind it
    /** Those that stand between others: most of what they are is drawn at once. @type {Set<Seen>} */
    const among = new Set()
    const every = edges.double ? [edges.single, edges.double] : [edges.single]
    for (const { all } of every) all.count = all.high = 0
    /** @type {Placed[]} */
    const labels = []
    if (first) for (const s of [...seen].reverse()) {
      const { c } = s
      if (c.book) continue
      setMatrices(c)
      const { all } = (c.double && edges.double) || edges.single
      const joins = all.count < all.most && edged(c)
      if (joins) {
        among.add(s)
        labels.push(c)
        all.tints.array.set(c.tint ?? NONE, 3 * all.count)
        caseMatrix.toArray(all.places.array, 16 * all.count++)
        all.high = Math.max(all.high, s.rect[3])
      }
      printed(c, view.close === 1, joins)
    }
    if (labels.length) label(labels, view.close === 1)
    for (const { all } of every) if (all.count) {
      for (const [list, each] of /** @type {const} */ ([[all.places, 16], [all.tints, 3]])) {
        list.clearUpdateRanges()
        list.addUpdateRange(0, each * all.count)
        list.needsUpdate = true
      }
      together.bare.uniforms.uCard.value = bare.uniforms.uCard.value
      renderer.render(counted(all.insides, all.count), camera)
    }
    if (first && stands) {
      const volumes = seen.filter((s) => s.c.book)
      if (volumes.length) shelve(volumes.map((s) => s.c))
      for (const s of volumes) among.add(s)
    }
    for (const layer of inLayers(among.size ? seen.filter((s) => !among.has(s)) : seen)) {
      // All of them up to where their plastic needs the picture so far, which is copied once for all; and on.
      let going = layer.map((s) => ({ s, steps: drawCase(s, view.close === 1, clear, first, spareBody) }))
      for (;;) {
        going = going.filter(({ s, steps }) => {
          setMatrices(s.c)
          shared.uFocus.value = s.c.focus ?? 0
          return !steps.next().done
        })
        if (!going.length) break
        keepBehind(around(going.map(({ s }) => s.rect)))
      }
    }
    shared.uFocus.value = shared.uBooklet.value = shared.uShelfFrost.value = 0
    for (const { all } of every) if (all.count) renderer.render(counted(all.high < EDGE_FAR * size.y ? all.far : all.shells, all.count), camera)
    for (const s of fronts) {
      setMatrices(s.c)
      renderer.render(cast.of(caseMatrix, boxOf(s.c), (s.c.lit ?? 0) * CHOSEN.shade), camera)
      shared.uLit.value = (s.c.lit ?? 0) * CHOSEN.light
      shared.uFocus.value = Math.max(s.c.focus ?? 0, (s.c.lit ?? 0) * CHOSEN.line)
      const steps = drawCase(s, false, true, false, false)
      while (!steps.next().done);
      shared.uLit.value = 0
    }
    if (view.frame && !under && !alone) {
      const { across, soft, low, high, under: below, over: above, much, normal } = view.frame
      // Its sides are the window's, however large the picture is seen; its foot and its top are the picture's.
      const larger = z / normal
      ends.uniforms.uFrame.value.set(across / larger, -view.zoom.x / larger, low, high)
      ends.uniforms.uSoft.value.set(Math.max(soft, 0.001) / larger, below, above)
      ends.uniforms.uZoom.value.set(larger, view.zoom.x, view.zoom.y)
      ends.uniforms.uMuch.value = much
      renderer.render(past, flat)
    }
    if (dusk) {
      if (!alone) {
        const by = over?.much ?? dark.uniforms.uMuch
        by.value = dusk
        renderer.render(over?.scene ?? night, flat)
      }
      for (const c of outs) {
        setMatrices(c)
        if (c.book) {
          const rect = coverage(boxOf(c))
          const fade = c.fade ?? 1
          c.seen = rect !== null && fade >= 0.004
          if (!rect || !c.seen) continue
          if (fade < 1) keepBehind(rect, on.shown)
          if (isLight()) shade(c)
          printed(c, false)
          if (fade < 1) veiled(rect, fade)
          continue
        }
        const rect = coverage(c.open > 0.01 ? (c.double ? SWEEP_DOUBLE : SWEEP) : boxOf(c), BENT * z)
        c.seen = Boolean(rect)
        const fade = c.fade ?? 1
        if (!rect || fade < 0.004) continue
        // It is lit as on the shelf when it leaves it, and as in the hand when it gets there.
        shared.uClose.value = c.out ?? 0
        shared.uFocus.value = c.focus ?? 0
        const steps = drawCase({ c, rect, own: rect, fade, alone: true, small: phone, lean: false, far: false }, true, false, false, false)
        while (!steps.next().done) {
          keepBehind(rect)
          setMatrices(c)
        }
        shared.uClose.value = view.close
      }
    }
    // Between one thing and the next the shelf goes, and what is behind it stays: a lamp does not go out because a disc is taken.
    const stays = over !== null && view.fade < 1
    if (over && stays) {
      over.much.value = 1 - view.fade
      renderer.render(over.scene, flat)
    }
    // With time to spare but not yet awake: work for nothing, or the card stays as it is, too slow for a whole picture.
    if (lightness === 2) for (let i = 0; i < CALLS; i++) keepBehind([0, 0, size.x, size.y])
    keepBehind(changed ?? [0, 0, size.x, size.y], on.shown)
    if (phone) gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]) // nor are the tiles kept: the next picture starts empty
    if (haze) {
      const { uFrom, uStep } = blur.uniforms
      const run = (/** @type {WebGLRenderTarget} */ from, /** @type {WebGLRenderTarget} */ to, /** @type {number} */ x, /** @type {number} */ y) => {
        uFrom.value = from.texture
        uStep.value.set(x / to.width, y / to.height)
        renderer.setRenderTarget(to)
        renderer.render(blur.scene, flat)
      }
      run(on.shown, half, 0.4, 0.4) // a step of its own, or thin bright lines break up
      run(half, softB, 1, 0)
      run(softB, softA, 0, 1)
    }
    finish.uniforms.uMist.value = haze ? 1 - dusk : 0 // around one that is out there is none
    finish.uniforms.uFade.value = stays ? 1 : view.fade
    show(soloNow)
    soloPending = (alone || rests) && soloNeeded && !soloFailed && !soloNow
    size.copy(whole)
    pictures++
    if (lightness) watch(lightness)
  }

  const waking = createWaking()
  /** Of the last picture. @type {import('./waking.js').Step} */
  let lightness = 0
  /** Sees whether the picture just asked for is done soon. @param {import('./waking.js').Step} step */
  function watch(step) {
    const sync = /** @type {WebGLSync} */ (gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0))
    gl.flush()
    setTimeout(() => {
      if (lost) return
      waking.done(step, gl.clientWaitSync(sync, 0, 0) !== gl.TIMEOUT_EXPIRED)
      gl.deleteSync(sync)
    }, SOON)
  }

  /** Where everything was in the last picture. @type {{ position: Vector3, quaternion: import('three').Quaternion, open: number, leaf: number }[]} */
  let were = []
  let wasZoom = [1, 0, 0]
  /** How far from where it was is what moved most, by what the eye follows and does not look at: about a pixel. @param {Placed[]} cases @param {Zoom} zoom */
  function howFar(cases, { z, x, y }) {
    let far = cases.length === were.length ? (Math.abs(z / wasZoom[0] - 1) + Math.abs(x - wasZoom[1]) + Math.abs(y - wasZoom[2])) / 0.002 : Infinity
    if (far < Infinity) cases.forEach((c, i) => {
      const was = were[i]
      far = Math.max(far, c.position.distanceTo(was.position) / 0.045, c.quaternion.angleTo(was.quaternion) / 0.003, Math.abs(c.open - was.open) / 0.002, Math.abs((c.leaf ?? 0) - was.leaf) / 0.002)
    })
    were = cases.map(({ position, quaternion, open, leaf = 0 }) => ({ position, quaternion, open, leaf }))
    wasZoom = [z, x, y]
    return far
  }

  /** The finished picture on the canvas. @param {boolean} [direct] */
  function show(direct = false) {
    const useStretch = stretched && !direct
    renderer.setRenderTarget(useStretch ? finished : null)
    const { uMist, uTexel } = finish.uniforms
    renderer.render((uMist.value > 0 || uTexel.value.x > 0 ? finish : plainly).scene, flat)
    if (useStretch) {
      renderer.setRenderTarget(null)
      renderer.render(stretch.scene, flat)
    }
    if (!lettered?.list) return
    setMatrices(lettered)
    // The lid has the songs of the first CD and the back of the tray those of the second: the turn takes one list from under the other.
    inkList(lettered.list, lettered.open, lettered.double ? 0 : undefined)
    listInk.uHangs.value = lettered.double && models.double ? 1 : 0
    listInk.uLeaf.value.copy(leafMatrix).invert()
    const back = backSeen(lettered)
    listInk.uWhole.value = back ? 1 : 0
    renderer.render(lettered.tall ? lastOnItsSide : lastPrint, camera)
    if (!back) return
    listInk.uHangs.value = 0
    toPage(lettered.list, 1)
    renderer.render(lettered.tall ? backLastOnItsSide : backLast, camera)
  }

  /** @param {NonNullable<typeof models.double>} m */
  const groupsOf = (m) => [
    m.solids, m.disc, ...(m.leafDisc ? [m.leafDisc] : []),
    ...Object.values(m.pieces).flatMap((p) => (p ? [p.lines, p.few, p.surface, p.plain, p.hollow, ...('far' in p ? [p.far.hollow, p.far.plain] : []), ...('coarse' in p && p.coarse ? [p.coarse.hollow, p.coarse.plain] : [])] : []))
  ]
  const groups = [...groupsOf(models.single), ...(models.double ? groupsOf(models.double) : []), sheetOf, paperOf, listPrint, lastPrint, backSheet, backPrint, backLast]
  /** The card's programs, made while the covers load: made when first needed, one stops the picture for a tenth of a second. */
  async function compile() {
    for (const scene of groups) await compiled(scene, camera, on.target)
    for (const scene of [edges.single.papers, edges.single.shell, edges.single.all.insides, edges.single.all.far, papersJoined.ahead(edges.single.all.label)]) await compiled(scene, camera, on.target)
    for (const scene of [blur.scene, veil, night]) await compiled(scene, flat, on.target)
    for (const scene of [finish.scene, plainly.scene, stretch.scene]) await compiled(scene, flat, null)
  }
  /** @param {Scene} scene @param {import('three').Camera} from @param {import('three').WebGLRenderTarget | null} target */
  async function compiled(scene, from, target) {
    renderer.setRenderTarget(target)
    const materials = renderer.compile(scene, from)
    renderer.setRenderTarget(null)
    // Not with three's own compileAsync: if the card goes meanwhile that breaks, and what waits for it waits for ever.
    const waits = () => [...materials].some((m) => /** @type {any} */ (renderer.properties.get(m)).currentProgram?.isReady() === false)
    while (!lost && waits()) await new Promise((resolve) => setTimeout(resolve, 10))
    // With nobody else drawing it is for nothing: given no picture to make, the card says it is done only a quarter of a second later, each time.
    if (watched()) await done()
  }
  /**
   * Until the card has done what it was given. As the page starts there is a lot of it, and whoever else draws, as the
   * signature does, waits for all that was sent before: so it goes a little at a time.
   */
  async function done() {
    const mark = lost ? null : gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (!mark) return
    gl.flush()
    const from = performance.now()
    do await new Promise((resolve) => setTimeout(resolve, 4))
    while (!lost && gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() - from < 2000)
    gl.deleteSync(mark)
  }
  /** Draws a case with each, from near and from far, under the first picture: the card's driver finishes a program when something is first drawn with it. */
  async function warm() {
    for (const close of [1, 0]) {
      for (const canvas of quick ? [quick, fine] : [fine]) {
        /** @param {() => void} what */
        const step = async (what) => {
          if (lost) return
          camera.updateProjectionMatrix()
          caseMatrix.makeTranslation(0, 0, -40)
          lidMatrix.copy(caseMatrix)
          shared.uClose.value = close
          finish.uniforms.uMist.value = 1 - close
          on = canvas
          renderer.setRenderTarget(on.target)
          what()
          await done()
        }
        for (const scene of groups) await step(() => renderer.render(scene, camera))
        for (const scene of [edges.single.papers, edges.single.shell, counted(edges.single.all.insides, 1), counted(edges.single.all.far, 1)]) await step(() => renderer.render(scene, camera))
        await step(() => renderer.render(veil, flat))
        await step(show)
      }
    }
  }

  /** On their way to the card, the first first. `gone`: its pixels of some rows already are there. @type {{ texture: DataTexture, on: WebGLTexture | null, gone: number, done: () => void }[]} */
  const sending = []
  /**
   * Gives a texture to the card in parts, as `feed` is called: whole, a large one holds the picture back.
   * @param {DataTexture} texture @param {boolean} [first] before the ones that wait @returns {Promise<void>} once it can be drawn, or was thrown away
   */
  const send = (texture, first = false) => new Promise((done) => {
    texture.source.dataReady = false
    const one = { texture, on: null, gone: 0, done }
    if (first) sending.unshift(one)
    else sending.push(one)
    texture.addEventListener('dispose', () => {
      if (sending.includes(one)) sending.splice(sending.indexOf(one), 1)
      done()
    })
  })
  /** @param {number} bytes how much goes now, about @returns {boolean} whether there is more */
  function feed(bytes) {
    while (bytes > 0 && sending.length && !lost) {
      const [one] = sending
      const { texture } = one
      const { data, width, height } = /** @type {{ data: Uint8Array, width: number, height: number }} */ (texture.image)
      const held = () => /** @type {{ __webglTexture?: WebGLTexture }} */ (renderer.properties.get(texture)).__webglTexture ?? null
      if (!one.on || held() !== one.on) {
        renderer.initTexture(texture) // its room, still empty
        Object.assign(one, { on: held(), gone: 0 })
      }
      renderer.state.bindTexture(gl.TEXTURE_2D, one.on)
      const rows = Math.min(height - one.gone, Math.max(1, Math.ceil(Math.min(bytes, 1 << 20) / (width * 4))))
      for (const [what, value] of [[gl.UNPACK_FLIP_Y_WEBGL, 0], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0], [gl.UNPACK_ALIGNMENT, 4]]) gl.pixelStorei(what, value)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, one.gone, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, data, one.gone * width * 4)
      one.gone += rows
      bytes -= rows * width * 4
      if (one.gone < height) continue
      if (texture.generateMipmaps) gl.generateMipmap(gl.TEXTURE_2D)
      texture.source.dataReady = true
      sending.shift()
      one.done()
    }
    return sending.length > 0
  }

  const ray = new Ray()
  const hit = new Vector3()
  const sight = new Ray()
  /** Points `sight` from the eye through a point of the page. It is the same for all the cases, and asking the page for its size is not free. @param {number} x @param {number} y */
  function sightAt(x, y) {
    sight.origin.set(0, 0, 0)
    sight.direction.set((x / canvas.clientWidth) * 2 - 1, 1 - (y / canvas.clientHeight) * 2, 0.5).unproject(camera).normalize()
  }
  /** `ray` is `sight` in a piece's own coordinates. @param {Matrix4} matrix */
  const within = (matrix) => ray.copy(sight).applyMatrix4(inverse.copy(matrix).invert())
  /** Both, for one piece. @param {number} x @param {number} y @param {Matrix4} matrix */
  function aim(x, y, matrix) {
    sightAt(x, y)
    within(matrix)
  }
  /** What a case takes of the room, each part in its own place: it, its open lid, and the tray that stands out of a case of two. For the matrices of now. @param {Placed} c @returns {[Box3, Matrix4][]} */
  const partsOf = (c) => [[boxOf(c), caseMatrix], ...(c.open > 0.5 ? /** @type {[Box3, Matrix4][]} */ ([[OPEN_LID, caseMatrix], ...(c.double ? [[TRAY_BOX, leafMatrix]] : [])]) : [])]
  /** The nearest case under a point of the page, or -1. @param {Placed[]} cases @param {number} x @param {number} y */
  function pick(cases, x, y) {
    let best = -1
    let near = Infinity
    sightAt(x, y)
    cases.forEach((c, i) => {
      setMatrices(c)
      for (const [box, matrix] of partsOf(c)) {
        within(matrix)
        if (!ray.intersectBox(box, hit)) continue
        const d = hit.applyMatrix4(matrix).length()
        if (d < near) {
          near = d
          best = i
        }
      }
    })
    return best
  }

  /** Whether a case is seen at a point of the page: its body, its open lid and its discs, but not the air that its tray turns through. @param {Placed} c @param {number} x @param {number} y */
  function covers(c, x, y) {
    setMatrices(c)
    aim(x, y, caseMatrix)
    return ray.intersectsBox(boxOf(c)) || (c.open > 0.5 && (ray.intersectsBox(OPEN_LID) || onDisc(c, x, y)))
  }

  /**
   * A point of the page on the plane of one of a case's discs, from its centre, and how far along the ray that is. The first disc of a case of
   * two hangs from the spine; the second lies lower. @param {Placed} c @param {number} x @param {number} y @param {number} [which] 0 or 1
   */
  function fromDisc(c, x, y, which = 0) {
    setMatrices(c)
    const hung = Boolean(c.double && models.double) && which === 0
    aim(x, y, hung ? leafMatrix : caseMatrix)
    const level = c.double && models.double && which === 1 ? 0.16 - DROP : 0.16
    const far = (level - ray.origin.z) / ray.direction.z
    hit.copy(ray.origin).addScaledVector(ray.direction, far)
    return { x: hit.x - DISC.x, y: hit.y - DISC.y, far }
  }
  /** Which of a case's discs is under a point of the page, the nearer when two are: 0 or 1, or -1 when none is. @param {Placed} c @param {number} x @param {number} y */
  function discUnder(c, x, y) {
    let best = -1
    let near = Infinity
    for (const which of c.double && models.double ? [0, 1] : [0]) {
      const at = fromDisc(c, x, y, which)
      // Under the back of its tray the first is not there for a hand.
      if (which === 0 && c.double && ray.direction.z >= 0) continue
      if (Math.hypot(at.x, at.y) < DISC_RADIUS && at.far > 0 && at.far < near) [best, near] = [which, at.far]
    }
    return best
  }
  /** Whether a point of the page is on one of a case's discs. @param {Placed} c @param {number} x @param {number} y */
  const onDisc = (c, x, y) => discUnder(c, x, y) >= 0
  /**
   * What of an open case of two is at a point of the page, besides its discs: `corner`, one of the four that the open case has; `tray`, the
   * plate of its first tray, its far edge or the spine that it turns about; or null. The corners come before: they do in every case what they
   * do in one of a single disc. @param {Placed} c @param {number} x @param {number} y @param {number} reach how many pixels off an edge or a corner are still it
   */
  function plasticUnder(c, x, y, reach) {
    if (!c.double || !models.double || !c.leaf) return null
    setMatrices(c)
    aim(x, y, caseMatrix)
    if (ray.origin.z < 0) return null // from behind it is a case like the others
    const onPage = (/** @type {Matrix4} */ matrix, /** @type {number} */ px, /** @type {number} */ py) => {
      const p = new Vector3(px, py, 0).applyMatrix4(matrix).project(camera)
      return { x: ((p.x + 1) / 2) * canvas.clientWidth, y: ((1 - p.y) / 2) * canvas.clientHeight }
    }
    for (const matrix of [lidMatrix, caseMatrix]) {
      for (const half of [EDGE.half, -EDGE.half]) {
        const at = onPage(matrix, EDGE.x, half)
        if (Math.abs(x - at.x) <= reach && Math.abs(y - at.y) <= reach) return 'corner'
      }
    }
    const off = (/** @type {number} */ px) => {
      const [a, b] = [onPage(leafMatrix, px, TRAY.half), onPage(leafMatrix, px, -TRAY.half)]
      const [dx, dy] = [b.x - a.x, b.y - a.y]
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy)))
      return Math.hypot(x - a.x - t * dx, y - a.y - t * dy)
    }
    const across = ray.origin.x - (ray.origin.z / ray.direction.z) * ray.direction.x
    const down = ray.origin.y - (ray.origin.z / ray.direction.z) * ray.direction.y
    if (off(HINGE_X) <= reach || (Math.abs(across - HINGE_X) < SPINE && Math.abs(down) < EDGE.half)) return 'tray'
    if (off(TRAY.far) <= reach) return 'tray'
    within(leafMatrix)
    const far = (TRAY.z - ray.origin.z) / ray.direction.z
    hit.copy(ray.origin).addScaledVector(ray.direction, far)
    const on = far > 0 && hit.x > TRAY.near && hit.x < TRAY.far && Math.abs(hit.y) < TRAY.half
    return on && (ray.direction.z > 0 || Math.hypot(hit.x - DISC.x, hit.y - DISC.y) > DISC_RADIUS) ? 'tray' : null
  }

  /** Where a point of the page is round a case's disc: `turn`, from the top and to the right, 0 to 1, and how far from its middle, 1 at its rim. Null from behind. @param {Placed} c @param {number} x @param {number} y @param {number} [which] of two discs, 0 or 1 */
  function roundDisc(c, x, y, which = 0) {
    const at = fromDisc(c, x, y, which)
    if (ray.direction.z >= 0) return null
    if (c.double && models.double) {
      const other = fromDisc(c, x, y, which === 0 ? 1 : 0)
      if (other.far > 0 && other.far < at.far && Math.hypot(other.x, other.y) < DISC_RADIUS) return null
    }
    const far = Math.hypot(at.x, at.y)
    const up = c.tall ? (Math.PI / 2) * c.open : 0
    return { turn: (((Math.atan2(at.x, at.y) - up) / (2 * Math.PI)) % 1 + 1) % 1, radius: far / DISC_RADIUS }
  }

  /** The point of the track list under a point of the page, or null: off it, behind the tray or seen from outside. `past`: also off it, for a finger that goes on. @param {Placed} c @param {number} x @param {number} y @param {boolean} [past] */
  function onList(c, x, y, past = false) {
    setMatrices(c)
    aim(x, y, caseMatrix)
    const tray = ray.intersectBox(boxOf(c), hit) ? hit.distanceTo(ray.origin) : Infinity
    // With the second CD in view, the list is on the back of the first one's tray.
    const turned = Boolean(c.double && models.double) && (c.leaf ?? 0) > 0.5
    const [matrix, z] = turned ? [leafMatrix, BACK_Z] : [lidMatrix, LIST.z]
    aim(x, y, matrix)
    const far = (z - ray.origin.z) / ray.direction.z
    if (ray.origin.z > z || far < 0 || (far > tray && !past)) return null
    hit.copy(ray.origin).addScaledVector(ray.direction, far)
    const [x0, y0] = aboutMiddle(hit.x, hit.y, turned ? 1 / BACK_SIZE : 1)
    const at = { x: LIST.left - x0, y: LIST.top - y0 }
    if (!past && !(at.x > 0 && at.x < PRINT.width && at.y > 0 && at.y < PRINT.height)) return null
    return c.tall ? onItsSide(at) : at
  }

  /**
   * Where a case's disc is and its diameter without zoom, at full quality on a phone.
   * @param {Placed} c @returns {{ x: number, y: number, size: number }}
   */
  function discAt(c) {
    setMatrices(c)
    const at = (/** @type {number} */ dx, /** @type {number} */ dy) => new Vector3(DISC.x + dx, DISC.y + dy, 0.16).applyMatrix4(caseMatrix).project(camera)
    const [w, h] = [zoomPixels.x / 2, zoomPixels.y / 2]
    let widest = 0
    for (let a = 0; a < Math.PI; a += Math.PI / 8) {
      const [dx, dy] = [Math.cos(a) * DISC_RADIUS, Math.sin(a) * DISC_RADIUS]
      const [p, q] = [at(dx, dy), at(-dx, -dy)]
      widest = Math.max(widest, Math.hypot((p.x - q.x) * w, (p.y - q.y) * h))
    }
    const { x, y } = at(0, 0)
    return { x, y, size: widest / scale }
  }

  /**
   * How the page sees the plane of a text on a case: each way of the plane, and its first point, as
   * x, y and what both are divided by. Null behind the eye. @param {Placed} c @param {import('./views/pose.js').Spot} spot
   */
  function planeOf(c, { at, right, up }) {
    setMatrices(c)
    const seen = (/** @type {[number, number, number]} */ v, /** @type {0 | 1} */ w) => {
      const p = new Vector4(...v, w).applyMatrix4(caseMatrix).applyMatrix4(camera.projectionMatrix)
      return new Vector3(((p.x + p.w) / 2) * canvas.clientWidth, ((p.w - p.y) / 2) * canvas.clientHeight, p.w)
    }
    if (!c.book) {
      const from = seen(at, 1)
      return from.z > camera.near ? { from, right: seen(right, 0), up: seen(up, 0) } : null
    }
    // What stands on a case's edge stands on a volume's, which is narrower, taller and thinner, and as far from it. Its own
    // centimetres are smaller on the shelf: there they are a case's again.
    const { max } = c.book.box
    const [k, edge, own] = [c.scale ?? one, max, BOX.max].map((v) => v.toArray())
    const smaller = (/** @type {number[]} */ v) => /** @type {[number, number, number]} */ (v.map((n, i) => n / k[i]))
    const from = seen(/** @type {[number, number, number]} */ (at.map((n, i) => {
      const inside = own[i] - Math.abs(n)
      return Math.sign(n) * (edge[i] - (inside < 0 ? inside / k[i] : Math.min(inside / k[i], (inside / own[i]) * edge[i])))
    })), 1)
    return from.z > camera.near ? { from, right: seen(smaller(right), 0), up: seen(smaller(up), 0) } : null
  }

  /** The point of a case's own plane in the middle of the page: what is being looked at. Null when it is edge on. @param {Placed} c @returns {[number, number, number] | null} */
  function lookedAt(c) {
    setMatrices(c)
    aim(canvas.clientWidth / 2, canvas.clientHeight / 2, caseMatrix)
    if (Math.abs(ray.direction.z) < 0.05) return null
    hit.copy(ray.origin).addScaledVector(ray.direction, (0.16 - ray.origin.z) / ray.direction.z)
    const left = c.open > 0.5 ? OPEN_LID.min.x : BOX.min.x
    return [Math.max(left, Math.min(BOX.max.x, hit.x)), Math.max(BOX.min.y, Math.min(BOX.max.y, hit.y)), 0.16]
  }

  /** Where a point of a case is in the picture without the zoom, from -1 to 1. @param {Placed} c @param {[number, number, number]} point */
  function inPicture(c, point) {
    setMatrices(c)
    corner.set(...point).applyMatrix4(caseMatrix).project(camera)
    const [z, x, y] = finish.uniforms.uZoom.value.toArray()
    return { x: (corner.x - x) / z, y: (corner.y - y) / z }
  }

  /**
   * The part of the picture some cases take, as it is without the zoom: left, bottom, right and top, from -1 to 1.
   * @param {Placed[]} cases @returns {[number, number, number, number]}
   */
  function extent(cases) {
    let [x0, y0, x1, y1] = [1, 1, -1, -1]
    const [z, x, y] = finish.uniforms.uZoom.value.toArray()
    for (const c of cases) {
      setMatrices(c)
      for (const [box, matrix] of [...partsOf(c), ...(c.words && c.open <= 0.5 ? /** @type {[Box3, Matrix4][]} */ ([[WORDS, wordsMatrix.compose(c.position, c.words, one)]]) : [])]) {
        for (let i = 0; i < 8; i++) {
          corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(matrix)
          if (corner.z > -camera.near) continue
          corner.project(camera)
          const [px, py] = [(corner.x - x) / z, (corner.y - y) / z]
          ;[x0, y0, x1, y1] = [Math.min(x0, px), Math.min(y0, py), Math.max(x1, px), Math.max(y1, py)]
        }
      }
    }
    return [Math.max(-1, x0), Math.max(-1, y0), Math.min(1, x1), Math.min(1, y1)]
  }

  /** The programs a volume is drawn with, before it is first seen. @param {Scene} scene @param {boolean} [among] also those it is drawn with among others on a shelf */
  async function prepare(scene, among = false) {
    await compiled(scene, camera, on.target)
    if (among) await compiled(volumesJoined.ahead(scene), camera, on.target)
  }

  /** Sends a texture to the card right away, while the page is visible. @param {Texture} texture @returns {boolean} whether the card took it */
  function upload(texture) {
    if (lost || document.hidden) return false
    renderer.initTexture(texture)
    return true
  }

  /** Prepares the held case before it can be brought close, including when wear starts off. */
  /** @type {Promise<unknown> | null} */
  let wearPreparation = null
  const prepareWear = () => (wearPreparation ??= (async () => {
    if (!wearReady) marks = await marksMade().catch(() => null) // without the worker they are made here
    ensureWorn()
    for (const scene of wornGroups) await compiled(scene, camera, on.target)
  })())

  return { room: roomMap.texture, full, behind, prepare, upload, prepareWear, wearCompiled: () => wearReady, get modest() { return light }, /** How many pixels tall the picture is when nothing moves. */ finest: () => Math.max(soloSize.y, whole.y), setLight, renew, refuses, shed, unseen, canRest, hasQuick: () => Boolean(quick), card: name, look, lookFrom, inFrame, draw, plasticUnder, done, compile, warm, send, feed, reshape, extent, planeOf, lookedAt, inPicture, pick, covers, onDisc, discUnder, roundDisc, discAt, onList, /** Whether the list was printed on the finished picture: it can change with nothing under it drawn again. */ printsLast: () => lettered !== null, resize, renderer, anisotropy, size, drawn: () => drawn, videoState: () => ({ ...looked, shine: shared.uShine.value, clear: fewer, light, samples: fine.samples, maxSamples: most, least, wearCompiled: wearReady, solo: soloDrawn, soloSamples: solo?.samples ?? 0 }), /** Whether the last picture was light: one more has to come. */ light: () => lightness > 0 || hasty || frostChanging || soloPending }
}
