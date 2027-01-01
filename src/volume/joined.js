// Many things of a shelf drawn together. What each one has of its own, its shape and some twenty numbers, was sent to the card
// anew for each of its pieces, and on graphics without a card of their own that was most of what a full shelf took. Here the
// shapes of all lie in one buffer and their numbers in one table, each sent once a picture, and an order draws as many of them
// as it has room for their pictures. The shaders are those of materials.js and shaders.js, word for word: they find in the
// table what they had as uniforms.
import { BufferGeometry, DataTexture, DynamicDrawUsage, FloatType, Frustum, InterleavedBuffer, InterleavedBufferAttribute, Matrix4, Mesh, NearestFilter, RGBAFormat, Scene, ShaderMaterial, Sphere, Uint32BufferAttribute, Vector3, Vector4 } from 'three'

/**
 * @typedef {{ name: string, type: string, size: number, at: number }} Held a number, or up to four, and where it is in a row of the table
 * @typedef {{ all: Held[], shown: number, place: number, texels: number }} Row `shown`: how many fours of it the second half of the shader has; `place`: where the piece's place begins
 * @typedef {{ shape: BufferGeometry, id: number, maps: (import('three').Texture | null)[], slot: number, z: number, end: End }} Piece
 * @typedef {{
 *   mesh: Mesh, other: Kind | null, fits: (uniforms: ShaderMaterial['uniforms']) => boolean, add: (one: Mesh, z: number, eye: Vector3) => boolean,
 *   begin: () => void, grow: (corners: number, turns: number, n: number) => void, ready: () => void, end: () => void, dispose: () => void
 * }} Kind what is drawn with one shader; `other`: those of its shader that are drawn apart
 */

const SIZES = /** @type {Record<string, number>} */ ({ float: 1, vec2: 2, vec3: 3, vec4: 4 })
/** The same for all that stand shut side by side: they stay uniforms. Those that have others are drawn apart. */
const OF_ALL = ['uNight', 'uFlex', 'uFlatten', 'uFlatness', 'uScreen', 'uSoftPad', 'uBow', 'uClose']
/** The pictures each has of its own, and how many an order has room for: with more, choosing among them takes longer than the orders it saves. */
const PICKED = ['uMap', 'uVolumeWearMap', 'uLabel']
const ROOM = 14
const NUMBER = /^[ \t]*uniform (float|vec[234]) (\w+);/gm
const MAIN = 'void main() {'

/** What a corner has, and how many numbers each: what three.js gives to all, what its shader asks for, and who it is of. @param {string} vertex @returns {[string, number][]} */
const cornerOf = (vertex) => [['position', 3], ['normal', 3], ['uv', 2], ...[...vertex.matchAll(/^attribute (float|vec[234]) (\w+);/gm)].map(([, type, name]) => /** @type {[string, number]} */ ([name, SIZES[type]])), ['aWho', 1]]
/** @param {string} fragment */
const pickedIn = (fragment) => PICKED.filter((name) => fragment.includes(`uniform sampler2D ${name};`))
/** Which picture of the order is a piece's. @param {string} name */
const which = (name) => `${name}Is`
/** What is done with the one asked for, found half by half: a card takes no number there that it has to work out. @param {(map: string) => string} what @param {number} [from] @param {number} [to] @returns {string} */
function choose(what, from = 0, to = ROOM) {
  const half = (from + to) >> 1
  return to - from === 1 ? `return ${what(`uMaps[${from}]`)};` : `if (k < ${half}.0 - 0.5) { ${choose(what, from, half)} } else { ${choose(what, half, to)} }`
}

/** A shader's numbers in rows of four, first those of its second half: only these go from one half to the other. @param {string} vertex @param {string} fragment @returns {Row} */
export function rowOf(vertex, fragment) {
  /** @type {Held[]} */
  const all = []
  const numbers = (/** @type {string} */ source) => [...source.matchAll(NUMBER)].map(([, type, name]) => ({ type, name }))
  let [texels, shown] = [0, 0]
  for (const found of [[...numbers(fragment), ...pickedIn(fragment).map((name) => ({ type: 'float', name: which(name) }))], numbers(vertex)]) {
    /** What is left in each four. @type {number[]} */
    const room = []
    const mine = found.filter(({ name }) => !OF_ALL.includes(name) && !all.some((a) => a.name === name)).map((one) => ({ ...one, size: SIZES[one.type] }))
    for (const one of mine.sort((a, b) => b.size - a.size)) {
      let i = room.findIndex((left) => left >= one.size)
      if (i < 0) i = room.push(4) - 1
      all.push({ ...one, at: (texels + i) * 4 + 4 - room[i] })
      room[i] -= one.size
    }
    texels += room.length
    shown ||= texels
  }
  return { all, shown, place: texels, texels: texels + 3 }
}

