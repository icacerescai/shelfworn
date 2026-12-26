// Shelfworn Now Playing for Orca — Single-Case Classic 3D Jewel Case Stage
// SPDX-License-Identifier: GPL-3.0-or-later
// Imports core bevels, shaders, layers, display gating and quality modules directly
// from src/, keeping only a compact double-sided upright booklet fragment shader
// for the narrow Now Playing sidebar panel.

import {
  AdditiveBlending, Box3, BufferGeometry, CanvasTexture, Color, CustomBlending,
  DoubleSide, Float32BufferAttribute, FrontSide, HalfFloatType, LinearFilter,
  LinearMipmapLinearFilter, LinearSRGBColorSpace, Matrix3, Matrix4, Mesh, NoBlending,
  NormalBlending, NoToneMapping, OneFactor, OrthographicCamera, PerspectiveCamera, RepeatWrapping, RGFormat,
  RGBFormat, Scene, ShaderMaterial, SrcAlphaFactor, UnsignedInt101111Type,
  Vector2, Vector3, Vector4, WebGLCubeRenderTarget, WebGLRenderer, WebGLRenderTarget, ZeroFactor
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bevelsOf, onEdges } from '../../../../src/bevels.js'
import { showDiscGauge, showFrontSpineLabel, showSideSpineLabel } from '../../../../src/case-display.js'
import { around, inLayers } from '../../../../src/layers.js'
import { fineness, isModest, LEVELS, LIGHT, shownOf } from '../../../../src/quality.js'
import { BEFORE, BLUR, FINISH, GLASS, RIBBON, ROOM, SOLID, STRETCH } from '../../../../src/shaders.js'
import { createSkinTexture } from '../shared/textures.js'
import { renderHairlines } from './art-fit.js'

export { createSkinTexture }

/** Double-sided upright booklet shader for the Now Playing classic case lid. */
const NOW_PLAYING_FRONT = /* glsl */ `
centroid varying vec3 vNormalWorld;
varying vec2 vUv;
uniform float uClose;
uniform sampler2D uFront;
uniform float uBookletRoll;
void main() {
  vec3 n = normalize(vNormalWorld);
  if (!gl_FrontFacing) n = -n;
  vec2 bookletUv = gl_FrontFacing ? vUv : vec2(1.0 - vUv.x, vUv.y);
  float c = cos(uBookletRoll);
  float s = sin(uBookletRoll);
  vec2 center = bookletUv - vec2(0.5);
  vec2 upright = vec2(c * center.x + s * center.y, c * center.y - s * center.x);
  upright = upright * (abs(c) + abs(s)) + vec2(0.5);
  bool inBooklet = all(greaterThanEqual(upright, vec2(0.0))) && all(lessThanEqual(upright, vec2(1.0)));
  vec3 col = inBooklet ? texture2D(uFront, upright).rgb : vec3(0.008, 0.010, 0.013);
  float light = 0.74 + 0.30 * max(dot(n, normalize(vec3(-0.25, 0.35, 0.9))), 0.0);
  gl_FragColor = vec4(col * light * mix(1.0, 0.86, uClose), 1.0);
}`

const DISC = new Vector2(0.73, 0)
const DISC_RADIUS = 5.65
const RING = 5.745
const HINGE_X = -6.35
const BOX = new Box3(new Vector3(-7.1, -6.25, -0.63), new Vector3(7.1, 6.25, 0.63))
const BOOKLET_Z = 0.497
const SWEEP = new Box3(new Vector3(-21.4, -6.3, -0.7), new Vector3(7.2, 6.3, 14.5))
const ROOM_SIDE = 256
const BENT = 0.04

/**
 * Split flat Z-facing triangles from curved bevel/side triangles (from upstream src/stage.js).
 * @param {BufferGeometry} from
 * @param {boolean} wantFlat
 */
function facesOf(from, wantFlat) {
  const n = from.getAttribute('normal')
  const index = /** @type {import('three').BufferAttribute} */ (from.getIndex()).array
  const isFlat = (/** @type {number} */ i) => Math.abs(n.getZ(i)) > 0.9995
  const kept = []
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = index.subarray(i, i + 3)
    if ((isFlat(a) && isFlat(b) && isFlat(c) && n.getZ(a) * n.getZ(b) > 0 && n.getZ(a) * n.getZ(c) > 0) === wantFlat) {
      kept.push(a, b, c)
    }
  }
  return from.clone().setIndex(kept)
}

