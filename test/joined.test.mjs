// Many volumes drawn together (src/volume/joined.js): nothing of one may end up in another, and nothing that can be seen may be left out.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mesh, PerspectiveCamera, Texture } from 'three'
import { createComicGeometry, createMangaGeometry } from '../src/volume/geometry.js'
import { createJoined, joinedShaders, rowOf, seenOf } from '../src/volume/joined.js'
import { createCoverMaterial, createPaperMaterial } from '../src/volume/materials.js'
import { metricsOf } from '../src/volume/metrics.js'

const volume = { id: 'v', series: 'Slow Paper', number: 1, title: '', pages: 180, rtl: false, at: 0 }
const cover = (/** @type {Partial<Parameters<typeof createCoverMaterial>[0]>} */ how = {}) => createCoverMaterial({ map: new Texture(), ...how })
const shapes = createMangaGeometry(metricsOf(/** @type {any} */ (volume)))

test('each number has its own place in the table, and none is cut in two', () => {
  for (const { vertexShader, fragmentShader } of [cover(), createPaperMaterial({ map: new Texture(), block: [1, 1, 1] })]) {
    const { all, shown, place, texels } = rowOf(vertexShader, fragmentShader)
    const taken = new Set()
    for (const { name, size, at } of all) {
      assert.equal(at >> 2, (at + size - 1) >> 2, `${name} is in one four`)
      for (let i = 0; i < size; i++) {
        assert.ok(!taken.has(at + i), `${name} is where another is`)
        taken.add(at + i)
      }
      assert.ok(at + size <= place * 4)
      if (new RegExp(`uniform \\w+ ${name};`).test(fragmentShader)) assert.ok(at < shown * 4, `${name} reaches the second half`)
    }
    assert.equal(texels, place + 3)
  }
})

test('the joined shaders are the same ones, with each of their numbers and pictures found in the table', () => {
  const { vertexShader, fragmentShader } = cover()
  const joined = joinedShaders(vertexShader, fragmentShader)
  for (const [source, was] of [[joined.vertexShader, vertexShader], [joined.fragmentShader, fragmentShader]]) {
    const left = [...source.matchAll(/^\s*uniform (?:float|vec\d) (\w+);/gm)].map(([, name]) => name)
    assert.ok(left.every((name) => ['uNight', 'uFlex', 'uFlatten', 'uFlatness', 'uScreen', 'uSoftPad', 'uBow'].includes(name)), left.join())
    // What it does after its numbers are given is not touched.
    const last = was.slice(was.lastIndexOf('gl_')).trim()
    assert.ok(source.trim().endsWith(last))
  }
  assert.ok(!/texture2D\((uMap|uVolumeWearMap),/.test(joined.fragmentShader))
})

test('the words of a spine are read as finely among the others as alone', () => {
  const { vertexShader, fragmentShader } = cover({ rounded: true })
  assert.match(fragmentShader, /texture2D\(uMap, uvTex, uKeen\)/)
  const joined = joinedShaders(vertexShader, fragmentShader).fragmentShader
  assert.match(joined, /picked\(uMapIs, uvTex, dFdx\(uvTex\) \* exp2\(uKeen\), dFdy\(uvTex\) \* exp2\(uKeen\)\)/)
  assert.ok(!/uniform float uKeen/.test(joined))
})

test('only what looks away is left out: the cut at the other end of a cover, and at both of one at the height of the eye', () => {
  for (const shape of [shapes.spine, shapes.frontCover, createComicGeometry(metricsOf(/** @type {any} */ ({ ...volume, pages: 32 }))).spine]) {
    const { head, tail, none, high } = seenOf(shape)
    const all = Array.from(/** @type {import('three').BufferAttribute} */ (shape.index).array)
    const { position, normal } = shape.attributes
    const threes = (/** @type {number[]} */ list) => Array.from({ length: list.length / 3 }, (_, i) => list.slice(i * 3, i * 3 + 3).join())
    for (const [seen, looks] of /** @type {const} */ ([[head, -1], [tail, 1]])) {
      const kept = threes(seen)
      const gone = threes(all).filter((t) => !kept.includes(t))
      assert.ok(gone.length)
      for (const t of gone) for (const i of t.split(',').map(Number)) {
        assert.equal(normal.getY(i), looks, 'it looks straight up or down')
        assert.ok(Math.abs(position.getY(i)) >= high, 'and nobody under it is told that it is over it')
      }
      assert.deepEqual(kept, threes(all).filter((t) => kept.includes(t)), 'in the same order')
    }
    assert.equal(threes(all).length - threes(none).length, 2 * (threes(all).length - threes(head).length))
  }
})

/** A card that only says what it was given. */
function card() {
  /** @type {{ pieces: number, maps: number[], rows: number[] }[]} */
  const drawn = []
  const render = (/** @type {any} */ scene, /** @type {any} */ camera) => {
    for (const mesh of scene.children) {
      const { geometry, material: [material] } = mesh
      const who = geometry.attributes.aWho
      const rows = new Set()
      for (const group of geometry.groups) {
        mesh.onBeforeRender(null, scene, camera, geometry, material, group)
        for (let i = 0; i < group.count; i++) rows.add(who.getX(geometry.index.getX(group.start + i)))
      }
      drawn.push({ pieces: rows.size, maps: [...geometry.groups].map((g) => (mesh.onBeforeRender(null, scene, camera, geometry, material, g), material.uniforms.uMaps.value.length)), rows: [...rows] })
    }
  }
  return { drawn, renderer: /** @type {any} */ ({ render }) }
}
const camera = new PerspectiveCamera(30, 1.6, 1, 500)
camera.updateMatrixWorld()
/** @param {number} x @param {import('three').BufferGeometry} shape */
function standing(x, shape, material = cover()) {
  const mesh = new Mesh(shape, material)
  mesh.position.set(x, 0, -60)
  mesh.updateMatrixWorld()
  return mesh
}

test('each piece has a row of its own, one shape in two places too, and an order has no more pictures than it has room for', () => {
  const { renderer, drawn } = card()
  const joined = createJoined(() => 0)
  const twice = standing(-3, shapes.spine)
  const many = [...Array.from({ length: 40 }, (_, i) => standing(i / 10, shapes.frontCover)), twice, standing(3, shapes.spine, /** @type {any} */ (twice.material))]
  joined.draw(renderer, camera, (add) => many.forEach(add))
  assert.equal(drawn.reduce((sum, { pieces }) => sum + pieces, 0), 42)
  assert.ok(drawn.every(({ maps }) => maps.every((n) => n > 0 && n <= 14)))
  // What is out of the picture is not given to the card.
  drawn.length = 0
  joined.draw(renderer, camera, (add) => [standing(500, shapes.spine), twice].forEach(add))
  assert.equal(drawn[0].pieces, 1)
  joined.dispose()
})

test('more than ever before are all drawn, and those that are thrown away leave their room', () => {
  const { renderer, drawn } = card()
  const joined = createJoined(() => 0)
  for (const n of [3, 90, 4, 150]) {
    const some = Array.from({ length: n }, (_, i) => standing(i / 50, shapes.spine.clone()))
    drawn.length = 0
    joined.draw(renderer, camera, (add) => some.forEach(add))
    assert.equal(drawn.reduce((sum, { pieces }) => sum + pieces, 0), n)
    for (const { geometry } of some) geometry.dispose()
  }
  joined.dispose()
})
