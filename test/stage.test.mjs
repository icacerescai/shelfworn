import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { maskTexture, skinTexture } from '../src/stage.js'

const pixels = (/** @type {number} */ width, /** @type {number} */ height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height })

test('a plain colour asks the graphics for no smaller sizes, and a print does', () => {
  for (const make of [skinTexture, maskTexture]) {
    assert.equal(make(pixels(1, 1), 1).generateMipmaps, false)
    for (const [width, height] of [[2, 1], [1, 2], [128, 1344], [512, 512]]) assert.equal(make(pixels(width, height), 1).generateMipmaps, true, `${width}x${height}`)
  }
})

test('failed lazy quick buffer allocation is not retried every frame until size or light mode changes', async () => {
  const g = /** @type {any} */ (globalThis)
  const savedWindow = g.window
  g.window = { devicePixelRatio: 1 }

  const R11F_G11F_B10F = 0x8c3a
  const RGBA16F = 0x881a
  const DEPTH_COMPONENT24 = 0x81a6
  const OUT_OF_MEMORY = 0x0505
  const FRAMEBUFFER_COMPLETE = 0x8cd5

  let failQuick = false
  let quickAttempts = 0
  let pendingError = 0
  let lastSamples = 0
  let card = 'Test GPU'
  let drawsWide = true
  /** The formats that buffers were made in. @type {Set<number>} */
  const formats = new Set()
  /** How wide the last buffer of many samples was made. */
  let made = 0

  const gl = {
    RENDERBUFFER: 1, FRAMEBUFFER: 2, READ_FRAMEBUFFER: 3, DRAW_FRAMEBUFFER: 4,
    COLOR_ATTACHMENT0: 5, DEPTH_ATTACHMENT: 6, COLOR_BUFFER_BIT: 7, NEAREST: 8,
    RENDERER: 9, RENDERBUFFER_SAMPLES: 10, SAMPLES: 11, NO_ERROR: 0,
    SYNC_GPU_COMMANDS_COMPLETE: 12, ALREADY_SIGNALED: 13, CONDITION_SATISFIED: 14,
    R11F_G11F_B10F, RGBA16F, DEPTH_COMPONENT24, OUT_OF_MEMORY, FRAMEBUFFER_COMPLETE,
    getExtension: () => null,
    getParameter: () => card,
    getInternalformatParameter: () => new Int32Array([8]),
    createFramebuffer: () => ({}),
    deleteFramebuffer() {},
    createRenderbuffer: () => ({}),
    deleteRenderbuffer() {},
    bindRenderbuffer() {},
    renderbufferStorageMultisample(/** @type {number} */ _target, /** @type {number} */ samples, /** @type {number} */ format, /** @type {number} */ wide) {
      made = wide
      if (format === R11F_G11F_B10F || format === RGBA16F) {
        lastSamples = samples
        formats.add(format)
      }
      if (format === R11F_G11F_B10F) {
        quickAttempts++
        if (failQuick) pendingError = OUT_OF_MEMORY
      }
    },
    getRenderbufferParameter: () => lastSamples,
    framebufferRenderbuffer() {},
    checkFramebufferStatus: () => (pendingError || !drawsWide ? 0 : FRAMEBUFFER_COMPLETE),
    getError() { const e = pendingError; pendingError = 0; return e },
    blitFramebuffer() {},
    invalidateFramebuffer() {},
    fenceSync: () => ({}),
    flush() {},
    clientWaitSync: () => 0,
    SIGNALED: 1,
    getSyncParameter: () => 1,
    deleteSync() {}
  }

  g.__STAGE_HOOKS = { gl }
  const artPath = fileURLToPath(new URL('../src/art.js', import.meta.url))
  const threePath = fileURLToPath(new URL('../node_modules/three/build/three.module.js', import.meta.url))
  const loaderPath = fileURLToPath(new URL('../node_modules/three/examples/jsm/loaders/GLTFLoader.js', import.meta.url))

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const resolved = nextResolve(specifier, context)
      if (context.parentURL?.includes('stage.js?test=') && (specifier === 'three' || specifier.includes('GLTFLoader') || specifier === './art.js')) {
        return { ...resolved, url: `${resolved.url}?fake-stage` }
      }
      if (specifier === 'three' && context.parentURL?.includes('?fake-stage')) {
        return { ...resolved, url: `${resolved.url}?fake-stage` }
      }
      return resolved
    },
    load(url, context, nextLoad) {
      if (url.startsWith('file:')) {
        const cleanUrl = url.split('?')[0]
        const p = fileURLToPath(cleanUrl)
        if (p === threePath && url.includes('?fake-stage')) {
          const res = nextLoad(cleanUrl, context)
          const src = typeof res.source === 'string' ? res.source : Buffer.from(/** @type {any} */ (res.source)).toString('utf8')
          return {
            format: 'module',
            shortCircuit: true,
            source: src.replace(
              'export { ',
              `class FakeWebGLRenderer {
                constructor({ canvas }) {
                  this.domElement = canvas
                  this.autoClear = true
                  this.toneMapping = 0
                  this.outputColorSpace = ''
                  this.info = { autoReset: true, reset() {} }
                  this.capabilities = { getMaxAnisotropy: () => 8 }
                  this.state = { bindFramebuffer() {}, bindTexture() {} }
                  this.properties = { get: () => ({ __webglFramebuffer: {} }) }
                }
                getContext() { return globalThis.__STAGE_HOOKS.gl }
                setRenderTarget() {}
                setRenderTargetFramebuffer() {}
                initRenderTarget() {}
                setClearColor() {}
                clear() {}
                render(scene) { globalThis.__STAGE_HOOKS.onRender?.(scene) }
                compile() { return new Set() }
                setPixelRatio(shows) { globalThis.__STAGE_HOOKS.onScale?.(shows) }
                setSize(w, h) { this.domElement.width = w; this.domElement.height = h }
              }
              export { `
            ).replace(/\bWebGLRenderer,/, 'FakeWebGLRenderer as WebGLRenderer,')
          }
        }
        if (p === loaderPath) {
          return {
            format: 'module',
            shortCircuit: true,
            source: `
              import { BufferGeometry, Float32BufferAttribute, Mesh } from 'three'
              const names = ['print', 'mirror', 'edge', 'label_front', 'label_side', 'paper_right', 'paper_back', 'base', 'tray', 'rings', 'rings_few', 'hub', 'inner', 'lid']
              function tri() {
                const g = new BufferGeometry()
                g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
                g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
                g.setIndex([0, 1, 2])
                return g
              }
              export class GLTFLoader {
                async loadAsync() {
                  const meshes = names.map((name) => Object.assign(new Mesh(tri()), { name }))
                  return { scene: { traverse(fn) { for (const m of meshes) fn(m) } } }
                }
              }
            `
          }
        }
        if (p === artPath && url.includes('?fake-stage')) {
          return { format: 'module', shortCircuit: true, source: 'export const hairlines = () => ({})' }
        }
      }
      return nextLoad(url, context)
    }
  })

  try {
    const { createStage } = await import(`../src/stage.js?test=${Date.now()}`)
    const { Quaternion, Vector3 } = await import('three')
    const newCanvas = () => /** @type {any} */ (Object.assign(new EventTarget(), { clientWidth: 1280, clientHeight: 720, width: 1280, height: 720 }))
    const canvas = newCanvas()
    const stage = await createStage(canvas, { light: () => false })
    assert.equal(stage.resize({ sharp: 1, samples: 4 }), true)
    assert.equal(stage.hasQuick(), true)

    // Shed quick while hidden, then simulate OOM when moving frames try to recreate quick.
    stage.shed()
    assert.equal(stage.hasQuick(), false)
    failQuick = true
    quickAttempts = 0

    const view = { fov: 42, wide: 1, fade: 1, close: 0, bend: 0, dim: 0, flat: 0, zoom: { z: 1, x: 0, y: 0 }, live: true }
    const skin = { print: skinTexture(pixels(1, 1), 1), label: skinTexture(pixels(1, 1), 1), native: 1 }
    const moved = (/** @type {number} */ x) => [{ position: new Vector3(x, 0, -20), quaternion: new Quaternion(), skin, open: 0, spin: 0 }]

    // 10 moving frames (fresh Vector3 each frame like arrange() in main.js, so howFar stays high and waking stays at step 3):
    // must try to allocate quick ONCE, remember the failure, and not retry on the next 9 frames.
    for (let i = 0; i < 10; i++) stage.draw(moved(i % 2 ? 3 : -3), view)
    assert.equal(quickAttempts, 1, `failed quick allocation must be attempted once, not every frame (got ${quickAttempts})`)
    assert.equal(stage.hasQuick(), false)

    // Changing size/level clears the remembered failure so quick can be allocated again when memory is available.
    failQuick = false
    assert.equal(stage.resize({ sharp: 0.8, samples: 2 }), true)
    stage.draw(moved(4), view)
    assert.equal(stage.hasQuick(), true, 'changing buffer size/level allows quick to be allocated again')

    // Shed again, fail once, verify 5 frames still do 1 attempt, then changing light mode clears the remembered failure.
    stage.shed()
    failQuick = true
    quickAttempts = 0
    for (let i = 0; i < 5; i++) stage.draw(moved(i % 2 ? 3 : -3), view)
    assert.equal(quickAttempts, 1, `failed quick allocation must stay latched at 1 attempt (got ${quickAttempts})`)
    failQuick = false
    assert.equal(stage.setLight(true), true)
    assert.equal(stage.setLight(false), true)
    assert.equal(stage.hasQuick(), true, 'changing light mode resets quick failure state')

    // Wear remains unallocated while off and the low shelf uses no worn materials.
    assert.equal(stage.wearCompiled(), false, 'wear must not compile anything while off')
    stage.draw([{ position: new Vector3(0, 0, -20), quaternion: new Quaternion(), skin, open: 0, spin: 0, wear: 0 }], view)
    assert.equal(stage.wearCompiled(), false, 'wear 0 must not compile worn shaders')

    assert.equal(stage.resize({ sharp: 0.5, samples: 0, clear: true }), true)
    stage.draw([{ position: new Vector3(0, 0, -20), quaternion: new Quaternion(), skin, open: 0, spin: 0, wear: 1 }], view)
    assert.equal(stage.wearCompiled(), false, 'lowest shelf does not allocate worn materials')
    const preparing = stage.prepareWear()
    assert.equal(stage.prepareWear(), preparing, 'wear preparation is shared instead of compiling again')
    await preparing
    assert.equal(stage.wearCompiled(), true, 'full wear prepares even at the lowest quality')
    let closeWorn = 0
    g.__STAGE_HOOKS.onRender = (/** @type {import('three').Scene} */ scene) => scene.traverse((o) => { if (/** @type {any} */ (o).material?.defines?.WORN) closeWorn++ })
    stage.draw([{ position: new Vector3(0, 0, -20), quaternion: new Quaternion(), skin, open: 0, spin: 0, wear: 1 }], { ...view, close: 1 })
    delete g.__STAGE_HOOKS.onRender
    assert.ok(closeWorn > 0, 'a held case uses the full worn materials at the lowest quality')

    assert.equal(stage.resize({ sharp: 1, samples: 4 }), true)
    stage.draw([{ position: new Vector3(0, 0, -20), quaternion: new Quaternion(), skin, open: 0, spin: 0, wear: 0.6, wearSeed: [0.1, 0.2, 1, 0] }], { ...view, close: 1 })
    assert.equal(stage.wearCompiled(), true, 'non-zero wear at normal quality lazily enables worn shaders')
    // The phone saves the body's transparent pass only on the low-level trip, retaining its lid and restoring the body at rest.
    const phone = await createStage(canvas, { light: () => true, phone: true })
    phone.resize({ sharp: 0.5, samples: 0, moving: 0.7 })
    let edgeFrost = -1
    const counts = (/** @type {boolean} */ trip, /** @type {boolean} */ live = true, /** @type {number} */ wear = 0) => {
      const seen = { body: 0, lid: 0, lines: 0, edges: 0, hollows: 0 }
      g.__STAGE_HOOKS.onRender = (/** @type {import('three').Scene} */ scene) => scene.traverse((o) => {
        const m = /** @type {import('three').ShaderMaterial} */ (/** @type {import('three').Mesh} */ (o).material)
        if (m?.defines?.LINES) seen.lines++
        if (m?.vertexShader?.includes('attribute vec3 along')) { seen.edges++; edgeFrost = m.uniforms.uShelfFrost.value }
        if (m?.colorWrite === false) seen.hollows++
        if (m?.defines?.PLAIN && m.uniforms.uTint.value === 0.1) seen.body++
        if (m?.defines?.PLAIN && m.uniforms.uTint.value === 0.045) seen.lid++
      })
      phone.draw(moved(0).map((c) => ({ ...c, wear })), { ...view, trip, live })
      delete g.__STAGE_HOOKS.onRender
      return seen
    }
    counts(false, false, 0.8)
    assert.equal(edgeFrost, 0.8, 'the still low shelf frosts its existing edges')
    counts(true, true, 0.8)
    assert.equal(edgeFrost, 0.8, 'the remaining trip edge keeps its brightness')
    counts(false, false, 0)
    assert.equal(edgeFrost, 0, 'new cases remain new')
    const whole = counts(false)
    assert.ok(whole.body > 0 && whole.lid > 0 && whole.lines > 0 && whole.edges > 0 && whole.hollows > 1)
    assert.deepEqual(counts(true), { ...whole, body: 0, lines: 0, hollows: whole.hollows - 1 })
    assert.deepEqual(counts(false), whole)
    assert.deepEqual(counts(true, false), whole)
    phone.resize({ sharp: 0.5, samples: 4, moving: 0.7 })
    const wornWhole = counts(false, true, 0.8)
    assert.deepEqual(counts(true, true, 0.8), { ...wornWhole, body: 0, lines: 0, hollows: wornWhole.hollows - 1 }, 'a worn case drops its tray during a trip')
    phone.resize({ sharp: 0.5, samples: 0, moving: 0.7 })
    phone.look({ shadows: 'off' })
    const width = (/** @type {boolean} */ trip, /** @type {number} */ x) => {
      let drawn = 0
      g.__STAGE_HOOKS.onRender = (/** @type {import('three').Scene} */ scene) => scene.traverse((o) => {
        const m = /** @type {import('three').ShaderMaterial} */ (/** @type {import('three').Mesh} */ (o).material)
        if (m?.uniforms?.uSize) drawn = m.uniforms.uSize.value.x
      })
      phone.draw(moved(x), { ...view, trip })
      delete g.__STAGE_HOOKS.onRender
      return drawn
    }
    const dragWidth = width(false, 3)
    assert.ok(dragWidth > 0)
    const tripWidth = width(true, -3)
    assert.ok(tripWidth < dragWidth, 'a fast trip draws fewer pixels')
    for (let i = 0; i < 4; i++) assert.equal(width(true, -3), tripWidth, 'the light picture lasts until the trip ends')
    assert.equal(width(false, 3), dragWidth, 'a drag after the trip keeps its own resolution')
    phone.resize({ sharp: 0.5, samples: 0 })
    assert.deepEqual(counts(true), whole, 'higher levels keep the plastic')

    // A single volume held alone in the hand renders at full resolution with MSAA once still,
    // stays fast on the low buffer while moving, and releases the crisp buffer back on the shelf.
    const { Box3, Group, Scene } = await import('three')
    let lastSoftPad = -1
    const fakeBook = {
      scene: new Scene(), group: new Group(), shadow: new Scene(), shade: new Group(),
      across: /** @type {[number, number]} */ ([-1, 1]), box: new Box3(new Vector3(-6, -9, -1), new Vector3(6, 9, 1)), top: 2, out: true,
      setWear() {}, setFocus() {},
      setView(/** @type {import('three').Vector3} */ _eye, /** @type {number} */ softPad) { lastSoftPad = softPad }
    }
    const bookAt = (/** @type {number} */ x, out = true) => [{ position: new Vector3(x, 0, -40), quaternion: new Quaternion(), skin, open: 0, spin: 0, book: { ...fakeBook, out } }]
    // Each book leaves its shadow on the one behind while they move too, or it is seen to go and to come back. The look has no haze here, so a drag is drawn in haste.
    phone.resize({ sharp: 0.5, samples: 0, clear: true, moving: 0.7 })
    const shadows = (/** @type {number} */ x, live = true) => {
      let [cast, wide] = [0, 0]
      g.__STAGE_HOOKS.onRender = (/** @type {import('three').Scene} */ scene) => {
        if (scene === fakeBook.shadow) cast++
        scene.traverse((o) => { wide = /** @type {any} */ (o).material?.uniforms?.uPart?.value.x ?? wide })
      }
      phone.draw([0, 3, 6].flatMap((behind) => bookAt(x + behind, false).map((b) => ({ ...b, position: new Vector3(x + behind, 0, -40 - behind) }))), { ...view, live, dusk: 0 })
      delete g.__STAGE_HOOKS.onRender
      return { cast, hasty: wide < 1 }
    }
    assert.deepEqual(shadows(0, false), { cast: 3, hasty: false })
    for (const x of [5, 10, 5]) assert.deepEqual(shadows(x), { cast: 3, hasty: true }, 'three books cast three shadows in a drag')
    assert.deepEqual(shadows(5, false), { cast: 3, hasty: false })

    phone.resize({ sharp: 0.42, samples: 0, clear: true })
    // On the low shelf (samples 0), analytical edge AA is active.
    phone.draw(bookAt(0, false), { ...view, live: false, dusk: 0 })
    assert.ok(lastSoftPad > 0, 'low-level shelf enables analytical edge AA')
    assert.equal(phone.videoState().solo, false)
    // While moving in the hand (alone + live + far > 0), keep the low buffer for smoothness and request a crisp frame once still.
    phone.draw(bookAt(0, true), { ...view, live: true, dusk: 1 })
    phone.draw(bookAt(2, true), { ...view, live: true, dusk: 1 })
    assert.equal(phone.videoState().solo, false, 'moving held volume stays on the fast low buffer')
    assert.equal(phone.light(), true, 'requests a crisp full-res frame once motion settles')
    assert.ok(lastSoftPad > 0, 'moving low-res hand frame keeps smooth analytical edges')
    // Once still in the hand, draw at full resolution with MSAA and disable soft-edge expansion.
    phone.draw(bookAt(2, true), { ...view, live: true, dusk: 1 })
    assert.equal(phone.videoState().solo, true, 'still held volume draws at full resolution with MSAA')
    assert.ok(phone.videoState().soloSamples > 0, 'still held volume uses MSAA')
    assert.equal(lastSoftPad, 0, 'crisp MSAA hand pass uses native hardware smoothing')
    assert.equal(phone.light(), false, 'no extra frame requested after crisp solo draw')
    // Returning to the shelf releases the solo buffer.
    phone.draw(bookAt(0, false), { ...view, live: false, dusk: 0 })
    assert.equal(phone.videoState().solo, false)
    assert.equal(phone.videoState().soloSamples, 0)

    // A shelf on a PC is drawn with the pixels of the level while it moves, and with all of them once it has stood still.
    card = 'Test GPU'
    const pc = await createStage(canvas, { light: () => false })
    assert.equal(pc.resize({ sharp: 0.62, samples: 2 }), true)
    assert.equal(pc.canRest(), true)
    let wide = 0
    let cases = 0
    const shelf = (/** @type {number} */ x, /** @type {boolean} */ rests, /** @type {any[] | undefined} */ turned = undefined) => {
      cases = 0
      g.__STAGE_HOOKS.onRender = (/** @type {import('three').Scene} */ scene) => scene.traverse((o) => {
        const m = /** @type {any} */ (/** @type {import('three').Mesh} */ (o).material)
        if (m?.uniforms?.uSize) [wide, cases] = [m.uniforms.uSize.value.x, cases + 1]
      })
      pc.draw(moved(x), { ...view, rests }, turned)
      delete g.__STAGE_HOOKS.onRender
      return { wide, solo: pc.videoState().solo }
    }
    shelf(0, false)
    assert.deepEqual(shelf(1, false), { wide: 794, solo: false }, 'it moves with the pixels of its level')
    assert.deepEqual(shelf(1, true, []), { wide: 1280, solo: true }, 'and stands still with all of them, drawn whole though no disc turned')
    assert.ok(cases > 0)
    assert.equal(pc.light(), false, 'nothing more is asked for')
    shelf(1, true, [])
    assert.equal(cases, 0, 'when only discs turn, only they are drawn again')
    assert.deepEqual(shelf(2, false), { wide: 794, solo: false }, 'it moves again as before')
    assert.equal(pc.videoState().soloSamples, 0, 'and gives back what the still picture took')
    pc.resize({ sharp: 1, samples: 8 })
    assert.equal(pc.canRest(), false, 'at a fine level there is nothing to gain')
    // A telephone's shelf too: once it has stood still it is drawn with all of them, and that picture is let go as it moves.
    phone.resize({ sharp: 0.42, samples: 0, clear: true })
    const onPhone = (/** @type {number} */ x, /** @type {boolean} */ rests) => {
      phone.draw(moved(x), { ...view, rests })
      return [phone.videoState().solo, phone.videoState().soloSamples > 0]
    }
    onPhone(0, false)
    assert.deepEqual(onPhone(1, false), [false, false], 'it moves with the pixels of its level')
    assert.deepEqual(onPhone(1, true), [true, true], 'a phone’s shelf stands still with all of them')
    assert.deepEqual(onPhone(2, false), [false, false], 'and gives back what that picture took')

    // Without a card Chrome never gives back what a canvas took before it changed its size: from the first volume in the hand on, it keeps one.
    for (const [name, sizes] of /** @type {const} */ ([['Test GPU', 3], ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', 1]])) {
      card = name
      const weak = await createStage(canvas, { light: () => true })
      weak.resize({ sharp: 0.42, samples: 0, clear: true })
      const toHand = () => { for (let i = 0; i < 2; i++) weak.draw(bookAt(2, true), { ...view, live: true, dusk: 1 }) }
      const back = () => weak.draw(bookAt(0, false), { ...view, live: false, dusk: 0 })
      toHand()
      assert.equal(weak.videoState().solo, true, `${name}: the volume in the hand is as sharp`)
      const scales = new Set()
      g.__STAGE_HOOKS.onScale = (/** @type {number} */ shows) => scales.add(shows)
      back()
      toHand()
      weak.resize({ sharp: 0.5, samples: 0, clear: true })
      back()
      delete g.__STAGE_HOOKS.onScale
      assert.ok(scales.size <= sizes, `${name}: the canvas had ${scales.size} sizes`)
      if (sizes > 1) assert.ok(scales.size > 1, 'with a card the page stretches the picture of the shelf')
      // Under the reader nobody sees it for minutes: what it is drawn on is not kept, and is as it was once it is seen again.
      const [was, level] = [[canvas.width, canvas.height], { sharp: 0.5, samples: 2, clear: true }]
      weak.resize(level)
      const wide = made
      assert.ok(wide > 1)
      weak.unseen()
      assert.equal(made, 1, `${name}: the buffers stay under the reader`)
      assert.deepEqual([canvas.width, canvas.height], sizes > 1 ? [1, 1] : was)
      weak.resize(level)
      assert.equal(made, wide, 'the same level makes them again')
      assert.ok(canvas.width > 1)
    }

    // A PowerVR may draw the cases red in the light format: it gets the wide one, unless it cannot draw into it. Every other card, and one that hides its name, get the light one.
    for (const [name, can, own] of /** @type {const} */ ([['PowerVR Rogue GE8320', true, RGBA16F], ['PowerVR Rogue GE8320', false, R11F_G11F_B10F], ['Adreno (TM) 610', true, R11F_G11F_B10F], [null, true, R11F_G11F_B10F]])) {
      card = /** @type {string} */ (name)
      drawsWide = can
      const made = await Promise.all([true, false].map((light) => createStage(newCanvas(), { light: () => light })))
      drawsWide = true
      const [low, high] = made.map((stage) => {
        formats.clear()
        stage.resize({ sharp: 1, samples: 4 })
        return [...formats].sort()
      })
      assert.deepEqual(low, [own], `${name}, light`)
      assert.deepEqual(high, [...new Set([RGBA16F, own])].sort(), `${name}, at rest and moving`)
    }
  } finally {
    hooks.deregister()
    g.window = savedWindow
    delete g.__STAGE_HOOKS
  }
})
