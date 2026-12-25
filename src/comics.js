// The comics and manga on the shelf: which there are, the covers they wear, and taking one out until it is the open book
// of the reader, and back to its place. It is only loaded when there are some, and it knows nothing of the discs.
import { Box3, Scene, Vector3 } from 'three'
import { fill } from './library.js'
import { openingsOf, openingWith, startOf } from './reader/book.js'
import { createKeep } from './reader/keep.js'
import { paperIn, TASTES } from './reader/light.js'
import { dressOf, frontOf } from './volume/dress.js'
import { halfExtentsOf, metricsOf } from './volume/metrics.js'
import { beginClose, beginOpen, createOpenState, evaluateOpenPose, readingTarget, stepOpen } from './volume/motion.js'
import { standing } from './volume/stand.js'
import { createVolumeObject } from './volume/volume.js'

/** @typedef {import('./art.js').Album} Album */
/** @typedef {import('./stage.js').Placed} Placed */
/** @typedef {import('./stage.js').Book} Book */
/** @typedef {import('./layouts.js').Mix} Mix */
/** @typedef {import('../server/library/comics/shelf.mjs').Shelved} Shelved */
/** @typedef {typeof import('./words.js').WORDS.en} Words */
/** What stands in the row for a volume: named as a disc is, so that it is sorted with them. @typedef {Album & { volume: Shelved }} Item */
/** The lens and the window it is seen through. @typedef {{ fov: number, aspect: number }} Eye */
/** @typedef {ReturnType<typeof createVolumeObject>} VolumeObject */
/** @typedef {{ object: VolumeObject, scene: Scene, box: Box3, open: Box3, rtl: boolean, paper: import('./volume/dress.js').Canvas, used: number }} Made `paper`: what it has inside while it is shut */
/**
 * One that is out of the row, or on its way. `at`: the page it opens at; `front`: it waits in front, shut, for what is not
 * known yet; `print`: the pages it is open at, for its paper.
 * @typedef {{ item: Item, slot: number, state: import('./volume/motion.js').OpenState, at: number, two: boolean, ready: boolean, asks: boolean, print: { before: HTMLCanvasElement | null, after: HTMLCanvasElement | null } }} Out
 */

/** A bound volume from so many pages on. */
const BOUND = 88
/** As in the reader: how much wider than tall a screen is to show two pages, and how much of its height they take. */
const [TWO, FILLS] = [1.12, 0.975]
/** @param {Shelved} volume @param {boolean | null} rtl @returns {import('./volume/metrics.js').Kind} */
export const kindOf = (volume, rtl) => (rtl || (rtl === null && volume.pages >= BOUND) ? 'manga' : volume.pages >= BOUND ? 'book' : 'comic')

/** Named for the row: by its series, and in it by its number. @param {Shelved} volume @returns {Item} */
export function itemOf(volume) {
  const { id, series, number, title } = volume
  return { id: `comic:${id}`, title: number === null ? title || series : `${series} ${number}`, artist: series, year: null, tracks: 0, hasCover: true, volume }
}

/** @param {Shelved} volume @param {number} n from 0 @returns {Promise<import('./reader/pages.js').Picture>} */
async function pageOf({ id }, n) {
  const answer = await fetch(`/api/comic/${id}/${n}`)
  if (!answer.ok) throw new Error(`page ${n}: ${answer.status}`)
  return { blob: await answer.blob(), width: 0, height: 0 }
}
const newWorker = () => new Worker('/src/reader/decode.js', { type: 'module' })

/**
 * @param {{
 *   stage: () => Pick<Awaited<ReturnType<typeof import('./stage.js').createStage>>, 'room' | 'prepare' | 'anisotropy' | 'size'>, handheld: boolean, wake: () => void, words: () => Words, language: () => 'en' | 'es', still: () => boolean,
 *   music: () => import('./reader/reader.js').Music | null, turned: () => void, covered: (on: boolean) => void, failed: (text: () => string) => void
 * }} page `stage`: it is only asked for once there is something to draw; `turned`: a series is read the other way from now on; `covered`: the reader covers the shelf, or no longer does
 */
