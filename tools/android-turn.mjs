// Run inside either the Android WebView or tools/made-phone's page. Only count pictures
// during the swipe, not the inertia afterwards. Keep the instrumentation out of the app.
export function startTurn() {
  const w = /** @type {any} */ (window)
  const { stage, state } = w.cds
  const { renderer } = stage
  const gl = renderer.getContext()
  const zero = () => ({ blends: 0, renders: 0, copies: 0, uploads: 0, mips: 0, shadows: 0, lists: 0, extents: 0 })
  let counts = zero()
  const rows = /** @type {any[]} */ ([])
  const restore = /** @type {(() => void)[]} */ ([])
  /** @param {any} object @param {string} key @param {(...args: any[]) => void} count */
  function watch(object, key, count) {
    const was = object[key]
    object[key] = function (/** @type {any[]} */ ...args) {
      count(...args)
      return was.apply(this, args)
    }
    restore.push(() => { object[key] = was })
  }
  for (const key of ['texImage2D', 'texSubImage2D']) watch(gl, key, () => counts.uploads++)
  watch(gl, 'generateMipmap', () => counts.mips++)
  watch(gl, 'blitFramebuffer', () => counts.copies++)
  watch(stage, 'extent', () => counts.extents++)
  watch(renderer, 'render', () => counts.renders++)
  watch(renderer, 'renderBufferDirect', (_camera, _scene, _geometry, material) => {
    if (material.transparent) counts.blends++
    if (material.uniforms?.uList) counts.lists++
    if (material.uniforms?.uStep) counts.shadows++
  })
  const draw = stage.draw
  // While a button's glass changes the page draws all the time, whatever the case does: those pictures are the button's.
  let glass = w.cds.glass.changing()
  stage.draw = (/** @type {any[]} */ ...args) => {
    const buttons = glass
    glass = w.cds.glass.changing()
    const t = performance.now()
    draw(...args)
    const ms = performance.now() - t
    const { calls, triangles } = renderer.info.render
    if (renderer.domElement.classList.contains('dragging')) rows.push({ t, ms, calls, triangles, yaw: state.chosen.yaw, buttons: buttons || glass, ...counts })
    counts = zero()
  }
  w.finishTurn = () => {
    stage.draw = draw
    for (const undo of restore) undo()
    delete w.finishTurn
    const yaw = rows.map((r) => r.yaw)
    const own = rows.filter((r) => !r.buttons)
    Object.assign(state.chosen, { yaw: 0, pitch: 0, dyaw: 0, dpitch: 0, kept: null })
    w.cds.wake()
    const gaps = rows.slice(1).map((r, i) => r.t - rows[i].t).sort((a, b) => a - b)
    const mean = (/** @type {string} */ key) => +(rows.reduce((s, r) => s + r[key], 0) / rows.length).toFixed(2)
    return {
      frames: rows.length, poses: new Set(yaw).size,
      /** Pictures nobody but the case can have asked for, how many show it where it already was, and whether all have its tracks. */
      own: own.length, again: own.filter((r) => r.yaw === rows[rows.indexOf(r) - 1]?.yaw).length, printed: own.every((r) => r.lists === 1),
      rotation: Math.max(...yaw) - Math.min(...yaw),
      median: gaps[gaps.length >> 1], p90: gaps[Math.floor(gaps.length * 0.9)], stageMs: mean('ms'),
      calls: mean('calls'), triangles: mean('triangles'), ...Object.fromEntries(Object.keys(counts).map((k) => [k, mean(k)])),
      pixels: stage.size.toArray(), samples: stage.videoState().samples
    }
  }
}
