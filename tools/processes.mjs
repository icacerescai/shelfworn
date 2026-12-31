// What each process of a browser takes of the PC while a tool drives it. Only Windows is asked: elsewhere nothing is known.
import { spawn } from 'node:child_process'

/** Megabytes that each kind of process has for itself, five times a second, and the seconds of processor of all of them. @param {number} pid the browser's */
export function watchProcesses(pid) {
  // One that is ending no longer says what it was: it is not to be taken for the browser's own.
  /** @type {Record<string, number>} */
  let now = {}
  /** @type {Record<string, number>} */
  let peak = {}
  let cpu = 0
  if (process.platform !== 'win32') return { now: () => now, peak: () => peak, cpu: () => cpu, anew() {}, end() {} }
  const script = `while($true){ $all=Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ? { $_.ParentProcessId -eq ${pid} -or $_.ProcessId -eq ${pid} }; $t=0; foreach($p in $all){ $t+=$p.KernelModeTime+$p.UserModeTime; $k= if($p.ProcessId -eq ${pid}){'browser'} elseif($p.CommandLine -match '--type=([a-z-]+)'){ $Matches[1] } else {'leaving'}; "$k $([int]($p.PageFileUsage/1024))" }; "-- $t"; Start-Sleep -Milliseconds 200 }`
  const asks = spawn('powershell.exe', ['-NoProfile', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
  let [left, next] = ['', /** @type {Record<string, number>} */ ({})]
  asks.stdout.on('data', (some) => {
    const lines = (left + some).split(/\r?\n/)
    left = String(lines.pop())
    for (const line of lines) {
      const [kind, much] = line.split(' ')
      if (kind !== '--') {
        next[kind] = Math.max(next[kind] ?? 0, Number(much))
        continue
      }
      ;[now, next, cpu] = [next, {}, Number(much) / 1e7]
      for (const [kind, mb] of Object.entries(now)) peak[kind] = Math.max(peak[kind] ?? 0, mb)
    }
  })
  return {
    now: () => now, peak: () => peak, cpu: () => cpu,
    /** The peak from here on. */
    anew() { peak = { ...now } },
    end: () => void asks.kill()
  }
}

/**
 * Runs in the page, before anything else: counts what the page has on the graphics card, from what it asks for. In
 * `cardHas()`, megabytes of textures, of the buffers it draws in, of shapes and of drawings that are not in the page, and how many there are of each.
 */
export function countCard() {
  /** @type {Map<object, { mb: number, of: 'textures' | 'targets' | 'shapes', whole?: boolean }>} `whole`: its smaller sizes are counted already */
  const all = new Map()
  /** @type {WeakMap<object, { size: string, format: number }>} */
  const dimensions = new WeakMap()
  /** @type {WeakSet<object>} */
  const attached = new WeakSet()
  const P = /** @type {any} */ (WebGL2RenderingContext.prototype)
  /** Bytes of each pixel. @type {Record<number, number>} */
  const BYTES = { 0x8229: 1, 0x8d62: 2, 0x8056: 2, 0x8057: 2, 0x822b: 2, 0x822d: 2, 0x881a: 8, 0x8814: 16, 0x81a5: 2, 0x8cac: 4, 0x88f0: 4, 0x81a6: 4 }
  const mbOf = (/** @type {number} */ format, /** @type {number} */ pixels) => (pixels * (BYTES[format] ?? 4)) / 1e6
  /** @param {string} name @param {(gl: any, a: any[]) => void} note */
  const over = (name, note) => {
    const was = P[name]
    P[name] = function (/** @type {any[]} */ ...a) {
      note(this, a)
      return was.apply(this, a)
    }
  }
  const bound = (/** @type {any} */ gl, /** @type {number} */ target) => gl.getParameter(target === 0x0de1 ? gl.TEXTURE_BINDING_2D : target === 0x8c1a ? gl.TEXTURE_BINDING_2D_ARRAY : target === 0x806f ? gl.TEXTURE_BINDING_3D : gl.TEXTURE_BINDING_CUBE_MAP)
  /** @param {object | null} what @param {number} mb @param {'textures' | 'targets' | 'shapes'} of @param {boolean} [more] */
  const put = (what, mb, of, more) => void (what && all.set(what, { mb: mb + (more ? all.get(what)?.mb ?? 0 : 0), of }))
  over('texImage2D', (gl, a) => {
    const [target, level, format] = a
    const [w, h] = a.length > 6 ? [a[3], a[4]] : [a[5].width ?? 0, a[5].height ?? 0]
    put(bound(gl, target), mbOf(format, w * h), 'textures', level > 0 || target !== 0x0de1)
    const what = bound(gl, target)
    if (what && level === 0) dimensions.set(what, { size: `${w}x${h}`, format })
  })
  over('compressedTexImage2D', (gl, a) => put(bound(gl, a[0]), (a[6]?.byteLength ?? 0) / 1e6, 'textures', a[1] > 0))
  over('texStorage2D', (gl, [target, levels, format, w, h]) => {
    const what = bound(gl, target)
    put(what, mbOf(format, w * h) * (levels > 1 ? 4 / 3 : 1) * (target === 0x8513 ? 6 : 1), 'textures')
    if (what) {
      Object.assign(all.get(what) ?? {}, { whole: true })
      dimensions.set(what, { size: `${w}x${h}`, format })
    }
  })
  over('texStorage3D', (gl, [target, levels, format, w, h, d]) => {
    const what = bound(gl, target)
    put(what, mbOf(format, w * h * d) * (levels > 1 ? 4 / 3 : 1), 'textures')
    if (what) dimensions.set(what, { size: `${w}x${h}x${d}`, format })
  })
  over('framebufferTexture2D', (_gl, a) => { if (a[3]) attached.add(a[3]) })
  over('generateMipmap', (gl, [target]) => {
    const it = all.get(bound(gl, target))
    if (it && !it.whole) Object.assign(it, { mb: (it.mb * 4) / 3, whole: true })
  })
  over('renderbufferStorage', (gl, [, format, w, h]) => put(gl.getParameter(gl.RENDERBUFFER_BINDING), mbOf(format, w * h), 'targets'))
  over('renderbufferStorageMultisample', (gl, [, samples, format, w, h]) => put(gl.getParameter(gl.RENDERBUFFER_BINDING), mbOf(format, w * h * Math.max(1, samples)), 'targets'))
  over('bufferData', (gl, [target, data]) => put(gl.getParameter(target === 0x8893 ? gl.ELEMENT_ARRAY_BUFFER_BINDING : target === 0x8a11 ? gl.UNIFORM_BUFFER_BINDING : gl.ARRAY_BUFFER_BINDING), (typeof data === 'number' ? data : data?.byteLength ?? 0) / 1e6, 'shapes'))
  for (const name of ['deleteTexture', 'deleteRenderbuffer', 'deleteBuffer']) over(name, (_, [what]) => void all.delete(what))
  // The drawings the page makes by itself, which on most computers are on the card too.
  /** @type {WeakRef<HTMLCanvasElement>[]} */
  const drawings = []
  const own = document.createElement.bind(document)
  document.createElement = /** @type {any} */ ((/** @type {string} */ name, /** @type {any[]} */ ...more) => {
    const e = own(name, ...more)
    if (e instanceof HTMLCanvasElement) drawings.push(new WeakRef(e))
    return e
  })
  let pictures = 0
  const ask = requestAnimationFrame
  let drew = false
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) over(name, () => { drew = true })
  window.requestAnimationFrame = (then) => ask((t) => {
    drew = false
    then(t)
    if (drew) pictures++
  })
  Object.assign(window, {
    cardHas() {
      const has = { textures: 0, targets: 0, shapes: 0, drawings: 0, many: all.size, pictures }
      for (const c of drawings.map((r) => r.deref())) if (c && !c.isConnected) has.drawings += (c.width * c.height * 4) / 1e6
      for (const { mb, of } of all.values()) has[of] += mb
      return Object.fromEntries(Object.entries(has).map(([k, v]) => [k, Math.round(v)]))
    },
    /** Exact allocated disc textures and the dimensions of all other live textures. */
    cardDetails() {
      const { cds } = /** @type {any} */ (window)
      const own = new Set()
      for (const { skin } of cds.skins.values()) for (const t of [skin?.print, skin?.print2, skin?.front, skin?.label]) {
        if (t) own.add(cds.stage.renderer.properties.get(t).__webglTexture)
      }
      /** @type {Record<string, { count: number, mb: number }>} */
      const groups = {}
      for (const [key, item] of all) {
        const label = item.of !== 'textures' ? item.of : own.has(key) ? 'disc prints' : attached.has(key) ? 'texture targets' : 'other textures'
        const dimension = dimensions.get(key)
        const name = `${label} ${dimension?.size ?? '?'} ${dimension?.format.toString(16) ?? '?'}`
        const group = groups[name] ??= { count: 0, mb: 0 }
        group.count++
        group.mb += item.mb
      }
      return Object.fromEntries(Object.entries(groups).map(([key, value]) => [key, { count: value.count, mb: +value.mb.toFixed(2) }]))
    },
    /** The largest, for whoever wants to know what it is. */
    cardLargest: () => [...all].sort((a, b) => b[1].mb - a[1].mb).slice(0, 20).map(([, { mb, of }]) => `${of} ${mb.toFixed(1)}`)
  })
}