/** The same shaders, which read the table. @param {string} vertex @param {string} fragment */
export function joinedShaders(vertex, fragment) {
  const row = rowOf(vertex, fragment)
  const times = (/** @type {number} */ n, /** @type {(i: number) => string} */ line) => Array.from({ length: n }, (_, i) => line(i)).join('\n')
  /** What was a uniform is given its number before anything else. @param {string} source @param {(i: number) => string} from */
  const told = (source, from) => {
    const names = new Set([...[...source.matchAll(NUMBER)].map(([, , name]) => name), ...pickedIn(source).map(which)])
    const here = row.all.filter(({ name }) => names.has(name))
    return {
      names: here.map(({ type, name }) => `${type} ${name};`).join('\n'),
      set: here.map(({ name, size, at }) => `  ${name} = ${from(at >> 2)}.${'xyzw'.slice(at % 4, (at % 4) + size)};`).join('\n'),
      left: source.replace(NUMBER, (line, _, name) => (OF_ALL.includes(name) ? line : ''))
    }
  }
  const [v, f] = [told(vertex, (i) => `held${i}`), told(fragment, (i) => `vHeld${i}`)]
  const passed = times(row.shown, (i) => `flat varying vec4 vHeld${i};`)
  let drawn = f.left
  for (const name of pickedIn(fragment)) {
    drawn = drawn.replace(`uniform sampler2D ${name};`, `#define ${name}At(p) picked(${which(name)}, p, dFdx(p), dFdy(p))`)
      .replace(new RegExp(`texture2D\\(${name}, (\\w+), (\\w+)\\)`, 'g'), (_, at, keen) => `picked(${which(name)}, ${at}, dFdx(${at}) * exp2(${keen}), dFdy(${at}) * exp2(${keen}))`)
      .replaceAll(`texture2D(${name}, `, `${name}At(`).replaceAll(`textureSize(${name}, 0)`, `sized(${which(name)})`)
  }
  return {
    row,
    vertexShader: `uniform highp sampler2D uHeld;
attribute float aWho;
${passed}
${v.names}
mat4 whole;
#define modelMatrix whole
${v.left.replace(MAIN, () => `${MAIN}
  int who = int(aWho + 0.5);
${times(row.texels, (i) => `  vec4 held${i} = texelFetch(uHeld, ivec2(${i}, who), 0);`)}
${times(row.shown, (i) => `  vHeld${i} = held${i};`)}
  whole = transpose(mat4(held${row.place}, held${row.place + 1}, held${row.place + 2}, vec4(0.0, 0.0, 0.0, 1.0)));
${v.set}`)}`,
    fragmentShader: `precision highp float;
${passed}
${f.names}
uniform sampler2D uMaps[${ROOM}];
// Its slopes are given: inside a choice the card cannot tell them.
vec4 picked(float k, vec2 at, vec2 dx, vec2 dy) { ${choose((map) => `textureGrad(${map}, at, dx, dy)`)} }
ivec2 sized(float k) { ${choose((map) => `textureSize(${map}, 0)`)} }
${drawn.replace(MAIN, () => `${MAIN}\n${f.set}`)}`
  }
}

/** How many corners its triangles have: one that is bent is of loose ones. @param {BufferGeometry} shape */
const turnsOf = ({ index, attributes }) => index?.count ?? attributes.position.count
/** @typedef {'head' | 'tail' | 'none'} End the one that is seen of a piece */
/** @type {WeakMap<BufferGeometry, Record<End, number[]> & { high: number }>} */
const known = new WeakMap()
/**
 * The triangles of a shape, in its own order, without those that look away: the card cut at its head is only seen from over it,
 * and at its tail from under it, and they are many of its corners. `high`: how far from its middle the nearest of both is. @param {BufferGeometry} shape
 */
export function seenOf(shape) {
  let all = known.get(shape)
  if (all) return all
  known.set(shape, (all = { head: [], tail: [], none: [], high: Infinity }))
  const { index, attributes: { position, aBend } } = shape
  for (let i = 0; i < turnsOf(shape); i += 3) {
    const three = [i, i + 1, i + 2].map((k) => (index ? index.getX(k) : k))
    const cut = aBend && three.every((k) => aBend.getX(k) > 1.5 && aBend.getX(k) < 3.5)
    const at = cut ? three.map((k) => Math.sign(position.getY(k))) : []
    if (cut) all.high = Math.min(all.high, ...three.map((k) => Math.abs(position.getY(k))))
    if (!at.length || at.some((y) => y !== -1)) all.head.push(...three)
    if (!at.length || at.some((y) => y !== 1)) all.tail.push(...three)
    if (!at.length || at.some((y) => y !== at[0])) all.none.push(...three)
  }
  return all
}

