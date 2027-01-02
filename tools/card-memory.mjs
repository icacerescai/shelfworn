// How much of the graphics card a page has asked for, counted by the page's own orders and not by Android: every texture,
// every buffer and every canvas drawn with WebGL, by its size and its format. What the driver adds of its own is not in it,
// so it is less than a telephone says, and it is the same on every machine.

/** Runs in the page, before anything of it: leaves `cardHolds()`, in bytes. */
export function countCard() {
  const gl2 = WebGL2RenderingContext.prototype
  const w = /** @type {any} */ (window)
  /** Bytes of a pixel, by format. @type {Record<number, number>} */
  const BYTES = { 0x8229: 1, 0x822b: 2, 0x8d62: 2, 0x8058: 4, 0x8c43: 4, 0x1908: 4, 0x1907: 4, 0x8051: 4, 0x8c3a: 4, 0x822f: 4, 0x881a: 8, 0x81a5: 2, 0x81a6: 4, 0x88f0: 4, 0x8cac: 4 }
  const BOUND = /** @type {Record<number, number>} */ ({ 0x0de1: 0x8069, 0x8513: 0x8514, 0x8c1a: 0x8c1d, 0x806f: 0x806a })
  /** @typedef {{ kind: 'texture' | 'buffer' | 'shape', says: string, bytes: number }} Held */
  /** @type {Map<WebGLRenderingContextBase, Map<object, Held>>} */
  const all = new Map()
  const of = (/** @type {any} */ gl) => all.get(gl) ?? /** @type {Map<object, Held>} */ (all.set(gl, new Map()).get(gl))
  const size = (/** @type {number} */ format) => BYTES[format] ?? 4
  const wrap = (/** @type {string} */ name, /** @type {(gl: any, how: any[]) => void} */ then) => {
    const real = /** @type {any} */ (gl2)[name]
    ;/** @type {any} */ (gl2)[name] = function (/** @type {any[]} */ ...how) {
      const said = real.apply(this, how)
      then(this, how)
      return said
    }
  }
  const textureOn = (/** @type {any} */ gl, /** @type {number} */ target) => gl.getParameter(BOUND[target >= 0x8515 && target <= 0x851a ? 0x8513 : target])
  const levels = (/** @type {number} */ bytes, /** @type {number} */ many) => Array.from({ length: many }, (_, i) => bytes / 4 ** i).reduce((a, b) => a + b, 0)
  const keep = (/** @type {any} */ gl, /** @type {object | null} */ thing, /** @type {Held} */ held) => void (thing && of(gl).set(thing, held))
  wrap('texStorage2D', (gl, [target, many, format, x, y]) => keep(gl, textureOn(gl, target), { kind: 'texture', says: `${x}x${y}`, bytes: levels(x * y * size(format), many) * (target === 0x8513 ? 6 : 1) }))
  wrap('texStorage3D', (gl, [target, many, format, x, y, z]) => keep(gl, textureOn(gl, target), { kind: 'texture', says: `${x}x${y}x${z}`, bytes: levels(x * y * size(format), many) * z }))
  wrap('texImage2D', (gl, how) => {
    const [target, level, format] = how
    const [x, y] = how.length > 6 ? [how[3], how[4]] : [how[5]?.width ?? 0, how[5]?.height ?? 0]
    if (!level && target < 0x8515) keep(gl, textureOn(gl, target), { kind: 'texture', says: `${x}x${y}`, bytes: x * y * size(format) })
  })
  const drawnOn = (/** @type {any} */ gl, /** @type {number} */ samples, /** @type {number} */ format, /** @type {number} */ x, /** @type {number} */ y) =>
    keep(gl, gl.getParameter(0x8ca7), { kind: 'buffer', says: `${x}x${y} by ${samples}`, bytes: x * y * size(format) * Math.max(1, samples) })
  wrap('renderbufferStorage', (gl, [, format, x, y]) => drawnOn(gl, 1, format, x, y))
  wrap('renderbufferStorageMultisample', (gl, [, samples, format, x, y]) => drawnOn(gl, samples, format, x, y))
  wrap('bufferData', (gl, [target, what]) => keep(gl, gl.getParameter(target === 0x8893 ? 0x8895 : target === 0x8892 ? 0x8894 : 0x8a28), { kind: 'shape', says: 'shapes', bytes: typeof what === 'number' ? what : what?.byteLength ?? 0 }))
  for (const name of ['deleteTexture', 'deleteRenderbuffer', 'deleteBuffer']) wrap(name, (gl, [thing]) => void (thing && of(gl).delete(thing)))
  w.cardHolds = () => {
    const sums = { texture: 0, buffer: 0, shape: 0, canvas: 0 }
    /** @type {Map<string, { many: number, bytes: number }>} */
    const most = new Map()
    const add = (/** @type {keyof typeof sums} */ kind, /** @type {string} */ says, /** @type {number} */ bytes) => {
      sums[kind] += bytes
      const one = most.get(`${kind} ${says}`) ?? { many: 0, bytes: 0 }
      most.set(`${kind} ${says}`, { many: one.many + 1, bytes: one.bytes + bytes })
    }
    for (const [gl, held] of all) {
      if (gl.isContextLost()) continue
      const { canvas } = gl
      // The picture that is on the screen. Others come and go beside it, and none is kept while nobody looks.
      add('canvas', `${canvas.width}x${canvas.height}`, canvas.width * canvas.height * 4)
      for (const { kind, says, bytes } of held.values()) add(kind, says, bytes)
    }
    return { ...sums, all: sums.texture + sums.buffer + sums.shape + sums.canvas, most: [...most].sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 12).map(([says, { many, bytes }]) => `${many} x ${says}: ${(bytes / 2 ** 20).toFixed(1)}`) }
  }
}

/** @param {number} bytes */
export const inMB = (bytes) => Math.round(bytes / 2 ** 20)
