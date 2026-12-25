// Lightweight WebGL stage for rendering 3D manga volumes, comics, and companion CD cases
// in Shelfworn's exact black room with studio light panels (`ROOM` from src/shaders.js).
// Designed to stay light (20+ items on mobile) and dispose cleanly of every resource it allocates.
import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  HalfFloatType, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Matrix3, Mesh, NoBlending,
  OrthographicCamera, PerspectiveCamera, RGFormat, Scene, ShaderMaterial, SRGBColorSpace, WebGLCubeRenderTarget,
  WebGLRenderer
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { ROOM } from '../../src/shaders.js'
import { drawDiscCover } from './artwork.js'
import { createCoverMaterial } from '../../src/volume/materials.js'
import { createCaseShellMaterial, createDiscPrintMaterial } from './cases.js'
import { CD_SIZE } from '../../src/volume/metrics.js'

const ROOM_SIDE = 128 // lightweight cube map (half of full desktop stage, ideal for mobile / SwiftShader)
const FULL_TRI = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
const FLAT_CAM = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

/**
 * Generates Shelfworn's studio light-panel cube map (`ROOM`) once for the renderer.
 * @param {WebGLRenderer} renderer
 */
export function createRoomMap(renderer) {
  const roomMap = new WebGLCubeRenderTarget(ROOM_SIDE, {
    type: HalfFloatType,
    format: RGFormat,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: false,
    depthBuffer: false
  })
  const spreads = Math.log2(ROOM_SIDE) + 1
  roomMap.texture.mipmaps = Array.from({ length: spreads }, (_, i) => /** @type {any} */ ({ width: ROOM_SIDE >> i, height: ROOM_SIDE >> i, data: null }))

  const uniforms = { uFace: { value: new Matrix3() }, uWide: { value: 0 } }
  const material = new ShaderMaterial({ ...ROOM, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, side: DoubleSide })
  const quad = new Mesh(FULL_TRI, material)
  quad.frustumCulled = false
  const scene = new Scene().add(quad)
  const faces = [
    [0, 0, -1, 0, -1, 0, 1, 0, 0],
    [0, 0, 1, 0, -1, 0, -1, 0, 0],
    [1, 0, 0, 0, 0, 1, 0, 1, 0],
    [1, 0, 0, 0, 0, -1, 0, -1, 0],
    [1, 0, 0, 0, -1, 0, 0, 0, 1],
    [-1, 0, 0, 0, -1, 0, 0, 0, -1]
  ]
  for (let spread = 0; spread < spreads; spread++) {
    uniforms.uWide.value = (2 ** spread - 1) / 100
    faces.forEach((axes, face) => {
      uniforms.uFace.value.fromArray(axes)
      roomMap.viewport.set(0, 0, ROOM_SIDE >> spread, ROOM_SIDE >> spread)
      renderer.setRenderTarget(roomMap, face, spread)
      renderer.render(scene, FLAT_CAM)
    })
  }
  renderer.setRenderTarget(null)
  material.dispose()
  return roomMap
}

/**
 * Creates a lightweight companion CD case object (14.2 x 12.4 x 1.25 cm) for mixed-media view tests.
 * Uses the real `/models/case.glb` when available, or falls back to an exact-dimension procedural jewel case.
 * @param {{ id: string, title: string, artist: string, accent: string, bg: string }} disc
 * @param {{ room: import('three').Texture, anisotropy?: number, glbParts?: Record<string, BufferGeometry> | null }} opts
 */
export function createCompanionDisc(disc, { room, anisotropy = 4, glbParts = null }) {
  const group = new Scene()
  group.name = `cd:${disc.id}`
  /** @type {BufferGeometry[]} */
  const geos = []
  /** @type {ShaderMaterial[]} */
  const mats = []
  /** @type {CanvasTexture[]} */
  const texs = []

  const coverCanvas = drawDiscCover(disc, 384)
  const coverTex = new CanvasTexture(/** @type {HTMLCanvasElement} */ (coverCanvas))
  coverTex.colorSpace = SRGBColorSpace
  coverTex.minFilter = LinearMipmapLinearFilter
  coverTex.magFilter = LinearFilter
  coverTex.anisotropy = anisotropy
  texs.push(coverTex)

  const printMat = glbParts && glbParts.print
    ? createDiscPrintMaterial(room, coverTex)
    : createCoverMaterial({ room, map: coverTex, gloss: 0.42, wide: 0.22, sheen: 0.9, wear: 0.08 })
  const shellMat = createCaseShellMaterial(room)
  mats.push(printMat, shellMat)

  if (glbParts && glbParts.print && glbParts.lid && glbParts.base) {
    group.add(new Mesh(glbParts.print, printMat))
    group.add(new Mesh(glbParts.base, shellMat))
    group.add(new Mesh(glbParts.lid, shellMat))
  } else {
    // Exact 14.2 x 12.4 x 1.25 cm fallback matching blender/case.py
    const discGeo = new CylinderGeometry(5.65, 5.65, 0.12, 36)
    discGeo.rotateX(Math.PI / 2)
    discGeo.translate(0.73, 0, 0.1)
    const caseGeo = new BoxGeometry(CD_SIZE.width, CD_SIZE.height, CD_SIZE.thickness)
    geos.push(discGeo, caseGeo)
    group.add(new Mesh(discGeo, printMat))
    group.add(new Mesh(caseGeo, shellMat))
  }

  return {
    group,
    dispose() {
      for (const g of geos) g.dispose()
      for (const m of mats) m.dispose()
      for (const t of texs) t.dispose()
      group.clear()
    }
  }
}

/**
 * Loads `/models/case.glb` parts for authentic mixed-media CD cases (best-effort; returns null on failure).
 * @param {string} [url]
 * @returns {Promise<Record<string, BufferGeometry> | null>}
 */
export async function loadCaseGlb(url = '/models/case.glb') {
  try {
    /** @type {Record<string, BufferGeometry>} */
    const parts = {}
    const gltf = await new GLTFLoader().loadAsync(url)
    gltf.scene.traverse((o) => {
      if (o instanceof Mesh) parts[o.name] = o.geometry
    })
    return parts
  } catch {
    return null
  }
}

/**
 * Creates a clean, self-contained Three.js stage matching Shelfworn's dark-room look.
 * @param {HTMLCanvasElement} canvas
 */
export function createVolumeStage(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' })
  renderer.outputColorSpace = SRGBColorSpace
  renderer.setClearColor(new Color(0x0b090f), 1)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  // Temporarily render linear room map, then keep sRGB output for crisp paper & ink
  renderer.outputColorSpace = LinearSRGBColorSpace
  const roomMap = createRoomMap(renderer)
  renderer.outputColorSpace = SRGBColorSpace

  const scene = new Scene()
  const camera = new PerspectiveCamera(42.7, 16 / 9, 1, 500)

  /** @param {number} width @param {number} height @param {number} [dpr] */
  function resize(width, height, dpr = Math.min(2, window.devicePixelRatio || 1)) {
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    camera.aspect = width / Math.max(1, height)
    camera.updateProjectionMatrix()
  }

  function render() {
    renderer.render(scene, camera)
  }

  function dispose() {
    roomMap.dispose()
    renderer.dispose()
  }

  return { renderer, scene, camera, room: roomMap.texture, anisotropy, resize, render, dispose }
}