/**
 * Create the adapted Shelfworn 3D jewel-case stage for a single classic case in the Orca sidebar.
 * @param {HTMLCanvasElement} canvas
 * @param {{ modelUrl?: string, onContextLost?: () => void, onContextRestored?: () => void }} [opts]
 */
export async function createPanelStage(canvas, { modelUrl = './assets/case.glb', onContextLost, onContextRestored } = {}) {
  const testCtx = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' })
  if (!testCtx) {
    throw new Error('WebGL2 context unavailable')
  }

  const renderer = new WebGLRenderer({
    canvas,
    context: testCtx,
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance'
  })
  renderer.autoClear = false
  renderer.toneMapping = NoToneMapping
  renderer.outputColorSpace = LinearSRGBColorSpace
  renderer.info.autoReset = false

  const gl = /** @type {WebGL2RenderingContext} */ (renderer.getContext())
  const debugExt = gl.getExtension('WEBGL_debug_renderer_info')
  const gpuName = String(gl.getParameter(debugExt ? debugExt.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  const light = isModest(gpuName)
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

  /** @type {BufferGeometry[]} */
  const ownedGeometries = []
  /** @type {ShaderMaterial[]} */
  const ownedMaterials = []
  const trackGeo = (/** @type {BufferGeometry} */ g) => { ownedGeometries.push(g); return g }
  const trackMat = (/** @type {ShaderMaterial} */ m) => { ownedMaterials.push(m); return m }

  const full = trackGeo(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)))
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)

  /** @type {Record<string, BufferGeometry>} */
  const singleParts = {}
  const gltf = await new GLTFLoader().loadAsync(modelUrl)
  gltf.scene.traverse((o) => {
    if (o instanceof Mesh) {
      singleParts[o.name] = o.geometry
      trackGeo(o.geometry)
    }
  })

  const requiredParts = ['print', 'mirror', 'edge', 'label_front', 'label_side', 'paper_right', 'paper_back', 'base', 'tray', 'rings', 'hub', 'inner', 'lid']
  for (const partName of requiredParts) {
    if (!singleParts[partName]) {
      renderer.dispose()
      throw new Error(`case.glb is missing expected mesh part "${partName}"`)
    }
  }

  const hair = new CanvasTexture(renderHairlines(1024))
  hair.wrapS = hair.wrapT = RepeatWrapping
  hair.minFilter = LinearMipmapLinearFilter
  hair.anisotropy = anisotropy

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

  function lightRoom() {
    const uniforms = { uFace: { value: new Matrix3() }, uWide: { value: 0 } }
    const material = new ShaderMaterial({ ...ROOM, uniforms, depthTest: false, depthWrite: false, blending: NoBlending, side: DoubleSide })
    const scene = new Scene().add(Object.assign(new Mesh(full, material), { frustumCulled: false }))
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
        renderer.render(scene, flat)
      })
    }
    renderer.setRenderTarget(null)
    material.dispose()
  }

  const size = new Vector2(1, 1)
  const shared = {
    uClose: { value: 1 },
    uDisc: { value: DISC },
    uRadius: { value: DISC_RADIUS },
    uSpin: { value: 0 },
    uFocus: { value: 0 },
    uDim: { value: 0 },
    uRoom: { value: roomMap.texture },
    uPrint: { value: /** @type {import('three').Texture | null} */ (null) },
    uLabel: { value: /** @type {import('three').Texture | null} */ (null) },
    uFront: { value: /** @type {import('three').Texture | null} */ (null) },
    uBookletRoll: { value: 0 },
    uBehind: { value: /** @type {import('three').Texture | null} */ (null) },
    uBooklet: { value: 0 },
    uHairlines: { value: hair },
    uSize: { value: size },
    uBend: { value: 0.0035 },
    uShine: { value: 1 }
  }

  const solid = (/** @type {string} */ fragmentShader, extra = {}, side = /** @type {import('three').Side} */ (DoubleSide)) =>
    trackMat(new ShaderMaterial({ vertexShader: SOLID.vertexShader, fragmentShader, uniforms: { ...shared, ...extra }, blending: NoBlending, side }))
  const glass = (/** @type {number} */ tint, { lines = false, face = false } = {}) =>
    trackMat(new ShaderMaterial({
      ...GLASS,
      uniforms: { ...shared, uTint: { value: tint } },
      side: DoubleSide,
      ...(lines
        ? { defines: { LINES: 1 }, blending: AdditiveBlending, transparent: true, depthWrite: false, forceSinglePass: true }
        : { defines: face ? { FACE: 1 } : {}, blending: NoBlending })
    }))
  const ribbon = trackMat(new ShaderMaterial({
    ...RIBBON,
    uniforms: shared,
    side: DoubleSide,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true
  }))
  const plain = (/** @type {number} */ tint, face = false) =>
    trackMat(new ShaderMaterial({
      ...GLASS,
      uniforms: { ...shared, uTint: { value: tint } },
      defines: { PLAIN: 1, ...(face ? { FACE: 1 } : {}) },
      side: DoubleSide,
      forceSinglePass: true,
      transparent: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: SrcAlphaFactor,
      blendSrcAlpha: ZeroFactor,
      blendDstAlpha: OneFactor
    }))
  const hollow = trackMat(new ShaderMaterial({
    vertexShader: GLASS.vertexShader,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    side: DoubleSide,
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetUnits: 16
  }))

  const caseMatrix = new Matrix4()
  const lidMatrix = new Matrix4()
  const group = (/** @type {[BufferGeometry, ShaderMaterial][]} */ items, /** @type {Matrix4} */ matrix) => {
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

  const frontPaper = solid(SOLID.paper, { uBlank: { value: 0 }, uWide: { value: 1 }, uCard: { value: 1 } })
  const sidePaper = solid(SOLID.paper, { uBlank: { value: 0 }, uWide: { value: 1 }, uCard: { value: 1 } })
  const barePaper = solid(SOLID.paper, { uBlank: { value: 1 }, uWide: { value: 1 }, uCard: { value: 1 } })

  const EDGED = ['base', 'lid', 'tray']
  const merged = (/** @type {string[]} */ ...names) => {
    const clones = names.map((name) => {
      const g = singleParts[name].clone()
      for (const key of Object.keys(g.attributes)) if (key !== 'position' && key !== 'normal') g.deleteAttribute(key)
      const z = g.getAttribute('position')
      g.setAttribute('slit', new Float32BufferAttribute(Array.from({ length: z.count }, (_, i) => (name === 'lid' && Math.abs(z.getZ(i)) < 1e-3 ? 0.03 : 0)), 1))
      const edged = EDGED.includes(name)
        ? onEdges(z.array, g.getAttribute('normal').array, /** @type {import('three').BufferAttribute} */ (g.getIndex()).array)
        : new Float32Array(z.count)
      return g.setAttribute('edged', new Float32BufferAttribute(edged, 1))
    })
    const combined = mergeGeometries(clones)
    for (const c of clones) c.dispose()
    return trackGeo(combined)
  }

  const makeRibbons = (/** @type {string} */ name) => {
    const from = merged(name)
    const built = bevelsOf(from.getAttribute('position').array, from.getAttribute('normal').array, /** @type {import('three').BufferAttribute} */ (from.getIndex()).array)
    const g = trackGeo(new BufferGeometry().setIndex(built.index))
    for (const [key, list, each] of /** @type {const} */ ([
      ['position', built.position, 3],
      ['normal', built.normal, 3],
      ['along', built.along, 3],
      ['reach', built.reach, 1]
    ])) {
      g.setAttribute(key, new Float32BufferAttribute(list, each))
    }
    return /** @type {[BufferGeometry, ShaderMaterial]} */ ([g, ribbon])
  }

  const makeLooks = (/** @type {BufferGeometry} */ whole, /** @type {number} */ tint, /** @type {Matrix4} */ matrix, /** @type {[BufferGeometry, ShaderMaterial]} */ edges) => {
    const flatGeo = trackGeo(facesOf(whole, true))
    const restGeo = trackGeo(facesOf(whole, false))
    return {
      lines: group([[restGeo, glass(0, { lines: true })], edges], matrix),
      surface: group([[restGeo, glass(tint)], [flatGeo, glass(tint, { face: true })]], matrix),
      hollow: group([[whole, hollow]], matrix),
      plain: group([[restGeo, plain(tint)], [flatGeo, plain(tint, true)]], matrix)
    }
  }

  const solids = group(
    [
      [singleParts.print, solid(SOLID.print, {}, FrontSide)],
      [singleParts.mirror, solid(SOLID.mirror, {}, FrontSide)],
      [singleParts.edge, solid(SOLID.edge)],
      [singleParts.label_front, frontPaper],
      [singleParts.label_side, sidePaper],
      [singleParts.paper_right, barePaper],
      [singleParts.paper_back, barePaper]
    ],
    caseMatrix
  )

  const baseEdges = makeRibbons('base')
  const lidEdges = makeRibbons('lid')
  const bodyGeo = merged('base', 'tray', 'rings', 'hub', 'inner')
  const lidGeo = merged('lid')
  const pieces = {
    body: makeLooks(bodyGeo, 0.1, caseMatrix, baseEdges),
    lid: makeLooks(lidGeo, 0.045, lidMatrix, lidEdges)
  }

  // Classic front booklet sheet against the inside of the hinged lid
  const sheetOf = (() => {
    const half = 5.82
    const [x0, x1, y0, y1] = [DISC.x - half, DISC.x + half, -half, half]
    const g = trackGeo(new BufferGeometry())
    g.setAttribute('position', new Float32BufferAttribute([x0, y0, BOOKLET_Z, x1, y0, BOOKLET_Z, x1, y1, BOOKLET_Z, x0, y0, BOOKLET_Z, x1, y1, BOOKLET_Z, x0, y1, BOOKLET_Z], 3))
    g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, 1]).flat(), 3))
    g.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2))
    return group([[g, solid(NOW_PLAYING_FRONT)]], lidMatrix)
  })()

  // Classic tray back card
  const trayCard = (() => {
    const [x0, x1, y0, y1, z] = [-5.55, 6.95, -6.05, 6.05, -0.625 + 0.14]
    const g = trackGeo(new BufferGeometry())
    g.setAttribute('position', new Float32BufferAttribute([x0, y0, z, x1, y1, z, x1, y0, z, x0, y0, z, x0, y1, z, x1, y1, z], 3))
    g.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, -1]).flat(), 3))
    return group([[g, solid(SOLID.card, {}, FrontSide)]], caseMatrix)
  })()

  // Subtle disc progress ring (only shown when open > 0.55 and valid timeline exists)
  const uGauge = { value: new Vector4() }
  const uRoll = { value: 0 }
  const gaugePlate = trackGeo(new BufferGeometry())
  const near = 6.3
  gaugePlate.setAttribute(
    'position',
    new Float32BufferAttribute(
      [-near, -near, near, -near, near, near, -near, -near, near, near, -near, near]
        .flatMap((v, i, all) => (i % 2 ? [] : [v + DISC.x, all[i + 1] + DISC.y, 0.2])),
      3
    )
  )
  gaugePlate.setAttribute('normal', new Float32BufferAttribute(Array.from({ length: 6 }, () => [0, 0, 1]).flat(), 3))
  gaugePlate.setAttribute('uv', new Float32BufferAttribute(new Array(12).fill(0), 2))
  const gaugeInk = trackMat(new ShaderMaterial({
    vertexShader: SOLID.vertexShader,
    fragmentShader: SOLID.gauge,
    uniforms: { ...shared, uGauge, uRoll, uRing: { value: RING } },
    blending: NormalBlending,
    transparent: true,
    depthWrite: false,
    depthTest: false
  }))
  const gaugePrint = group([[gaugePlate, gaugeInk]], caseMatrix)

  const LIGHTER = { type: UnsignedInt101111Type, format: RGBFormat }
  const pictureOpts = () => ({ ...(light ? LIGHTER : { type: HalfFloatType }), minFilter: LinearFilter, magFilter: LinearFilter })

  function createCanvasBuffer() {
    const how = { ...pictureOpts(), depthBuffer: false }
    const [target, copy, shown] = [0, 1, 2].map(() => new WebGLRenderTarget(1, 1, how))
    const own = () => ({ many: gl.createFramebuffer(), colour: gl.createRenderbuffer(), depth: gl.createRenderbuffer() })
    const made = {
      target,
      copy,
      shown,
      samples: 0,
      ...own(),
      again: () => void Object.assign(made, own()),
      dispose() {
        for (const t of [target, copy, shown]) t.dispose()
        if (made.many) gl.deleteFramebuffer(made.many)
        if (made.colour) gl.deleteRenderbuffer(made.colour)
        if (made.depth) gl.deleteRenderbuffer(made.depth)
      },
      resize(/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ samples) {
        for (const t of [target, copy, shown]) t.setSize(w, h)
        ;/** @type {any} */ (renderer).setRenderTargetFramebuffer(target, made.many)
        renderer.state.bindFramebuffer(gl.FRAMEBUFFER, made.many)
        for (const [buffer, format, at] of /** @type {const} */ ([
          [made.colour, light ? gl.R11F_G11F_B10F : gl.RGBA16F, gl.COLOR_ATTACHMENT0],
          [made.depth, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]
        ])) {
          gl.bindRenderbuffer(gl.RENDERBUFFER, buffer)
          gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h)
          if (at === gl.COLOR_ATTACHMENT0) made.samples = gl.getRenderbufferParameter(gl.RENDERBUFFER, gl.RENDERBUFFER_SAMPLES)
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, buffer)
        }
        gl.bindRenderbuffer(gl.RENDERBUFFER, null)
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
        renderer.initRenderTarget(copy)
        renderer.initRenderTarget(shown)
        return ok
      }
    }
    return made
  }

  const fine = createCanvasBuffer()
  const softA = new WebGLRenderTarget(1, 1, { ...pictureOpts(), depthBuffer: false })
  const half = new WebGLRenderTarget(1, 1, { ...pictureOpts(), depthBuffer: false })
  const softB = new WebGLRenderTarget(1, 1, { ...pictureOpts(), depthBuffer: false })
  const finished = new WebGLRenderTarget(1, 1, { depthBuffer: false })

  const pass = (/** @type {{ vertexShader: string, fragmentShader: string }} */ shader, /** @type {Record<string, { value: any }>} */ uniforms) => {
    const mat = trackMat(new ShaderMaterial({ ...shader, uniforms, depthTest: false, depthWrite: false, blending: NoBlending }))
    const mesh = new Mesh(full, mat)
    mesh.frustumCulled = false
    return { scene: new Scene().add(mesh), uniforms }
  }

  const blur = pass(BLUR, { uFrom: { value: null }, uStep: { value: new Vector2() } })
  const finish = pass(FINISH, {
    uSharp: { value: fine.shown.texture },
    uSoft: { value: softA.texture },
    uTexel: { value: new Vector2() },
    uFade: { value: 1 },
    uMist: { value: 0 },
    uZoom: { value: new Vector3(1, 0, 0) }
  })
  const stretch = pass(STRETCH, {
    uFrom: { value: finished.texture },
    uDrawn: { value: size },
    uEdge: { value: 0.5 },
    uSimply: { value: false }
  })
  const before = trackMat(new ShaderMaterial({
    ...BEFORE,
    uniforms: { uBefore: { value: fine.shown.texture }, uSize: { value: size }, uGone: { value: 0 } },
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: NormalBlending
  }))

  lightRoom()
  const camera = new PerspectiveCamera(42.7, 1, 2, 250)
  const samplesList = /** @type {Int32Array | null} */ (gl.getInternalformatParameter(gl.RENDERBUFFER, light ? gl.R11F_G11F_B10F : gl.RGBA16F, gl.SAMPLES))
  const maxSamples = samplesList && samplesList.length > 0 ? samplesList[0] : 4
  const defaultLevel = light ? LIGHT[0] : LEVELS[1]

  let stretched = false
  let lastResizeKey = ''
  let lost = false
  let disposed = false

  const handleContextLost = (/** @type {Event} */ e) => {
    e.preventDefault()
    lost = true
    onContextLost?.()
  }
  const handleContextRestored = () => {
    if (disposed) return
    lost = false
    lastResizeKey = ''
    fine.again()
    lightRoom()
    onContextRestored?.()
  }
  canvas.addEventListener('webglcontextlost', handleContextLost)
  canvas.addEventListener('webglcontextrestored', handleContextRestored)

  /**
   * Resize drawing buffers to match the container CSS dimensions cleanly.
   * @param {number} cssW
   * @param {number} cssH
   */
  function resize(cssW, cssH) {
    if (lost || disposed) return false
    const w = Math.max(1, Math.round(cssW))
    const h = Math.max(1, Math.round(cssH))
    camera.aspect = w / h
    const ratio = light ? Math.min(2, window.devicePixelRatio || 1) : Math.min(2.5, window.devicePixelRatio || 1)
    const samples = Math.min(defaultLevel.samples, maxSamples)
    const key = `${w}x${h}@${ratio}:${samples}`
    if (key === lastResizeKey) return true
    lastResizeKey = key

    const own = (w * h * ratio * ratio) / 1e6
    const k = fineness(own, defaultLevel.sharp, false)
    size.set(Math.max(1, Math.round(w * ratio * k)), Math.max(1, Math.round(h * ratio * k)))
    const shows = ratio * (light ? Math.min(1, k) : shownOf(own))
    stretched = !light && k < shownOf(own)
    renderer.setPixelRatio(shows)
    renderer.setSize(w, h, false)
    finished.setSize(stretched ? size.x : 1, stretched ? size.y : 1)

    let ok = fine.resize(size.x, size.y, samples)
    if (!ok && samples > 0) {
      ok = fine.resize(size.x, size.y, 0)
    }
    const aspect = w / h
    half.setSize(Math.max(1, Math.round(256 * aspect)), 256)
    softA.setSize(Math.max(1, Math.round(128 * aspect)), 128)
    softB.setSize(Math.max(1, Math.round(128 * aspect)), 128)
    finish.uniforms.uTexel.value.set(1 / size.x, 1 / size.y).multiplyScalar(k > 1 ? 1 : 0)
    return ok
  }

  function keepBehind(/** @type {[number, number, number, number]} */ [x, y, w, h], into = fine.copy) {
    const averaged = /** @type {{ __webglFramebuffer: WebGLFramebuffer }} */ (renderer.properties.get(into)).__webglFramebuffer
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, fine.many)
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, averaged)
    gl.blitFramebuffer(x, y, x + w, y + h, x, y, x + w, y + h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    renderer.setRenderTarget(fine.target)
  }

  const corner = new Vector3()
  /** @param {Box3} box @param {number} [pad] @returns {[number, number, number, number] | null} */
  function coverage(box, pad = 0) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(caseMatrix)
      if (corner.z > -camera.near) return [0, 0, size.x, size.y]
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

  const one = new Vector3(1, 1, 1)
  const stepMat = new Matrix4()
  const eye = new Vector3()
  const inverse = new Matrix4()

  /**
   * Draw one frame of the classic jewel case with Shelfworn glass, bevels, hinge and shadows.
   * @param {{
   *   position: Vector3,
   *   quaternion: import('three').Quaternion,
   *   pivot: number,
   *   open: number,
   *   spin: number,
   *   tall: boolean,
   *   fov: number,
   *   focus: number,
   *   skin: { front: import('three').Texture, print: import('three').Texture, label: import('three').Texture },
   *   gauge: { track: number, trackShows: number } | null
   * }} frame
   */
  function draw(frame) {
    if (lost || disposed) return
    renderer.info.reset()
    camera.fov = frame.fov
    camera.near = 2
    camera.far = 250
    camera.updateProjectionMatrix()

    caseMatrix.compose(frame.position, frame.quaternion, one)
    if (frame.pivot) caseMatrix.multiply(stepMat.makeTranslation(frame.pivot, 0, 0))
    lidMatrix.copy(caseMatrix)
    if (frame.open > 0) {
      lidMatrix
        .multiply(stepMat.makeTranslation(HINGE_X, 0, 0))
        .multiply(stepMat.makeRotationY(-Math.PI * frame.open))
        .multiply(stepMat.makeTranslation(-HINGE_X, 0, 0))
    }

    shared.uClose.value = 1
    shared.uDim.value = 0
    shared.uBend.value = 0.0035
    shared.uFocus.value = frame.focus
    shared.uBehind.value = fine.copy.texture
    shared.uPrint.value = frame.skin.print
    shared.uLabel.value = frame.skin.label
    shared.uFront.value = frame.skin.front
    shared.uBookletRoll.value = frame.tall ? (Math.PI / 2) * frame.open : 0
    shared.uSpin.value = frame.spin

    finish.uniforms.uSharp.value = fine.shown.texture
    finish.uniforms.uZoom.value.set(1, 0, 0)
    stretch.uniforms.uSimply.value = false

    fine.target.scissorTest = false
    renderer.setRenderTarget(fine.target)
    renderer.setClearColor(new Color(0, 0, 0), 1)
    renderer.clear()

    const localEye = eye.set(0, 0, 0).applyMatrix4(inverse.copy(caseMatrix).invert())
    const sideFacing = Math.abs(localEye.x) > Math.abs(localEye.z)
    const fromFront = localEye.z > 0
    frontPaper.uniforms.uBlank.value = showFrontSpineLabel(true, sideFacing) ? 0 : 2
    sidePaper.uniforms.uBlank.value = showSideSpineLabel(true, sideFacing) ? 0 : 2
    barePaper.uniforms.uCard.value = 1

    // 1. Solids: disc, spine papers, classic booklet front, classic tray card
    renderer.render(solids, camera)
    renderer.render(sheetOf, camera)
    renderer.render(trayCard, camera)

    // 2. Plastic refraction & bevel reflections in authentic Shelfworn order
    const rect = coverage(frame.open > 0.01 ? SWEEP : BOX, BENT) ?? [0, 0, size.x, size.y]
    const order = fromFront ? [pieces.body, pieces.lid] : [pieces.lid, pieces.body]
    const layers = inLayers([{ own: rect, rect }])
    void layers

    for (const piece of order) {
      shared.uBooklet.value = piece === pieces.lid ? 1 : 0
      renderer.render(piece.lines, camera)
      keepBehind(around([rect]))
      renderer.render(piece.surface, camera)
      if (piece === pieces.body && fromFront && showDiscGauge(true, frame.open) && frame.gauge && frame.gauge.trackShows > 0) {
        uRoll.value = frame.tall ? (Math.PI / 2) * frame.open : 0
        uGauge.value.set(frame.gauge.track, frame.gauge.trackShows, 0, 0)
        renderer.render(gaugePrint, camera)
      }
    }

    keepBehind([0, 0, size.x, size.y], fine.shown)

    // Subtle soft ambient shadow/bloom pass around case edges
    const { uFrom, uStep } = blur.uniforms
    const runBlur = (/** @type {WebGLRenderTarget} */ fromTarget, /** @type {WebGLRenderTarget} */ toTarget, /** @type {number} */ x, /** @type {number} */ y) => {
      uFrom.value = fromTarget.texture
      uStep.value.set(x / toTarget.width, y / toTarget.height)
      renderer.setRenderTarget(toTarget)
      renderer.render(blur.scene, flat)
    }
    runBlur(fine.shown, half, 0.4, 0.4)
    runBlur(half, softB, 1, 0)
    runBlur(softB, softA, 0, 1)

    finish.uniforms.uMist.value = 0.35
    finish.uniforms.uFade.value = 1

    renderer.setRenderTarget(stretched ? finished : null)
    renderer.render(finish.scene, flat)
    if (stretched) {
      renderer.setRenderTarget(null)
      renderer.render(stretch.scene, flat)
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    canvas.removeEventListener('webglcontextlost', handleContextLost)
    canvas.removeEventListener('webglcontextrestored', handleContextRestored)
    for (const g of ownedGeometries) g.dispose()
    for (const m of ownedMaterials) m.dispose()
    hair.dispose()
    roomMap.dispose()
    fine.dispose()
    softA.dispose()
    half.dispose()
    softB.dispose()
    finished.dispose()
    before.dispose()
    renderer.dispose()
  }

  return {
    anisotropy,
    gpuName,
    light,
    resize,
    draw,
    dispose,
    isLost: () => lost
  }
}