const STRAIGHT = new Vector4()
/** What a number is for the card: how it would bend is nothing to one that does not. @param {string} name @param {any} value */
const meant = (name, value) => (name === 'uBow' && !value.x ? STRAIGHT : value)
const alike = (/** @type {any} */ a, /** @type {any} */ b) => a === b || Boolean(a?.equals && b && a.equals(b))

/** @param {ShaderMaterial} like @param {number} order @returns {Kind} */
function createKind(like, order) {
  const { row, vertexShader, fragmentShader } = joinedShaders(like.vertexShader, like.fragmentShader)
  const samplers = Object.keys(like.uniforms).filter((name) => new RegExp(`uniform sampler\\w+ ${name};`).test(like.fragmentShader))
  const own = samplers.filter((name) => PICKED.includes(name))
  const places = own.map((name) => /** @type {Held} */ (row.all.find((a) => a.name === which(name))).at)
  const numbered = row.all.filter(({ name }) => !own.some((map) => which(map) === name))
  const common = OF_ALL.filter((name) => name in like.uniforms)
  const corner = cornerOf(like.vertexShader)
  const wide = corner.reduce((sum, [, n]) => sum + n, 0)
  /** @type {ShaderMaterial['uniforms']} */
  const uniforms = { uHeld: { value: null }, uMaps: { value: [] } }
  for (const name of samplers) if (!own.includes(name)) uniforms[name] = like.uniforms[name]
  for (const name of common) uniforms[name] = { value: null }

  const { defines = {}, side, transparent, blending, depthWrite } = like
  const material = Object.assign(new ShaderMaterial({ vertexShader, fragmentShader, defines: { ...defines }, side, transparent, blending, depthWrite }), { uniforms })
  const mesh = Object.assign(new Mesh(new BufferGeometry(), [material]), { frustumCulled: false, matrixAutoUpdate: false, matrixWorldAutoUpdate: false, renderOrder: order })

  /** @type {Piece[]} */
  let pieces = []
  /** Where each shape is: more than once, if it is seen in more than one place. @type {Map<BufferGeometry, number[]>} */
  const held = new Map()
  /** @type {({ shape: BufferGeometry, seen: number } | null)[]} */
  let slots = []
  /** How many slots, and the corners and the triangles' corners each has room for. */
  let [many, corners, turns] = [0, 0, 0]
  let [now, from] = [0, 0]
  /** Whose triangles are in the buffers now, one after another. */
  let laid = ''
  /** @type {InterleavedBuffer} */
  let shapes
  let numbers = new Float32Array(0)

  const gone = (/** @type {{ target: BufferGeometry }} */ { target }) => {
    target.removeEventListener('dispose', gone)
    for (const slot of held.get(target) ?? []) slots[slot] = null
    held.delete(target)
  }
  function empty() {
    for (const shape of [...held.keys()]) gone({ target: shape })
    mesh.geometry.dispose()
    uniforms.uHeld.value?.dispose()
  }
  /** @param {number} slot @param {BufferGeometry} shape */
  function lay(slot, shape) {
    const before = slots[slot]
    if (before) {
      const left = /** @type {number[]} */ (held.get(before.shape)).filter((s) => s !== slot)
      if (left.length) held.set(before.shape, left)
      else gone({ target: before.shape })
    }
    const { array } = shapes
    const { count } = shape.attributes.position
    let at = slot * corners * wide
    for (const [name, size] of corner) {
      const given = shape.attributes[name]?.array
      for (let i = 0; i < count; i++) for (let k = 0; k < size; k++) array[at + i * wide + k] = name === 'aWho' ? slot : given ? given[i * size + k] : 0
      at += size
    }
    shapes.addUpdateRange(slot * corners * wide, count * wide)
    shapes.needsUpdate = true
    laid = ''
    slots[slot] = { shape, seen: now }
    const all = held.get(shape)
    if (all) return void all.push(slot)
    held.set(shape, [slot])
    shape.addEventListener('dispose', gone)
  }
  /** A slot with this shape that nobody has taken in this picture. @param {BufferGeometry} shape */
  function slotOf(shape) {
    for (const slot of held.get(shape) ?? []) {
      const one = /** @type {{ seen: number }} */ (slots[slot])
      if (one.seen === now) continue
      one.seen = now
      return slot
    }
    // The next that is free, or of one out of sight since before; and if there is none, of any that is not in this picture.
    for (const since of [now - 1, now]) for (let i = 0; i < many; i++) {
      const slot = (from + i) % many
      if ((slots[slot]?.seen ?? -1) >= since) continue
      from = slot + 1
      lay(slot, shape)
      return slot
    }
    return -1
  }

  return {
    mesh, other: null,
    begin() { now++ },
    /** Whether it has what is the same for all: what the first has. */
    fits(its) {
      if (pieces.length) return common.every((name) => alike(uniforms[name].value, meant(name, its[name].value)))
      for (const name of common) uniforms[name].value = meant(name, its[name].value)
      return true
    },
    add({ geometry: shape, material, matrixWorld, id }, z, eye) {
      const its = /** @type {ShaderMaterial} */ (material).uniforms
      const slot = shape.attributes.position.count > corners || turnsOf(shape) > turns ? -1 : slotOf(shape)
      if (slot < 0) return false
      const base = slot * row.texels * 4
      for (const { name, size, at } of numbered) {
        const value = its[name]?.value
        if (size === 1) numbers[base + at] = value ?? 0
        else if (Array.isArray(value)) for (let k = 0; k < size; k++) numbers[base + at + k] = value[k]
        else value?.toArray(numbers, base + at)
      }
      const { elements: m } = matrixWorld
      for (let i = 0; i < 12; i++) numbers[base + row.place * 4 + i] = m[(i >> 2) + (i % 4) * 4]
      const over = ((eye.x - m[12]) * m[4] + (eye.y - m[13]) * m[5] + (eye.z - m[14]) * m[6]) / (m[4] * m[4] + m[5] * m[5] + m[6] * m[6])
      const { high } = seenOf(shape)
      // The marks of one that is not worn are not looked at.
      pieces.push({ shape, id, maps: own.map((name) => (name === 'uVolumeWearMap' && !(its.uVolumeWear.value > 0) ? null : its[name].value)), slot, z, end: over > high ? 'head' : over < -high ? 'tail' : 'none' })
      return true
    },
    /** Room for so many, each of so much. */
    grow(c, t, n) {
      pieces = []
      empty()
      ;[many, corners, turns, from, laid] = [Math.max(many, Math.ceil(n * 1.6 / 16) * 16), Math.max(corners, c), Math.max(turns, t), 0, '']
      slots = Array.from({ length: many }, () => null)
      shapes = new InterleavedBuffer(new Float32Array(many * corners * wide), wide)
      const geometry = new BufferGeometry()
      let at = 0
      for (const [name, size] of corner) {
        geometry.setAttribute(name, new InterleavedBufferAttribute(shapes, size, at))
        at += size
      }
      geometry.setIndex(new Uint32BufferAttribute(new Uint32Array(many * turns), 1).setUsage(DynamicDrawUsage))
      geometry.boundingSphere = new Sphere()
      mesh.geometry = geometry
      numbers = new Float32Array(many * row.texels * 4)
      uniforms.uHeld.value = Object.assign(new DataTexture(numbers, row.texels, many, RGBAFormat, FloatType), { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false })
    },
    ready() {
      if (!pieces.length) return
      // As three.js would have them: the farthest first.
      pieces.sort((a, b) => b.z - a.z || a.id - b.id)
      /** The pictures of each order, and the first piece after it. @type {{ maps: import('three').Texture[], end: number }[]} */
      const orders = []
      pieces.forEach(({ maps, slot }, i) => {
        let order = orders[orders.length - 1]
        if (!order || order.maps.length + maps.filter((map) => map && !order.maps.includes(map)).length > ROOM) orders.push((order = { maps: [], end: 0 }))
        order.end = i + 1
        maps.forEach((map, k) => {
          if (map && !order.maps.includes(map)) order.maps.push(map)
          numbers[slot * row.texels * 4 + places[k]] = map ? order.maps.indexOf(map) : 0
        })
      })
      uniforms.uHeld.value.needsUpdate = true
      const inOrder = pieces.map(({ slot, end }) => slot + end).join()
      const index = /** @type {import('three').BufferAttribute} */ (mesh.geometry.index)
      let [i, piece] = [0, 0]
      mesh.geometry.groups = orders.map(({ end }) => {
        const start = i
        for (; piece < end; piece++) {
          const { shape, slot, end: seen } = pieces[piece]
          const list = seenOf(shape)[seen]
          if (inOrder !== laid) for (let k = 0; k < list.length; k++) index.array[i + k] = slot * corners + list[k]
          i += list.length
        }
        return { start, count: i - start, materialIndex: 0 }
      })
      if (inOrder !== laid) {
        index.clearUpdateRanges()
        index.addUpdateRange(0, i)
        index.needsUpdate = true
        laid = inOrder
      }
      mesh.onBeforeRender = (_r, _s, _c, geometry, _m, group) => {
        uniforms.uMaps.value = orders[geometry.groups.indexOf(/** @type {any} */ (group))].maps
        material.uniformsNeedUpdate = true
      }
    },
    /** Nothing of what goes is held here. */
    end() {
      pieces = []
      uniforms.uMaps.value = []
      mesh.onBeforeRender = () => {}
      mesh.geometry.groups = []
    },
    dispose() {
      empty()
      material.dispose()
    }
  }
}