export async function createComics({ stage, handheld, wake, words, language, still, music, turned, covered, failed }) {
  const keep = createKeep()
  /** Which way the person said that a series is read. @type {Map<string, boolean>} */
  const said = await keep.all('rtl:').catch(() => new Map())
  /** @type {Item[]} */
  let items = []
  const KEEP = handheld ? 26 : 80 // volumes that stay made, besides those in sight
  const WIDE = handheld ? 360 : 512 // pixels across a cover

  /** Which way it is read: what the person said of its series, or else what its file or its folder says; null when nobody knows. @param {Shelved} volume */
  const rtlOf = (volume) => said.get(volume.series) ?? volume.rtl ?? null

  // --- Covers ------------------------------------------------------------------------------------------------
  /** @type {Worker | null} */
  let worker = null
  let job = 0
  /** @type {Map<number, (done: import('./reader/decode.js').Done) => void>} */
  const asked = new Map()
  /** @param {Omit<import('./reader/decode.js').Job, 'job'>} what @returns {Promise<import('./reader/decode.js').Done>} */
  const decode = (what) => new Promise((done, wrong) => {
    if (!worker) {
      worker = newWorker()
      worker.onmessage = ({ data }) => {
        asked.get(data.job)?.(data)
        asked.delete(data.job)
      }
      worker.onerror = () => {
        for (const tell of asked.values()) tell({ job: 0, error: 'worker', width: 0, height: 0 })
        asked.clear()
      }
    }
    asked.set(++job, (/** @type {import('./reader/decode.js').Done} */ it) => (it.error ? wrong(new Error(it.error)) : done(it)))
    worker.postMessage({ job, ...what })
  })
  const none = { one: null, double: null, small: null, keep: false }

  /** The small cover: the one kept from another day, or made now and kept. @param {Shelved} volume @returns {Promise<ImageBitmap>} */
  async function coverOf({ id, mark }) {
    const kept = await keep.cover(id, mark).catch(() => null)
    if (kept) {
      const cover = await createImageBitmap(kept).catch(() => null)
      if (cover) return cover
    }
    const { small, file } = await decode({ ...none, blob: (await pageOf(/** @type {Shelved} */ ({ id }), 0)).blob, cover: 512 })
    made++
    if (file) void keep.keepCover(id, mark, file).catch(() => {})
    return /** @type {ImageBitmap} */ (small)
  }
  /** Covers made since the page began: for the checks. */
  let made = 0

  // --- The volumes, made as they come near ---------------------------------------------------------------------
  /** @type {Map<string, Made>} */
  const objects = new Map()
  /** Covers that have come, for their volumes to be made one with each picture. @type {Map<string, { cover: ImageBitmap, item: Item }>} */
  const waiting = new Map()
  /** @type {Set<string>} */
  const coming = new Set()
  /** Those whose cover cannot be seen: they keep the plain one. @type {Set<string>} */
  const blind = new Set()
  /** @type {Item[]} */
  let near = []
  /** Whether it was made for the other way. @param {Item} item */
  const isStale = (item) => objects.has(item.id) && objects.get(item.id)?.rtl !== Boolean(rtlOf(item.volume))
  /** @param {string} id @param {Made} it */
  function put(id, it) {
    drop(id)
    objects.set(id, it)
  }
  /** Makes one now, if it is not there or is not as it should be. @param {Item} item */
  async function fit(item) {
    if (objects.has(item.id) && !isStale(item)) return
    const cover = await coverOf(item.volume).catch(() => null)
    if (cover) put(item.id, make(item, cover))
    cover?.close()
    wake()
  }

  /** @param {Item} item @param {CanvasImageSource & { width: number, height: number }} cover @returns {Made} */
  function make({ volume }, cover) {
    const rtl = rtlOf(volume)
    const it = { ...volume, rtl: Boolean(rtl), at: 0, kind: kindOf(volume, rtl) }
    const size = metricsOf(it)
    const front = frontOf(cover, WIDE, size.height / size.width, it.rtl)
    const dress = dressOf(it, front, size, Math.round(WIDE * 1.4))
    const object = createVolumeObject(it, { room: stage().room, anisotropy: stage().anisotropy, frontCover: front, dress })
    const scene = new Scene()
    scene.matrixWorldAutoUpdate = false
    object.group.matrixAutoUpdate = false
    object.group.traverse((o) => { o.frustumCulled = false })
    scene.add(object.group)
    const [x, y, z] = halfExtentsOf(size)
    // Open, its cover is at the other side of the spine, and while it goes there, in front.
    return { object, scene, box: new Box3(new Vector3(-x, -y, -z), new Vector3(x, y, z)), open: new Box3(new Vector3(-3 * x, -y, -z), new Vector3(3 * x, y, z + 2 * x)), rtl: it.rtl, paper: dress.inside, used: performance.now() }
  }
  /** What stands in a volume's place until its cover comes. @type {Map<string, Made>} */
  const plain = new Map()
  /** @param {Shelved} volume */
  function plainFor(volume) {
    const rtl = rtlOf(volume)
    const kind = kindOf(volume, rtl)
    const key = `${kind} ${rtl}`
    const was = plain.get(key)
    if (was) return was
    const paper = Object.assign(document.createElement('canvas'), { width: 8, height: 12 })
    const g = /** @type {CanvasRenderingContext2D} */ (paper.getContext('2d'))
    g.fillStyle = 'rgb(116 110 104)'
    g.fillRect(0, 0, 8, 12)
    const it = make({ ...itemOf(volume), volume: { ...volume, id: key, series: '', number: null, title: '', rtl, pages: kind === 'comic' ? 32 : 190 } }, paper)
    plain.set(key, it)
    return it
  }
  /** @param {string} id */
  function drop(id) {
    objects.get(id)?.object.dispose()
    objects.delete(id)
  }
  /** Lets go of the ones seen longest ago. @param {ReadonlySet<string>} stay */
  function trim(stay, most = KEEP) {
    if (objects.size <= most) return
    for (const [id] of [...objects].sort((a, b) => a[1].used - b[1].used)) {
      if (objects.size <= most) return
      if (!stay.has(id) && !outs().some((o) => o.item.id === id)) drop(id)
    }
  }

  const AT_ONCE = handheld ? 2 : 4
  async function bring() {
    if (document.hidden || coming.size >= AT_ONCE) return
    const item = near.find((i) => (!objects.has(i.id) || isStale(i)) && !waiting.has(i.id) && !coming.has(i.id) && !blind.has(i.id))
    if (!item) return
    coming.add(item.id)
    void bring()
    try {
      const cover = await coverOf(item.volume)
      waiting.set(item.id, { cover, item })
      wake()
    } catch (error) {
      console.warn(String(error))
      blind.add(item.id)
    }
    coming.delete(item.id)
    void bring()
  }
  /** Makes one of those whose cover has come: all at once would hold the picture back. @returns {boolean} whether there are more */
  function makeOne() {
    for (const [id, { cover, item }] of waiting) {
      waiting.delete(id)
      const now = items.find((i) => i.id === id)
      if (now && now.volume.mark === item.volume.mark) put(id, make(now, cover))
      cover.close()
      break
    }
    return waiting.size > 0
  }

  /** The program they are drawn with is made before the first is seen. */
  let warm = false
  let warming = false
  function warmUp() {
    if (warming || !items.length) return
    warming = true
    const { scene } = plainFor(items[0].volume)
    void stage().prepare(scene).catch(() => {}).then(() => {
      warm = true
      wake()
    })
  }

  // --- Taking one out ------------------------------------------------------------------------------------------
  /** @type {Out | null} */
  let out = null
  /** Those going back to their places. @type {Out[]} */
  let back = []
  const outs = () => (out ? [out, ...back] : back)
  /** @type {ReturnType<typeof import('./reader/reader.js').openReader> | null} */
  let reader = null
  /** @type {Promise<typeof import('./reader/reader.js').openReader> | null} */
  let loaded = null
  /** The reader, and how it looks: asked for as the first volume is taken out. */
  const load = () => (loaded ??= Promise.all([
    import('./reader/reader.js'),
    new Promise((done, wrong) => {
      const sheet = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/src/reader/reader.css' })
      sheet.onload = done
      sheet.onerror = () => wrong(new Error('reader.css'))
      document.head.append(sheet)
    })
  ]).then(([{ openReader }]) => openReader).catch((error) => {
    loaded = null
    throw error
  }))
  /** @type {Eye} */
  let eye = { fov: 30, aspect: 1.6 }
  /** How deep in the picture the one that is out will be, or was: a coordinate, so less than 0. */
  let depth = -60

  /** Asks which way a series is read, over its volume. @param {Shelved} volume @returns {Promise<boolean | null>} null: it was not said */
  function askWay(volume) {
    const text = words()
    const dialog = document.createElement('dialog')
    dialog.className = 'comic-ask'
    const p = (/** @type {string} */ says, cls = '') => Object.assign(document.createElement('p'), { textContent: says, className: cls })
    return new Promise((done) => {
      /** @type {boolean | null} */
      let answer = null
      const one = (/** @type {boolean} */ rtl) => {
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'solid', textContent: rtl ? `← ${text.comics_rtl}` : `${text.comics_ltr} →` })
        b.addEventListener('click', () => {
          answer = rtl
          dialog.close()
        })
        return b
      }
      const row = Object.assign(document.createElement('div'), { className: 'ways' })
      row.append(one(true), one(false))
      dialog.append(p(fill(text.comics_asks, { series: volume.series })), row, p(text.comics_asks_once, 'small'))
      dialog.addEventListener('close', () => {
        dialog.remove()
        done(answer)
      })
      dialog.setAttribute('aria-label', fill(text.comics_asks, { series: volume.series }))
      document.body.append(dialog)
      dialog.showModal()
    })
  }

  /** From now on a series is read this way: its volumes are made again, with the spine at the other side. @param {string} series @param {boolean} rtl */
  function setWay(series, rtl) {
    if (said.get(series) === rtl) return
    said.set(series, rtl)
    void keep.put(`rtl:${series}`, rtl).catch(() => {})
    // The others are made again as they are seen.
    if (out && isStale(out.item)) void fit(out.item)
    turned()
  }

  /** A page as the volume wears it while it opens, in the light it will be read in. @param {Shelved} volume @param {number | null} n @param {number} light */
  async function paperOf(volume, n, light) {
    if (n === null) return null
    const tall = Math.min(1500, Math.round(innerHeight * Math.min(2, devicePixelRatio)))
    const { sharp } = await decode({ ...none, blob: (await pageOf(volume, n)).blob, one: [tall, tall], double: [tall, tall] })
    if (!sharp) return null
    const paper = Object.assign(document.createElement('canvas'), { width: sharp.width, height: sharp.height })
    const g = /** @type {CanvasRenderingContext2D} */ (paper.getContext('2d'))
    g.drawImage(sharp, 0, 0)
    g.globalCompositeOperation = 'multiply'
    g.fillStyle = `rgb(${paperIn(light).map((v) => Math.round(v * 255))})`
    g.fillRect(0, 0, paper.width, paper.height)
    sharp.close()
    return paper
  }
  /** What the volume shows of the pages it is open at. @param {Out} o */
  function wear(o) {
    const it = objects.get(o.item.id)
    if (!it) return
    it.object.setPage(o.print.after ?? it.paper)
    it.object.setInside(o.print.before ?? it.paper, Boolean(o.print.before))
  }

  /** @param {Item} item @param {number} slot its place in the row */
  async function take(item, slot) {
    if (out) return
    const { volume } = item
    const again = back.find((o) => o.slot === slot && o.item.id === item.id)
    back = back.filter((o) => o !== again)
    /** @type {Out} */
    const mine = again ?? { item, slot, state: createOpenState(false), at: 0, two: false, ready: false, asks: false, print: { before: null, after: null } }
    mine.ready = false
    out = mine
    document.body.classList.add('reading') // what is over the shelf is not over the volume
    beginOpen(mine.state)
    wake()
    const gone = () => out !== mine
    try {
      const reads = load()
      reads.catch(() => {})
      const place = await keep.get(`place:${volume.id}`).catch(() => 0)
      mine.at = startOf({ at: Number(place ?? 0), pages: volume.pages })
      if (rtlOf(volume) === null) {
        mine.asks = true
        const rtl = await askWay(volume)
        mine.asks = false
        if (gone()) return
        if (rtl === null) return putBack()
        setWay(volume.series, rtl)
      }
      // Before it opens: to the side it is read to, and with its own cover.
      await fit(item)
      if (gone()) return
      mine.two = innerWidth > innerHeight * TWO
      // At its cover there is nothing to open: the cover is the page.
      mine.state.covers = mine.at > 0 ? 1 : 0
      wake()
      if (mine.at > 0) {
        const all = openingsOf(volume.pages, { two: mine.two, from: mine.at })
        const { before, after } = all[openingWith(all, mine.at)]
        const { light } = await keep.get('tastes').catch(() => null) ?? TASTES
        const [b, a] = await Promise.all([paperOf(volume, before, light), paperOf(volume, after, light)]).catch(() => [null, null])
        if (gone()) return
        mine.print = { before: b, after: a }
        wear(mine)
      }
      await reads
      if (gone()) return
      mine.ready = true
      wake()
    } catch (error) {
      console.error(error)
      if (gone()) return
      failed(() => fill(words().comics_unopened, { title: item.title }))
      putBack()
    }
  }
  /** Back to its place, from wherever it is. */
  function putBack() {
    if (!out || reader) return
    document.body.classList.remove('reading')
    beginClose(out.state)
    back.push(out)
    out = null
    wake()
  }

  /** The reader takes over: it lies over the volume, open at the same page. @param {Out} o */
  async function read(o) {
    o.ready = false
    const { volume } = o.item
    const [openReader, tastes] = await Promise.all([load(), keep.get('tastes').catch(() => undefined)])
    if (out !== o || reader) return
    reader = openReader({
      into: document.body, worker: newWorker, language: language(), still, tastes, smalls: keep.smalls(volume.id), music: music(),
      volume: { ...volume, title: o.item.title, rtl: Boolean(rtlOf(volume)), at: o.at },
      picture: (_, n) => pageOf(volume, n),
      left: (at) => void keep.put(`place:${volume.id}`, at).catch(() => {}),
      turned: (rtl) => setWay(volume.series, rtl),
      tasted: (to) => void keep.put('tastes', to).catch(() => {}),
      closed: (last) => closed(o, last)
    })
    // Once it is over the shelf, nobody sees the shelf.
    const root = document.querySelector('.reader')
    const mine = reader
    const look = () => {
      if (reader !== mine) return
      if (root?.classList.contains('open')) setTimeout(() => reader === mine && covered(true), 220)
      else setTimeout(look, 60)
    }
    look()
  }
  /** The reader is closed: the volume has its last picture, is where the reader was, and goes back. @param {Out} o @param {import('./reader/reader.js').Last} last */
  function closed(o, { canvas, at, rtl, before, after }) {
    // Not with more pixels than the shelf is drawn with: on a telephone copying them all takes longer than the book does to shut.
    const k = Math.min(1, stage().size.x / canvas.width)
    const cut = (/** @type {import('./reader/reader.js').Rect | null} */ r) => {
      if (!r || r.width < 2 || r.height < 2) return null
      const paper = Object.assign(document.createElement('canvas'), { width: Math.round(r.width * k), height: Math.round(r.height * k) })
      paper.getContext('2d')?.drawImage(canvas, r.x, r.y, r.width, r.height, 0, 0, paper.width, paper.height)
      return paper
    }
    reader = null
    o.at = at
    o.two = before !== null || innerWidth > innerHeight * TWO
    o.print = { before: cut(before), after: cut(after) }
    if (objects.get(o.item.id)?.rtl !== rtl) drop(o.item.id) // turned a moment ago, and not made again yet
    const covers = at > 0 ? 1 : 0
    Object.assign(o.state, { covers, pull: 1, turn: 1, cover: covers, pullSpeed: 0, turnSpeed: 0, coverSpeed: 0, phase: 'open' })
    wear(o)
    out = o
    covered(false)
    putBack()
  }

  /** Moves them on. @param {number} dt @returns {boolean} whether something is on its way */
  function step(dt) {
    let moving = waiting.size > 0
    for (const o of outs()) {
      if (reader && o === out) continue
      if (still()) for (let i = 0; i < 400 && stepOpen(o.state, 0.05); i++); // at once
      else if (stepOpen(o.state, dt)) moving = true
    }
    const was = back.length
    back = back.filter((o) => {
      if (o.state.phase !== 'shelf') return true
      // Shut: what it was open at is let go.
      o.print = { before: null, after: null }
      wear(o)
      return false
    })
    if (back.length !== was) moving = true
    if (out?.ready && !reader && out.state.phase === 'open') void read(out)
    return moving
  }

  const [IN_FRONT, UP] = [new Vector3(0, 0.06, 1), new Vector3(0, 1, 0.45)]
  return {
    get items() { return items },
    /** @param {Shelved[]} shelf */
    set(shelf) {
      const was = new Map(items.map((i) => [i.id, i.volume.mark]))
      items = shelf.map(itemOf)
      const now = new Map(items.map((i) => [i.id, i.volume.mark]))
      for (const id of [...objects.keys()]) if (now.get(id) !== was.get(id) && !outs().some((o) => o.item.id === id)) drop(id)
      blind.clear()
    },
    /** Whether its spine is at the other side. @param {Item} item */
    rtl: (item) => rtlOf(item.volume) === true,
    /** What is in reach, the nearest first: it is made in that order. @param {Item[]} all */
    want(all) {
      near = all
      warmUp()
      if (makeOne()) wake()
      void bring()
      trim(new Set(all.map((i) => i.id)))
    },
    step,
    /** The window as it is seen now. @param {Eye} now */
    look: (now) => { eye = now },
    /** How far the shelf is from the eye, from 0 to 1, for the one that is out. */
    away: () => outs().reduce((most, { state }) => Math.max(most, Math.min(1, state.turn)), 0),
    /**
     * Where a volume is, and how it looks there. @param {Item} item @param {number} slot @param {{ position: Vector3, quaternion: import('three').Quaternion }} pose a case's, in that place @param {Mix} mix @param {number} focus @param {number} aside how far back the shelf is for the one that is out, in centimetres
     * @returns {Pick<Placed, 'position' | 'quaternion' | 'scale' | 'book' | 'focus'> | null}
     */
    place(item, slot, pose, mix, focus, aside) {
      if (!warm) return null
      const it = objects.get(item.id) ?? plainFor(item.volume)
      it.used = performance.now()
      const { object } = it
      const { metrics } = object
      const { scale: [w, h, d], up } = standing(metrics, mix)
      const position = pose.position.clone().add(new Vector3(0, up, 0).applyQuaternion(pose.quaternion))
      const o = outs().find((each) => each.slot === slot && each.item.id === item.id)
      if (!o) {
        position.z -= aside
        return { position, quaternion: pose.quaternion, scale: new Vector3(w, h, d), focus, book: bookOf(it, () => object.setOpen(0)) }
      }
      const single = !o.two || !o.state.covers
      // In front it is as wide as its pages are, and not as its kind usually is: they lie just where the reader has them.
      const page = o.print.after ?? o.print.before
      const wide = page ? Math.min(1.3, Math.max(0.75, metrics.height / metrics.width / (page.height / page.width))) : 1
      const [own, frame] = [{ ...metrics, width: metrics.width * wide }, { ...eye, singlePage: single, margin: o.two ? FILLS : 1 }]
      depth = readingTarget(own, frame).z
      const at = evaluateOpenPose(o.state, { position, quaternion: pose.quaternion }, own, frame, { pullAxis: mix.crate > 0.5 ? UP : IN_FRONT })
      const k = Math.min(1, Math.max(0, o.state.turn))
      const scale = new Vector3(w + (wide - w) * k, h + (1 - h) * k, d + (1 - d) * k)
      return { position: at.position, quaternion: at.quaternion, scale, focus: 0, book: bookOf(it, () => object.setOpen(at.coverAngle, at.coverFlex, at.flatness), true) }
    },
    depth: () => depth,
    isOut: (/** @type {number} */ slot) => outs().some((o) => o.slot === slot),
    take: (/** @type {Item} */ item, /** @type {number} */ slot) => void take(item, slot),
    /** What it is doing with a volume, if anything: then the shelf is not for the hand. @returns {false | 'moving' | 'asking' | 'reading'} */
    holds: () => (reader ? 'reading' : out?.asks ? 'asking' : out ? 'moving' : false),
    /** One step back. @returns {boolean} whether there was one */
    back() {
      if (reader) reader.back()
      else if (out) putBack()
      else return false
      return true
    },
    /** Lets go of what is far, once nobody has looked at the page for a while. @param {ReadonlySet<string>} stay */
    shed: (stay) => trim(stay, 0),
    /** For the checks. */
    state: () => ({
      volumes: items.length, made, objects: objects.size, coming: coming.size + waiting.size, warm, holds: reader ? 'reading' : out ? 'out' : false, going: back.length, reader: reader?.state() ?? null,
      ready: warm && near.every(({ id }) => objects.has(id) || blind.has(id)), out: out && { id: out.item.id, at: out.at, ...out.state }
    }),
    reader: () => reader
  }
  /** @param {Made} it @param {() => void} pose what it is like in this place: the same volume may be in more than one @param {boolean} [opens] @returns {Book} */
  function bookOf(it, pose, opens = false) {
    return {
      scene: it.scene, group: it.object.group, box: opens ? it.open : it.box, top: it.object.metrics.height / 2 - 6.2,
      setFocus(much) {
        pose()
        it.object.setFocus(much)
      }
    }
  }
}
/** @typedef {Awaited<ReturnType<typeof createComics>>} Comics */