/** @param {(mesh: Mesh) => number} orderOf which are drawn first */
export function createJoined(orderOf) {
  const scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  /** @type {Map<string, Kind>} */
  const kinds = new Map()
  /** @type {Kind[]} */
  const all = []
  /** A number for each shader: as short as it can be told. @type {Map<string, number>} */
  const shaders = new Map()
  const [frustum, looks, at, eye] = [new Frustum(), new Matrix4(), new Vector3(), new Vector3()]
  const kindOf = (/** @type {Mesh} */ mesh) => {
    const material = /** @type {ShaderMaterial} */ (mesh.material)
    let n = shaders.get(material.fragmentShader)
    if (n === undefined) shaders.set(material.fragmentShader, (n = shaders.size))
    // Those that are bent have many more corners, and few are at once: they have a buffer of their own.
    const key = `${n} ${Object.keys(material.defines ?? {}).sort().join(' ')}${mesh.geometry.index ? '' : ' bent'}`
    const made = () => {
      const kind = createKind(material, orderOf(mesh))
      all.push(kind)
      kind.begin()
      return kind
    }
    let kind = kinds.get(key)
    if (!kind) kinds.set(key, (kind = made()))
    while (!kind.fits(material.uniforms)) kind = kind.other ??= made()
    return kind
  }
  return {
    /** What draws the pieces of a scene, for its programs to be made before it is seen: made then, they hold the picture back. @param {Scene} of */
    ahead(of) {
      const meshes = /** @type {Set<Mesh>} */ (new Set())
      of.traverse((mesh) => { if (mesh instanceof Mesh && mesh.material instanceof ShaderMaterial) meshes.add(kindOf(mesh).mesh) })
      return Object.assign(new Scene(), { children: [...meshes] })
    },
    /** Draws them all. @param {import('three').WebGLRenderer} renderer @param {import('three').Camera} camera @param {(add: (mesh: Mesh) => void) => void} each gives the pieces, each as it is when it is given: it can be asked twice */
    draw(renderer, camera, each) {
      frustum.setFromProjectionMatrix(looks.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
      eye.setFromMatrixPosition(camera.matrixWorld)
      for (let again = true; again;) {
        /** @type {Map<Kind, { c: number, t: number, n: number, short: boolean }>} */
        const asked = new Map()
        for (const kind of all) kind.begin()
        each((mesh) => {
          if (!frustum.intersectsObject(mesh)) return
          const kind = kindOf(mesh)
          const shape = mesh.geometry
          const so = asked.get(kind) ?? { c: 0, t: 0, n: 0, short: false }
          asked.set(kind, so)
          Object.assign(so, { c: Math.max(so.c, shape.attributes.position.count), t: Math.max(so.t, turnsOf(shape)), n: so.n + 1 })
          if (!so.short) so.short = !kind.add(mesh, at.copy(/** @type {Sphere} */ (shape.boundingSphere).center).applyMatrix4(mesh.matrixWorld).applyMatrix4(looks).z, eye)
        })
        // Now and then, when more are seen than ever before.
        again = [...asked.values()].some(({ short }) => short)
        if (again) for (const [kind, { c, t, n, short }] of asked) short ? kind.grow(c, t, n) : kind.end()
      }
      for (const kind of all) kind.ready()
      scene.children = all.map(({ mesh }) => mesh).filter((mesh) => mesh.geometry.groups.length)
      renderer.render(scene, camera)
      for (const kind of all) kind.end()
    },
    dispose() {
      for (const kind of all.splice(0)) kind.dispose()
      kinds.clear()
    }
  }
}
