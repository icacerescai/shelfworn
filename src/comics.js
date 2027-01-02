// The comics and manga on the shelf: which there are, the covers they wear, taking one out to the hand, where it is turned
// and looked at shut, opening it until it is the open book of the reader, and back the same way. It is only loaded when there are some, and it knows nothing of the discs.
import { Box3, Scene, Vector3 } from 'three'
import { bookFileOf, bookPictureOf, openBookReader } from './book-open.js'
import { fill } from './library.js'
import { openingsOf, openingWith, startOf } from './reader/book.js'
import { quietOf } from './footing.js'
import { createKeep } from './reader/keep.js'
import { begunWays, frontIsLeft, FRONTS, sideFrom, wayOf } from './reading-side.js'
import { paperIn, TASTES } from './reader/light.js'
import { createOpener } from './reader/opener.js'
import { createPaper } from './reader/paper.js'
import { insideOf, isJacket, nameCover, outsideOf, shapeOf } from './volume/dress.js'
import { sheetIn } from './volume/geometry.js'
import { COMIC_BASE, effectivePages, GLUED_PAGES, halfExtentsOf, MANGA_BASE, metricsOf, thicknessOf } from './volume/metrics.js'
import { acrossOf, beginClose, beginOpen, beginShut, beginTake, createOpenState, evaluateOpenPose, HELD, holdCloser, holdingTarget, readingTarget, stepOpen, turnBy, turns } from './volume/motion.js'
import { coverFrom, isHard, stepBend, straight } from './volume/soft.js'
import { onShelf, spineOnShelf, standing, stepThickness } from './volume/stand.js'
import { createVolumeObject, makeTexture } from './volume/volume.js'
import { createWaits } from './waits.js'

/** @typedef {import('./art.js').Album} Album */
/** @typedef {import('./stage.js').Placed} Placed */
/** @typedef {import('./stage.js').Book} Book */
/** @typedef {import('./layouts.js').Mix} Mix */
/** @typedef {import('../server/library/comics/shelf.mjs').Shelved} Shelved */
/** @typedef {typeof import('./words.js').WORDS.en} Words */
/** What stands in the row for a volume: named as a disc is, so that it is sorted with them. @typedef {Album & { volume: Shelved }} Item */
/** The lens and the window it is seen through. @typedef {{ fov: number, aspect: number }} Eye */
/** @typedef {ReturnType<typeof createVolumeObject>} VolumeObject */
/** @typedef {{ object: VolumeObject, scene: Scene, shadow: Scene, box: Box3, open: Box3, rtl: boolean, left: boolean | null, hard: boolean, sent: { ok: boolean }, used: number, says: (pixels: number) => import('./volume/wear-worker.js').Again }} Made `says`: what its spine is drawn from again; `sent`: every texture reached the card while the page was visible */
/**
 * One that is out of the row, or on its way. `at`: the page it opens at; `held`: a hand is turning it now; `reads`: it was asked to open, each time another; `ready`: all
 * that the reader needs is there; `known`: the page it opens at and the print of its pages are on their way, or there; `near`: it wears the cover made for the hand;
 * `print`: the pages it is open at, for its paper; `fit`: of a book of text, where in the window its reader has them, by parts of it from the middle.
 * @typedef {{ item: Item, slot: number, state: import('./volume/motion.js').OpenState, at: number, two: boolean, held: boolean, reads: object | null, ready: boolean, asks: boolean, known: Promise<void> | null, near: 'no' | 'coming' | 'yes', print: { before: HTMLCanvasElement | null, after: HTMLCanvasElement | null }, fit: import('./volume/motion.js').Fit | null, gone: number, printed: boolean, shuts: boolean, lands: boolean, comes: (worn: boolean) => void, file: import('./book-open.js').BookFile | null, seen: boolean }} Out `gone`: how much less it is seen, as another comes to the hand; `printed`: of a book of text, that it has the words of its reader on; `shuts`, `lands`: it has been heard to shut, and to go back in; `file`: of a PDF, open while it is out; `seen`: its reader has a page to read
 */

/** All that one is made of, once it has been drawn. @typedef {{ item: Item, body: import('./volume/metrics.js').Volume & { rtl: boolean, hard: boolean }, outside: Outside, marks?: import('./worn.js').VolumeWearPixels }} Dressed */
/** @typedef {Record<'front' | 'spine' | 'back' | 'paper', import('./volume/dress.js').Picture> & { inks: import('./volume/wear-worker.js').Again[1] }} Outside */

const UNDER = 136 // pixels that the bar takes at the foot of a phone held upright, with what it keeps from the edge
/** A bound volume with a square glued spine from so many pages on. */
const BOUND = GLUED_PAGES
/** As in the reader: how much wider than tall a screen is to show two pages, and how much of its height they take. */
const [TWO, FILLS] = [1.12, 0.975]
/** Seconds in which one that goes back is no longer seen, when another comes: as a case. */
const GOES = 0.1
/** How much of a turn a hand's whole way across the window is, in radians: as a case's. */
const HAND = 3.4
/** A novel, and not a comic, whatever its file is. @param {Shelved} volume */
const isBook = (volume) => volume.kind === 'book' || Boolean(volume.book) || volume.mode === 'text'
/** @param {Shelved} volume @param {boolean | null} rtl @returns {import('./volume/metrics.js').Kind} */
export const kindOf = (volume, rtl) => {
  if (volume.book) return 'book'
  const pages = effectivePages({ ...volume, rtl })
  return rtl || (rtl === null && pages >= BOUND) ? 'manga' : pages >= BOUND ? 'book' : 'comic'
}

/** Named for the row: by its series, and in it by its number. @param {Shelved} volume @returns {Item} */
export function itemOf(volume) {
  const { id, series, number, title } = volume
  // A book goes by its title and by who wrote it; a comic by its series.
  const book = volume.kind === 'book'
  return { id: `comic:${id}`, title: book ? title || series : number === null ? title || series : `${series} ${number}`, artist: (book && volume.author) || series, year: null, tracks: 0, hasCover: true, volume }
}

/** @param {Shelved} volume @param {number} n from 0 @returns {Promise<import('./reader/pages.js').Picture>} */
const pageOf = (volume, n) => bookPictureOf(volume, n)
/** @param {() => void} act once the page has nothing better to do */
const idle = (act) => void ('requestIdleCallback' in globalThis ? requestIdleCallback(act, { timeout: 2000 }) : setTimeout(act, 100))
const newWorker = () => new Worker('/src/reader/decode.js', { type: 'module' })

/**
 * @param {{
 *   stage: () => Pick<Awaited<ReturnType<typeof import('./stage.js').createStage>>, 'room' | 'prepare' | 'upload' | 'anisotropy' | 'size'>, send: (texture: import('three').DataTexture) => Promise<void>, handheld: boolean, wake: () => void, words: () => Words, language: () => import('./words.js').Language, still: () => boolean,
 *   music: () => import('./reader/reader.js').Music | null, menu: () => void, moved: () => void, turned: () => void, covered: (on: boolean) => void, kept: () => number, failed: (text: () => string) => void, known?: () => void, leftAt?: (id: string) => void, beside?: (item: Item) => import('./reader/reader.js').Beside, heard?: () => number, bends?: boolean, titled?: (item: Item) => import('three').Texture | null
 * }} page `titled`: the words of its spine, for one on the shelf that has not its own yet; `bends`: covers of card do, or none does, to be compared; `stage`: it is only asked for once there is something to draw; `send`: gives a texture to the card a little with each picture; `moved`: one has come to the hand, or has left it; `turned`: a series is read the other way from now on; `covered`: the reader covers the shelf, or no longer does; `kept`: how many volumes may stay made besides those in reach; `leftAt`: a page of a volume, past its first, is where it is left; `heard`: how loud what the hand does on the shelf is, from 0 to 1
 */
export async function createComics({ stage, send, handheld, wake, words, language, still, music, menu, moved, turned, covered, kept, failed, known = () => {}, leftAt = () => {}, beside, heard = () => 1, bends: softness = true, titled = () => null }) {
  /** How those that are out bend now. @type {WeakMap<Out, import('./volume/soft.js').Bend>} */
  const bends = new WeakMap()
  const keep = createKeep()
  /** Which way the person said that a series is read. @type {Map<string, boolean>} */
  const said = await keep.all('rtl:').catch(() => new Map())
  /** The side wanted for what is neither chosen nor begun. */
  let side = sideFrom(await keep.get('side').catch(() => null))
  /** What the person said of the covers of a series. @type {Map<string, import('./volume/soft.js').Cover>} */
  const covers = await keep.all('binding:').catch(() => new Map())
  /** @type {Item[]} */
  let items = []
  const WIDE = handheld ? 360 : 512 // pixels across a cover
  const NEAR = handheld ? 960 : 1280 // and in the hand
  /** How tall a spine of the shelf is drawn at most, in pixels, and how much they are all together, from the middle out: with two rows each is less tall, and there are more. */
  const [TALLEST, ALL_TALL] = handheld ? [1400, 16800] : [2000, 80000]
  const TRIES = 3 // times that a cover is tried
  const CALM = 400 // milliseconds without the shelf moving until the rest is seen to
  const LATE = handheld ? 700 : 250 // milliseconds without its cover until its name stands in its place

  /** Which way it is read: what the person said of its series, or else the side wanted for new ones, or else what its file or its folder says; null when nobody knows. @param {Shelved} volume */
  const rtlOf = (volume) => wayOf(volume, said, side)
  /** Of each series with whole jackets, whether their front is the left half, as was seen by comparing them. @type {Map<string, boolean>} */
  const lefts = await keep.all('left:').catch(() => new Map())
  /** Whether the front of a whole jacket is its left half: as the person said it is read; or as was seen; or as it is read, and what nobody knows is as `kindOf` takes it. @param {Shelved} volume */
  const isLeft = (volume) => (side === 'auto' && !said.has(volume.series) ? lefts.get(volume.series) : null) ?? rtlOf(volume) ?? kindOf(volume, null) === 'manga'

  // --- Covers ------------------------------------------------------------------------------------------------
  // One alone is what a shelf of new comics waited for: each takes some 50 ms. Between all of them they hold as much as one did.
  const HANDS = handheld ? 1 : 3
  const openers = Array.from({ length: HANDS }, () => ({ busy: 0, opener: createOpener(newWorker, 24e6 / HANDS) }))
  /** @param {Omit<import('./reader/decode.js').Job, 'job'>} what @param {(done: import('./reader/decode.js').Done) => void} [first] */
  async function decode(what, first) {
    const one = openers.reduce((a, b) => (b.busy < a.busy ? b : a))
    one.busy++
    const it = await one.opener.open(what, first)
    one.busy--
    if (it.error) throw new Error(it.error)
    return it
  }
  const none = { one: null, double: null, small: null, keep: false }

  /** A volume and the file it is of. @param {Shelved} volume */
  const stampOf = ({ id, mark }) => `${id}:${mark}`
  /** Those whose covers are being made: whoever wants one too waits for it. @type {Map<string, Promise<unknown>>} */
  const making = new Map()
  /** The small cover: the one kept from another day, or made now and kept. @param {Shelved} volume @returns {Promise<ImageBitmap>} */
  async function coverOf(volume) {
    const { id, mark } = volume
    const stamp = stampOf(volume)
    await making.get(stamp)
    const kept = await keep.cover(id, mark).catch(() => null)
    if (kept) {
      const cover = await createImageBitmap(kept).catch(() => null)
      if (cover) return cover
    }
    /** @type {Promise<unknown>} */
    let keeping = Promise.resolve()
    const it = attempt(stamp, async () => {
      const { data } = await pageOf(volume, 0)
      return new Promise((/** @type {(cover: ImageBitmap) => void} */ done, failed) => {
        // Who waits for it has it before it is packed to be kept.
        const all = decode({ ...none, data, cover: 512 }, ({ small }) => {
          made++
          done(/** @type {ImageBitmap} */ (small))
        })
        all.catch(failed)
        keeping = all.then(({ file }) => file && keep.keepCover(id, mark, file)).catch(() => {})
      })
    })
    const end = it.catch(() => {}).then(() => keeping).then(() => void making.delete(stamp))
    making.set(stamp, end)
    return it
  }
  /** How many times each was begun and the app did not live to see it done. @type {Record<string, number>} */
  const begun = { ...await keep.get('begun').catch(() => null) }
  /**
   * Opens a picture that nobody has opened before. If the app is closed on it time and again, it is left alone from
   * then on: one file does not keep the others from being seen. @template T @param {string} stamp @param {() => Promise<T>} what
   */
  async function attempt(stamp, what) {
    const times = begun[stamp] ?? 0
    if (times >= TRIES) throw new Error(`the cover of ${stamp} closed the app ${times} times`)
    begun[stamp] = times + 1
    await keep.put('begun', begun).catch(() => {})
    try {
      return await what()
    } finally {
      delete begun[stamp]
      void keep.put('begun', begun).catch(() => {})
    }
  }
  /** Covers made since the page began: for the checks. */
  let made = 0

  // The marks are made off the page before the volume exists, so taking it out does not run the generator.
  /** @type {Worker | null} */
  let wearWorker = null
  let wearJob = 0
  /** @type {Map<number, { done: (made: any) => void, fail: (error: Error) => void }>} */
  const wearJobs = new Map()
  /** @param {Shelved} volume @returns {Promise<import('./worn.js').VolumeWearPixels>} */
  async function marksOf(volume) {
    const rtl = Boolean(rtlOf(volume))
    const kept = await keep.wear(volume.id, volume.mark, rtl).catch(() => null)
    if (kept) return kept
    const pixels = await marksMade(volume, rtl)
    // Before they go: the volume made of them takes them for its own.
    void keep.keepWear(volume.id, volume.mark, rtl, pixels).catch(() => {})
    return pixels
  }
  /** @param {Shelved} volume @param {boolean} rtl @returns {Promise<import('./worn.js').VolumeWearPixels>} */
  const marksMade = (volume, rtl) => madeApart({ id: volume.id, rtl })
  /** @param {object} what @param {Transferable[]} [given] @returns {Promise<any>} */
  function madeApart(what, given = []) {
    if (!wearWorker) {
      wearWorker = new Worker('/src/volume/wear-worker.js', { type: 'module' })
      wearWorker.onmessage = ({ data }) => {
        const waiting = wearJobs.get(data.job)
        wearJobs.delete(data.job)
        if (data.error) waiting?.fail(new Error(data.error))
        else waiting?.done(data.made)
      }
      wearWorker.onerror = () => {
        for (const job of wearJobs.values()) job.fail(new Error('volume wear worker'))
        wearJobs.clear()
        wearWorker?.terminate()
        wearWorker = null
      }
    }
    return new Promise((done, fail) => {
      const job = ++wearJob
      wearJobs.set(job, { done, fail })
      wearWorker?.postMessage({ job, ...what }, given)
    })
  }

  /** A failed worker must not hide a perfectly good cover. @param {Shelved} volume */
  async function safeMarks(volume) {
    try { return await marksOf(volume) } catch (error) {
      console.warn(String(error))
      return { data: new Uint8ClampedArray(4), width: 1, height: 1 }
    }
  }

  // --- The volumes, made as they come near ---------------------------------------------------------------------
  /** @type {Map<string, Made>} */
  const objects = new Map()
  /** Those that have been drawn, for their volumes to be made one with each picture. @type {Map<string, Dressed>} */
  const waiting = new Map()
  /** And those with only their name, that waits for them no longer than until their cover comes. @type {Map<string, Dressed>} */
  const names = new Map()
  /** @type {Set<string>} */
  const coming = new Set()
  /** Those whose cover cannot be seen: they keep the plain one. @type {Set<string>} */
  const blind = new Set()
  /** How many times each could not. @type {Map<string, number>} */
  const misses = new Map()
  /** @type {Item[]} */
  let near = []
  /** Those that come next, if it goes on the same way. @type {Item[]} */
  let ahead = []
  /** Whether the last picture had volumes in it. Only then is one made with each: behind a disc taken out, or with the music shown, nobody makes them, and there is nothing to draw for. */
  let shows = false
  /** What a volume is drawn from, besides the way it is read: another file, or kind, is another volume. @param {Item} item */
  const saysOf = ({ volume }) => `${volume.mark}:${volume.pages ?? ''}:${volume.kind ?? ''}`
  const isNear = (/** @type {Item} */ { id }) => near.some((i) => i.id === id) || ahead.some((i) => i.id === id)
  const boundAs = (/** @type {Shelved} */ volume) => coverFrom(covers.get(volume.series))
  /** Whether it is bound in boards. @param {Shelved} volume */
  const hardOf = (volume) => softness && isHard({ ...volume, kind: kindOf(volume, rtlOf(volume)), book: isBook(volume) }, boundAs(volume))
  /** What it is printed on. @param {Shelved} volume */
  /** Whether it was made for the other way, another cover or another page count. @param {Item} item */
  const isStale = (item) => {
    const made = objects.get(item.id)
    if (!made) return false
    const rtl = rtlOf(item.volume)
    return made.rtl !== Boolean(rtl) || (made.left !== null && made.left !== isLeft(item.volume)) || made.hard !== hardOf(item.volume) || made.object.metrics.pages !== effectivePages({ ...item.volume, rtl })
  }
  /** Displayed thickness (cm) settling smoothly per volume when a previously unknown page count arrives. @type {Map<string, { thickness: number, target: number }>} */
  const shown = new Map()
  let sized = 0
  /** The colour of each spine that was seen, as light: what stands there until it comes again has it. @type {Map<string, number[]>} */
  const tints = new Map(await keep.get('tints').catch(() => null) ?? [])
  let tintsTimer = 0
  function keepTints() {
    clearTimeout(tintsTimer)
    tintsTimer = window.setTimeout(() => void keep.put('tints', [...tints]).catch(() => {}), 3000)
  }
  /** Of one that nobody has seen yet, a quiet one, the same for its whole series. @param {Item} item */
  function tintFor({ id, volume }) {
    const known = tints.get(id)
    if (known) return known
    return quietOf(volume.series)
  }
  /** Target real thickness (cm) for one item. @param {Shelved} volume */
  const targetThickness = (volume) => {
    const rtl = rtlOf(volume)
    return thicknessOf({ ...volume, rtl: Boolean(rtl), kind: kindOf(volume, rtl), hard: hardOf(volume) })
  }
  /** @param {string} id @param {Made} it */
  function put(id, it) {
    drop(id)
    objects.set(id, it)
    if (!tints.has(id)) keepTints()
    tints.set(id, it.object.tintOf().map((v) => Math.round(v * 1000) / 1000))
  }
  /** Makes one now, if it is not there or is not as it should be. @param {Item} item */
  async function fit(item) {
    if (document.hidden) return
    if (objects.has(item.id) && !isStale(item)) return
    const dressed = await dressedOf(item).catch(() => null)
    if (dressed && !document.hidden) put(item.id, make(dressed))
    wake()
  }

  /** A volume as `src/volume/` wants it. @param {Shelved} volume @param {{ width: number, height: number }} cover */
  function bodyOf(volume, cover) {
    const rtl = rtlOf(volume)
    // A text book is known by its title: that is what its spine says.
    const series = volume.mode === 'text' ? volume.title || volume.series : volume.series
    return { ...volume, series, rtl: Boolean(rtl), at: 0, kind: kindOf(volume, rtl), shape: shapeOf(cover), ...(isJacket(cover) ? { left: isLeft(volume) } : {}), hard: hardOf(volume) }
  }
  /**
   * What it wears outside, drawn away from the page: a cover and a back as large as these hold back every picture they are drawn in.
   * @param {ReturnType<typeof bodyOf>} volume @param {number} across pixels @param {ImageBitmap | null} picture its cover, which is given away; without one it has its name @param {string} [title] @returns {Promise<Outside>}
   */
  const outsideMade = (volume, across, picture, title = '') => madeApart({ dress: { volume, size: spineOnShelf(metricsOf(volume)), across, picture, name: { series: volume.series, title } } }, picture ? [picture] : [])
  /** @param {Item} item @param {() => Promise<boolean>} [turn] its cover is there, and it waits to be drawn; or it is not to be @returns {Promise<Dressed | null>} */
  async function dressedOf(item, turn) {
    const { volume } = item
    const [cover, marks] = await Promise.all([coverOf(volume), safeMarks(volume)])
    if (turn && !await turn()) {
      cover.close()
      return null
    }
    const body = bodyOf(volume, cover)
    if (isJacket(cover)) void learnFront(volume.series)
    const outside = await outsideMade(body, WIDE, cover).catch(async (error) => {
      console.warn(String(error)) // without the worker it is drawn here
      const again = await coverOf(volume)
      const outside = outsideOf(body, again, spineOnShelf(metricsOf(body)), WIDE)
      again.close()
      return outside
    })
    return { item, body, outside, marks }
  }
  /** @type {WeakMap<Item, { of: string, words: { volume: ReturnType<typeof bodyOf>, size: ReturnType<typeof metricsOf>, of: string } }>} */
  const spines = new WeakMap()
  /** What is said on the spine of one, which needs no cover. @param {Item} item */
  function spineOf(item) {
    const { volume } = item
    const of = `${saysOf(item)}:${rtlOf(volume)}:${hardOf(volume)}`
    const was = spines.get(item)
    if (was?.of === of) return was.words
    const body = bodyOf(volume, { width: 2, height: 3 })
    const words = { volume: body, size: spineOnShelf(metricsOf(body)), of }
    spines.set(item, { of, words })
    return words
  }
  /** Series whose jackets are being compared, or could not be told: with more volumes they are compared again. @type {Map<string, number>} */
  const compared = new Map()
  /** Sees which half of a series' whole jackets is the front, by its other volumes. Their covers are made one by one, as for the shelf, and kept. @param {string} series */
  async function learnFront(series) {
    const theirs = items.map((i) => i.volume).filter((v) => v.series === series)
    if (lefts.has(series) || compared.get(series) === theirs.length) return
    compared.set(series, theirs.length)
    if (theirs.length <= FRONTS.least) return
    const few = new OffscreenCanvas(16, 24)
    const g = /** @type {OffscreenCanvasRenderingContext2D} */ (few.getContext('2d', { willReadFrequently: true }))
    g.imageSmoothingQuality = 'high'
    const seen = (/** @type {ImageBitmap} */ cover, x = 0, w = cover.width) => {
      g.drawImage(cover, x, 0, w, cover.height, 0, 0, 16, 24)
      return g.getImageData(0, 0, 16, 24).data.filter((_, i) => i % 4 < 3)
    }
    /** @type {Parameters<typeof frontIsLeft>} */
    const [jackets, fronts] = [[], []]
    for (const volume of theirs.sort((a, b) => (a.number ?? 0) - (b.number ?? 0))) {
      if (fronts.length === FRONTS.enough) break
      const cover = await coverOf(volume).catch(() => null) // one that cannot be opened says nothing
      if (!cover) continue
      const half = cover.width / 2
      if (!isJacket(cover)) fronts.push(seen(cover))
      else if (jackets.length < 3) jackets.push({ left: seen(cover, 0, half), right: seen(cover, half, half) })
      cover.close()
      await new Promise((done) => idle(() => done(null)))
    }
    const left = frontIsLeft(jackets, fronts)
    if (left === null) return
    lefts.set(series, left)
    void keep.put(`left:${series}`, left).catch(() => {})
    // Those already made with the other half are made again as they are seen, and the one in the hand now.
    const o = out
    if (o && !o.reads && isStale(o.item)) void fit(o.item).then(() => objects.get(o.item.id)?.object.setFine(true))
    wake()
  }
  /** The card has it: here it would take as much again, for as long as the volume is made. @param {import('three').DataTexture} texture */
  const letGo = ({ image: { width, height }, source }) => void (source.data = { data: null, width, height })
  /** @param {{ body: Dressed['body'], outside: Outside, marks?: Dressed['marks'] }} dressed @param {boolean} [fine] @returns {Made} */
  function make({ body: it, outside, marks }, fine = !handheld) {
    const size = metricsOf(it)
    const inside = insideOf(it, outside.paper)
    const sent = { ok: true }
    const upload = (/** @type {import('three').Texture} */ tex) => {
      if (!stage().upload(tex)) sent.ok = false
      else if ('isDataTexture' in tex) letGo(/** @type {import('three').DataTexture} */ (tex))
    }
    const object = createVolumeObject(it, { room: stage().room, anisotropy: stage().anisotropy, fine, screen: stage().size, wearPixels: marks, soft: softness ? { hard: it.hard } : null, share: stage(), frontCover: outside.front, dress: { ...inside, spine: outside.spine, back: outside.back, paper: outside.paper }, upload })
    const [scene, shadow] = [object.group, object.shadow].map((thing) => {
      const alone = new Scene()
      alone.matrixWorldAutoUpdate = false
      thing.matrixAutoUpdate = false
      thing.traverse((o) => { o.frustumCulled = false })
      return alone.add(thing)
    })
    const [x, y, z] = halfExtentsOf(size)
    // Open, its cover is at the other side of the spine, and while it goes there, in front.
    return { object, scene, shadow, box: new Box3(new Vector3(-x, -y, -z), new Vector3(x, y, z)), open: new Box3(new Vector3(-3 * x, -y, -z), new Vector3(3 * x, y, z + 2 * x)), rtl: it.rtl, left: it.left ?? null, hard: it.hard, sent, used: performance.now(), says: (pixels) => [it, outside.inks, spineOnShelf(size), pixels] }
  }
  /** What stands in a volume's place until its cover comes. @type {Map<string, Made>} */
  const plain = new Map()
  /** @param {Shelved} volume @param {boolean} [fine] */
  function plainFor(volume, fine) {
    const key = plainKey(volume, fine)
    const was = plain.get(key)
    if (was) return was
    const { body, paper } = plainBody(volume, key)
    const it = make({ body, outside: outsideOf(body, paper, spineOnShelf(metricsOf(body)), WIDE) }, fine)
    plain.set(key, it)
    return it
  }
  /** The same, drawn away from the page: for before one is needed. @param {Shelved} volume @param {boolean} [fine] */
  async function plainAhead(volume, fine) {
    const key = plainKey(volume, fine)
    if (!plain.has(key)) {
      const { body, paper } = plainBody(volume, key)
      const outside = await outsideMade(body, WIDE, await createImageBitmap(paper)).catch(() => null)
      if (outside && !plain.has(key)) plain.set(key, make({ body, outside }, fine))
    }
    return plainFor(volume, fine)
  }
  /** @param {Shelved} volume @param {boolean} [fine] */
  function plainKey(volume, fine) {
    const rtl = rtlOf(volume)
    return `${kindOf(volume, rtl)} ${rtl} ${fine}`
  }
  /** @param {Shelved} volume @param {string} key */
  function plainBody(volume, key) {
    const rtl = rtlOf(volume)
    const kind = kindOf(volume, rtl)
    const paper = Object.assign(document.createElement('canvas'), { width: 8, height: 12 })
    const g = /** @type {CanvasRenderingContext2D} */ (paper.getContext('2d'))
    g.fillStyle = 'rgb(116 110 104)'
    g.fillRect(0, 0, 8, 12)
    const body = bodyOf({ ...volume, id: key, series: '', number: null, title: '', rtl, pages: kind === 'comic' ? 32 : 190 }, paper)
    return { body, paper }
  }
  /** The ones with only their names, for as long as their covers cannot be seen, or are late. @type {Map<string, Made>} */
  const named = new Map()
  /** Since when a volume in the picture has been without its cover. @type {Map<string, number>} */
  const since = new Map()
  /** What stands in the place of a volume that has no cover: never without its name for long. @param {Item} item @param {boolean} shelf there the words of its spine come by themselves @returns {Made} */
  function standIn(item, shelf) {
    const was = named.get(item.id)
    if (was) return was
    const now = performance.now()
    if (!since.has(item.id)) since.set(item.id, now)
    if (!blind.has(item.id) && (shelf || now - /** @type {number} */ (since.get(item.id)) < LATE)) return plainFor(item.volume)
    if (!document.hidden && !names.has(item.id) && !naming.size && !drawing) void nameOf(item)
    return plainFor(item.volume)
  }
  /** Those whose names are being drawn. @type {Set<string>} */
  const naming = new Set()
  /** @param {Item} item */
  async function nameOf(item) {
    naming.add(item.id)
    const body = bodyOf(item.volume, { width: WIDE, height: Math.round(WIDE * 1.53) })
    const outside = await outsideMade(body, WIDE, null, item.title).catch(() => outsideOf(body, nameCover({ series: body.series, title: item.title }, WIDE), spineOnShelf(metricsOf(body)), WIDE))
    naming.delete(item.id)
    // Its cover may have come before its name was drawn.
    if (objects.has(item.id) || waiting.has(item.id) || !isNear(item)) return
    names.set(item.id, { item, body, outside })
    wake()
  }
  /** Those of the shelf whose spine is drawn again as large as it is seen there, and how tall, in pixels. @type {Map<string, { tall: number, bytes: number }>} */
  const keen = new Map()
  let keening = false
  /** What it wears among the others, without a finer spine. @param {string} id @param {readonly ('front' | 'spine' | 'back')[]} [parts] */
  function asOthers(id, parts) {
    keen.delete(id)
    objects.get(id)?.object.resetCover(parts)
  }
  /**
   * The spines nearest the middle get as many pixels as the screen has for them, one at a time, and give them back as they go away: what all of them wear is enough for the other views.
   * @param {number} dots how many pixels a centimetre of the shelf takes, and 0 away from it
   */
  async function sharpen(dots) {
    /** @param {number} tall centimetres */
    const highOf = (tall) => Math.min(TALLEST, dots * tall)
    const those = dots ? near.slice(0, Math.floor(ALL_TALL / highOf(onShelf({ kind: 'comic', height: 1, thickness: 1 }).tall))) : []
    for (const id of keen.keys()) if (!those.some((i) => i.id === id) && !outs().some((o) => o.item.id === id)) asOthers(id, ['spine'])
    if (keening || document.hidden || travels) return
    for (const item of those) {
      const it = objects.get(item.id)
      const { kind, height, width } = it?.object.metrics ?? {}
      if (!it || !kind || !height || !width || outs().some((o) => o.item === item)) continue
      const needs = highOf(onShelf({ kind, height, thickness: 1 }).tall)
      const tall = Math.ceil(needs / 100) * 100
      if (needs < 1.08 * Math.round((WIDE * height) / width) || keen.get(item.id)?.tall === tall) continue
      keening = true
      const drawn = await madeApart({ again: it.says(tall) }).catch(() => null)
      const spine = drawn && makeTexture(drawn, stage().anisotropy)
      if (spine) await send(spine)
      keening = false
      if (spine && objects.get(item.id) === it && asSpines && near.some((i) => i.id === item.id) && !document.hidden && !outs().some((o) => o.item === item)) {
        letGo(spine)
        it.object.setCover({ spine })
        keen.set(item.id, { tall, bytes: (drawn.width * drawn.height * 16) / 3 })
      } else {
        spine?.dispose()
        if (!drawn) keen.set(item.id, { tall, bytes: 0 }) // it is not asked for with each picture
      }
      return wake()
    }
  }
  /** @param {string} id */
  function drop(id) {
    keen.delete(id)
    for (const each of [objects, named]) {
      each.get(id)?.object.dispose()
      each.delete(id)
    }
    since.delete(id)
    names.delete(id)
  }
  /** Lets go of the ones seen longest ago. @param {ReadonlySet<string>} stay @param {number} most how many more than those */
  function trim(stay, most) {
    for (const id of named.keys()) if (!stay.has(id) && !outs().some((o) => o.item.id === id)) drop(id)
    for (const id of since.keys()) if (!stay.has(id)) since.delete(id)
    const others = [...objects].filter(([id]) => !stay.has(id) && !outs().some((o) => o.item.id === id))
    if (others.length <= most) return
    for (const [id] of others.sort((a, b) => b[1].used - a[1].used).slice(most)) drop(id)
  }

  const AT_ONCE = handheld ? 2 : 6
  let opening = 0
  /** On its way the shelf has its words, and there is time for the rest once it stops. */
  let travels = false
  let asSpines = false
  const AT_WORK = 2 // volumes given to the worker: the one that it draws, and the next
  let drawing = 0
  /** Those whose cover is open, until the worker has time for them. @type {Map<string, (draw: boolean) => void>} */
  const queue = new Map()
  /** Those in the picture go to the worker before those that were passed by, of which a few are kept for when they are come to again. */
  function drawNext() {
    while (drawing < AT_WORK && queue.size) {
      const id = [...near, ...ahead].find((i) => queue.has(i.id))?.id ?? /** @type {string} */ (queue.keys().next().value)
      const go = queue.get(id)
      queue.delete(id)
      drawing++
      go?.(true)
    }
    const passed = [...queue].filter(([id]) => !near.some((i) => i.id === id) && !ahead.some((i) => i.id === id))
    for (const [id, go] of passed.slice(0, Math.max(0, passed.length - AT_ONCE))) {
      queue.delete(id)
      go(false)
    }
  }
  async function bring() {
    if (document.hidden || opening >= (travels ? 1 : AT_ONCE)) return
    const item = [...near, ...ahead].find((i) => (!objects.has(i.id) || isStale(i)) && !waiting.has(i.id) && !coming.has(i.id) && !blind.has(i.id))
    if (!item) return
    coming.add(item.id)
    opening++
    let [open, drawn] = [false, false]
    const opened = () => {
      if (open) return
      open = true
      opening--
      void bring()
    }
    const turn = async () => {
      opened()
      drawn = await new Promise((/** @type {(draw: boolean) => void} */ go) => {
        queue.set(item.id, go)
        drawNext()
      })
      return drawn
    }
    void bring()
    try {
      const dressed = await dressedOf(item, turn)
      // One that was left behind is kept, for when it is come to again.
      if (dressed && near.length) {
        names.delete(item.id)
        waiting.set(item.id, dressed)
        wake()
      }
    } catch (error) {
      console.warn(String(error))
      blind.add(item.id)
      misses.set(stampOf(item.volume), (misses.get(stampOf(item.volume)) ?? 0) + 1)
    }
    coming.delete(item.id)
    opened()
    if (drawn) drawing--
    drawNext()
    settled.add(stampOf(item.volume))
    void bring()
    later()
  }

  // --- The rest, while nobody asks for anything ------------------------------------------------------------------
  /** Those with nothing left to be made for another day, or for which nothing can be. @type {Set<string>} */
  const settled = new Set()
  let resting = false
  /** @type {any} */
  let soon = 0
  let sought = 0
  const isFree = () => !document.hidden && !reader && !outs().length && !coming.size && !waiting.size && performance.now() - sought > CALM
  /** One after another, the covers and the marks of those that nobody has come to yet: they are only kept, not put on the shelf. It stops as soon as the shelf moves, and goes on when it is still. */
  async function prepareRest() {
    if (resting) return
    resting = true
    for (let item; isFree() && (item = items.find((i) => !settled.has(stampOf(i.volume))));) {
      const { volume } = item
      settled.add(stampOf(volume))
      try {
        if (!await keep.cover(volume.id, volume.mark)) (await coverOf(volume)).close()
        await marksOf(volume)
      } catch (error) {
        console.warn(String(error)) // when it is come to, its name stands in its place
      }
      await new Promise((done) => idle(() => done(null)))
    }
    resting = false
  }
  /** Sees to the rest in a moment, if there is any. */
  function later() {
    if (soon || resting || settled.size >= items.length) return
    soon = setTimeout(() => {
      soon = 0
      void prepareRest()
    }, CALM + 100)
  }
  /** Drops anything whose 2D canvases never reached the card while visible, so it is drawn anew now. */
  function dropUnsent() {
    let dropped = false
    for (const [id, it] of [...objects]) if (!it.sent.ok) { drop(id); dropped = true }
    for (const [id, it] of [...named]) if (!it.sent.ok) { drop(id); dropped = true }
    for (const [key, it] of [...plain]) if (!it.sent.ok) {
      it.object.dispose()
      plain.delete(key)
      dropped = true
    }
    if (out && !objects.has(out.item.id)) {
      const o = out
      o.near = 'no'
      o.known = null
      void fit(o.item).then(() => {
        if (over(o)) return
        objects.get(o.item.id)?.object.setFine(true)
        wear(o)
      })
    }
    return dropped
  }
  /** Drops all volume objects after the graphics card was lost, so their textures are drawn anew. They stay in the picture meanwhile: their programs are made again as they are drawn. */
  function reset() {
    for (const id of [...objects.keys()]) drop(id)
    for (const id of [...named.keys()]) drop(id)
    for (const it of plain.values()) it.object.dispose()
    plain.clear()
    if (out) {
      const o = out
      o.near = 'no'
      o.known = null
      o.print = { before: null, after: null }
      void fit(o.item).then(() => {
        if (over(o)) return
        objects.get(o.item.id)?.object.setFine(true)
      })
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    const dropped = dropUnsent()
    if (dropped || waiting.size > 0 || (!warm && items.length)) wake()
    later()
  })

  /** Makes one of those whose cover has come: all at once would hold the picture back. @returns {boolean} whether there are more */
  function makeOne() {
    if (document.hidden) return false
    // Those in the picture before those that were passed by.
    for (const id of [...near.map((i) => i.id), ...waiting.keys()]) {
      const dressed = waiting.get(id)
      if (!dressed) continue
      waiting.delete(id)
      const now = items.find((i) => i.id === id)
      // One that is read the other way since then, or is another file, is drawn again.
      if (!now || saysOf(now) !== saysOf(dressed.item) || dressed.body.rtl !== Boolean(rtlOf(now.volume)) || (dressed.body.left ?? isLeft(now.volume)) !== isLeft(now.volume) || dressed.body.hard !== hardOf(now.volume)) continue
      put(id, make(dressed))
      return waiting.size + names.size > 0
    }
    // Only when no cover waits: a name is what stands there meanwhile.
    for (const [id, dressed] of names) {
      names.delete(id)
      if (objects.has(id) || !isNear(dressed.item)) continue
      named.set(id, make(dressed))
      break
    }
    return names.size > 0
  }

  /** The program they are drawn with is made before the first is seen. */
  let warm = false
  let warming = false
  function warmUp() {
    if (warming || !items.length || document.hidden) return
    warming = true
    const kinds = [...new Map(items.map(({ volume }) => [plainKey(volume), volume])).values()]
    void (async () => {
      const [{ scene, shadow }] = await Promise.all(kinds.map((volume) => plainAhead(volume)))
      await stage().prepare(scene, true)
      await stage().prepare(shadow)
      // The fine cover is compiled before a person can take a volume out.
      const fine = await plainAhead(items[0].volume, true)
      fine.object.setFine(true) // the inside of the cover too, which only this makes fine
      await stage().prepare(fine.scene)
    })().catch(() => {}).then(() => {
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
  const waits = createWaits(() => words().comics_opening)
  /** Says that a book is on its way, for as long as it was asked for and there is nothing else to see. */
  function sayWait() {
    const phase = out?.state.phase
    // Open at the page that was left, there is that page to see, and it is the one the reader comes with.
    const worn = phase === 'open' && Boolean(out?.print.before ?? out?.print.after)
    if (!out?.reads || out.asks || out.seen || worn) waits.wait(false)
    else if (phase === 'held' || phase === 'open' || still()) waits.wait(true)
    else waits.moves()
  }
  /** A page of one that is out. @param {Out} o @param {number} n */
  function pictureOf(o, n) {
    o.file ??= bookFileOf(o.item.volume, handheld)
    return o.file ? o.file.picture(n) : pageOf(o.item.volume, n)
  }
  /** @param {Out} o */
  function letFile(o) {
    void o.file?.close()
    o.file = null
  }
  /** @type {ReturnType<typeof import('./reader/reader.js').openReader> | null} */
  let reader = null
  /** @type {Promise<typeof import('./reader/reader.js')> | null} */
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
  ]).then(([it]) => it).catch((error) => {
    loaded = null
    throw error
  }))
  /** What the reader draws with is made while the volume is still in the hand. @type {Out | null} */
  let expected = null
  /** @param {Out} o */
  function expect(o) {
    if (expected === o || o.item.volume.mode === 'text') return
    expected = o
    void load().then(({ expectBook }) => idle(() => { if (out === o && !o.reads) expectBook(true) })).catch(() => {})
  }
  /** How the person likes to read, as it was left. */
  const tastes = { ...TASTES, ...await keep.get('tastes').catch(() => null) }
  /** The volume's own sound: on the shelf, in the hand and while it is read. */
  const paper = createPaper({ context: () => new AudioContext({ latencyHint: 'interactive' }), volume: () => tastes.sound })
  /** @type {Eye} */
  let eye = { fov: 30, aspect: 1.6 }
  /** How deep in the picture the one that is out will be, or was, in the hand or where it is read: a coordinate, so less than 0. */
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
      dialog.append(p(fill(text.comics_asks, { series: volume.series })), row)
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
    holdWay(series, rtl)
    // The others are made again as they are seen.
    if (out && isStale(out.item)) void fit(out.item)
    turned()
  }
  /** @param {string} series @param {boolean} rtl */
  function holdWay(series, rtl) {
    said.set(series, rtl)
    void keep.put(`rtl:${series}`, rtl).catch(() => {})
  }

  /** The side for new ones, from now on. Those already begun stay as they were read. @param {import('./reading-side.js').Side} to */
  async function setSide(to) {
    if (to === side) return
    const [was, chosen] = [side, new Map(said)]
    side = to
    void keep.put('side', to).catch(() => {})
    // A place is kept of each that was opened.
    const begun = await keep.all('place:').catch(() => new Map())
    for (const [series, rtl] of begunWays(items.map((i) => i.volume), begun, chosen, was)) if (!said.has(series)) holdWay(series, rtl)
    if (out && isStale(out.item)) void fit(out.item)
    turned()
  }

  /** From now on the covers of a series are of card, or of boards, or as its volumes have pages. @param {string} series @param {import('./volume/soft.js').Cover} cover */
  function setCovers(series, cover) {
    if (coverFrom(covers.get(series)) === cover) return
    covers.set(series, cover)
    void keep.put(`binding:${series}`, cover).catch(() => {})
    if (out && isStale(out.item)) void fit(out.item)
    wake()
  }

  /** A page as the volume wears it while it opens, in the light it will be read in. @param {Out} o @param {number | null} n @param {number} light */
  async function paperOf(o, n, light) {
    if (n === null) return null
    const tall = Math.min(1500, Math.round(innerHeight * Math.min(2, devicePixelRatio)))
    const { sharp } = await decode({ ...none, data: (await pictureOf(o, n)).data, one: [tall, tall], double: [tall, tall] })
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
    it.object.setPage(o.print.after)
    it.object.setInside(o.print.before, Boolean(o.print.before))
  }

  /** Whether something that was asked for a volume is no longer wanted. @param {Out} o @param {object | null} [reads] */
  const over = (o, reads) => out !== o || (reads !== undefined && o.reads !== reads)
  /** The cover, the spine and the back again, with as many pixels as they have in the hand. @param {Out} o */
  async function comeNear(o) {
    const pdf = o.item.volume.mode === 'pdf'
    // The pages of a PDF are drawn one after another: what is going to be read comes before a finer cover.
    if (o.near !== 'no' || document.hidden || (pdf && o.reads)) return
    o.near = 'coming'
    try {
      if (pdf) await (o.known ??= learn(o))
      if (over(o) || (pdf && o.reads)) return void (o.near = 'no')
      const { small: cover } = await decode({ ...none, data: (await pictureOf(o, 0)).data, cover: NEAR })
      const outside = cover && await outsideMade(bodyOf(o.item.volume, cover), NEAR, cover)
      if (outside && !over(o) && !document.hidden) {
        // A little with each picture, as it comes to the hand.
        const { anisotropy } = stage()
        const [front, spine, back] = [outside.front, outside.spine, outside.back].map((p) => makeTexture(p, anisotropy))
        const all = /** @type {import('three').DataTexture[]} */ ([front, spine, back])
        await Promise.all(all.map((t) => send(t)))
        const it = objects.get(o.item.id)
        if (it && !over(o) && !document.hidden) {
          all.forEach(letGo)
          keen.delete(o.item.id)
          it.object.setCover({ front, spine, back })
          o.near = 'yes'
          wake()
        } else for (const t of all) t.dispose()
      }
    } catch (error) {
      if (!over(o)) console.warn(String(error)) // the shelf's stays
    }
    if (o.near === 'coming') o.near = 'no'
  }
  /** Where it was left, and the print of its pages there: it opens as soon as it is asked to. @param {Out} o */
  async function learn(o) {
    const { volume } = o.item
    const place = await keep.get(`place:${volume.id}`).catch(() => 0)
    o.at = startOf({ at: Number(place ?? 0), pages: volume.pages })
    o.two = innerWidth > innerHeight * TWO
    if (out === o) known()
    if (o.at === 0 || volume.mode === 'text') return // the pages of a book of text are drawn by its reader, and are no pictures in its file
    const all = openingsOf(volume.pages, { two: o.two, from: o.at })
    const { before, after } = all[openingWith(all, o.at)]
    const { light } = tastes
    const [b, a] = await Promise.all([paperOf(o, before, light), paperOf(o, after, light)]).catch(() => [null, null])
    if (over(o)) return
    if (document.hidden) {
      o.known = null
      return
    }
    o.print = { before: b, after: a }
    wear(o)
  }

  /** To the hand. @param {Item} item @param {number} slot its place in the row */
  async function take(item, slot) {
    if (out) return
    const again = back.find((o) => o.slot === slot && o.item.id === item.id)
    back = back.filter((o) => o !== again)
    /** @type {Out} */
    const mine = again ?? { item, slot, state: createOpenState(false), at: 0, two: false, held: false, reads: null, ready: false, asks: false, known: null, near: 'no', print: { before: null, after: null }, fit: null, gone: 0, printed: false, shuts: true, lands: false, comes: () => {}, file: null, seen: false }
    out = mine
    beginTake(mine.state)
    mine.lands = false
    paper.holds(item.volume)
    paper.out(heard())
    moved()
    wake()
    void load().catch(() => {}) // the reader is there before it is asked for
    await fit(item)
    if (over(mine)) return
    objects.get(item.id)?.object.setFine(true)
    // On a telephone, once it has come: what goes to the card meanwhile holds pictures back.
    if (!handheld) void comeNear(mine)
  }
  /** From the hand to its pages. */
  async function open() {
    const o = out
    if (!o || reader || o.reads) return
    const { volume } = o.item
    const mine = o.reads = {}
    o.held = o.printed = o.seen = false
    document.body.classList.add('reading') // what is over the shelf is not over the volume
    moved()
    sayWait()
    const stays = () => {
      if (over(o, mine)) return
      o.reads = null
      document.body.classList.remove('reading')
      moved()
      sayWait()
    }
    try {
      const reads = load()
      reads.catch(() => {})
      if (rtlOf(volume) === null) {
        o.asks = true
        sayWait()
        const rtl = await askWay(volume)
        o.asks = false
        sayWait()
        if (over(o, mine)) return
        if (rtl === null) return stays()
        setWay(volume.series, rtl)
      }
      // One begun by the side wanted for new ones keeps it, though that one changes.
      if (side !== 'auto' && !said.has(volume.series)) holdWay(volume.series, side === 'rtl')
      // Before it opens: to the side it is read to, and with its own cover.
      if (isStale(o.item) || !objects.has(o.item.id)) {
        await fit(o.item)
        if (over(o, mine)) return
        o.near = 'no'
        o.known = null
        objects.get(o.item.id)?.object.setFine(true)
      }
      await (o.known ??= learn(o))
      if (over(o, mine)) return
      // At its cover there is nothing to open: the cover is the page.
      o.state.covers = o.at > 0 ? 1 : 0
      beginOpen(o.state)
      if (o.state.covers) paper.open(heard())
      o.shuts = false
      wake()
      await reads
      if (over(o, mine)) return
      o.ready = true
      wake()
    } catch (error) {
      console.error(error)
      if (over(o, mine)) return
      failed(() => fill(words().comics_unopened, { title: o.item.title }))
      stays()
      if (o.state.phase !== 'held' && o.state.phase !== 'taking') beginShut(o.state)
    }
  }
  /** One that was going to its pages comes back to the hand. @param {Out} o */
  function shut(o) {
    o.reads = null
    o.ready = false
    document.body.classList.remove('reading')
    if (o.state.phase === 'opening' || o.state.phase === 'open') beginShut(o.state)
    moved()
    sayWait()
    wake()
  }
  /** Back to its place, from wherever it is. */
  function putBack() {
    if (!out || reader) return
    // Restore shelf resolution when going back in.
    asOthers(out.item.id, ['spine'])
    if (out.near === 'yes') out.near = 'no'
    Object.assign(out, { reads: null, ready: false, held: false })
    document.body.classList.remove('reading')
    beginClose(out.state)
    letFile(out)
    back.push(out)
    out = null
    moved()
    sayWait()
    wake()
  }

  /** Whether it is as good as open: the rest of its way is not seen, and waiting for it is. @param {import('./volume/motion.js').OpenState} s */
  const nearlyOpen = ({ phase, near, cover, covers }) => phase === 'open' || (phase === 'opening' && near > 0.97 && cover > covers - 0.04)
  /** The pages of a picture of the reader, for the volume. @param {import('./reader/reader.js').Last} last */
  function printOf({ canvas, before, after }, o = /** @type {Out | null} */ (null)) {
    // Not with more pixels than the shelf is drawn with: on a telephone copying them all takes longer than the book does to shut.
    const k = Math.min(1, stage().size.x / canvas.width)
    const cut = (/** @type {import('./reader/reader.js').Rect | null} */ r) => {
      if (!r || r.width < 2 || r.height < 2) return null
      const paper = Object.assign(document.createElement('canvas'), { width: Math.round(r.width * k), height: Math.round(r.height * k) })
      paper.getContext('2d')?.drawImage(canvas, r.x, r.y, r.width, r.height, 0, 0, paper.width, paper.height)
      return paper
    }
    // The next page is on paper a little smaller than the cover. Words are read there, and may not change size when the reader comes.
    const paper = o?.item.volume.mode === 'text' ? objects.get(o.item.id)?.object.metrics : null
    const { x, y, width, height } = paper ? sheetIn(paper) : { x: 0, y: 0, width: 1, height: 1 }
    const next = after && { x: after.x + x * after.width, y: after.y + y * after.height, width: width * after.width, height: height * after.height }
    return { before: cut(before), after: cut(next) }
  }
  /** Where the pages of a book of text are, for the volume to be just there. @param {Out} o @param {import('./reader/reader.js').Last} last */
  function fitOf(o, { canvas, before, after }) {
    const book = [before, after].filter((r) => r !== null)
    if (o.item.volume.mode !== 'text' || !book.length) return null
    const [left, right] = [Math.min(...book.map((r) => r.x)), Math.max(...book.map((r) => r.x + r.width))]
    const { y, height } = book[0]
    return { x: (left + right) / 2 / canvas.width - 0.5, y: 0.5 - (y + height / 2) / canvas.height, height: height / canvas.height, tall: height / book[0].width }
  }
  /** The table the reader's book lay on goes out around the volume, which is already on its way. @param {import('./reader/reader.js').Last} last */
  function fadeTable({ canvas, before, after }) {
    const book = [before, after].filter((r) => r !== null)
    if (still() || !book.length) return
    const table = Object.assign(document.createElement('canvas'), { className: 'reader-table', width: Math.ceil(canvas.width / 8), height: Math.ceil(canvas.height / 8) })
    table.getContext('2d')?.drawImage(canvas, 0, 0, table.width, table.height)
    const k = innerWidth / canvas.width
    const [left, top] = [Math.min(...book.map((r) => r.x)) * k, Math.min(...book.map((r) => r.y)) * k]
    const [right, bottom] = [Math.max(...book.map((r) => r.x + r.width)) * k, Math.max(...book.map((r) => r.y + r.height)) * k]
    table.style.clipPath = `path(evenodd, 'M0 0H${innerWidth}V${innerHeight}H0Z M${left} ${top}H${right}V${bottom}H${left}Z')`
    document.body.append(table)
    void table.animate({ opacity: [1, 0] }, { duration: 160, easing: 'ease-out' }).finished.catch(() => {}).then(() => table.remove())
  }
  /** The reader takes over: it lies over the volume, open at the same page. @param {Out} o */
  async function read(o) {
    o.ready = false
    const { volume } = o.item
    const { reads } = o
    const { openReader } = await load()
    if (over(o, reads) || reader) return
    const rtl = rtlOf(volume)
    const opened = await openBookReader({
      volume, file: o.file ??= bookFileOf(volume, handheld), openPages: openReader, keep, says: waits.say,
      options: {
        into: document.body, worker: newWorker, language: language(), still, tastes, paper, smalls: keep.smalls(volume.id, volume.mark), music: music(),
        limp: softness,
        volume: { ...volume, title: o.item.title, rtl: Boolean(rtl), kind: kindOf(volume, rtl), hard: hardOf(volume), at: o.at },
        left(at, begun = at > 0) {
          void keep.put(`place:${volume.id}`, at).catch(() => {})
          if (begun) leftAt(volume.id)
        },
        turned: (rtl) => setWay(volume.series, rtl),
        barred: (on) => document.body.classList.toggle('reader-bar-on', on), menu, beside: beside?.(o.item),
        tasted(to) {
          Object.assign(tastes, to)
          void keep.put('tastes', to).catch(() => {})
        }
      },
      closed: (last) => closed(o, last),
      printed(last) {
        if (over(o, reads)) return
        o.print = printOf(last, o)
        o.fit = fitOf(o, last)
        o.printed = true
        wear(o)
        wake()
      },
      comes: new Promise((resolve) => { o.comes = resolve }),
      pixels: () => Math.min(devicePixelRatio, stage().size.x / innerWidth)
    })
    // That of a book is only asked for now: the person may have gone back meanwhile, and even be opening it again.
    if (over(o, reads)) return opened.end()
    reader = opened
    // Once it is over the shelf, nobody sees the shelf.
    const root = document.querySelector('.reader, .text-reader')
    const mine = reader
    // Heard as it comes, and not looked for now and then: the sign that it is opening would come over a page that is there.
    const comes = new MutationObserver(() => look())
    const look = () => {
      if (reader === mine && !root?.classList.contains('open')) return
      comes.disconnect()
      if (reader !== mine) return
      o.seen = true
      sayWait()
      setTimeout(() => {
        if (reader !== mine) return
        covered(true)
        lighten(o)
      }, 220)
    }
    if (root) comes.observe(root, { attributeFilter: ['class'] })
    look()
  }
  /** Under the reader only what is seen as it closes stays: the shelf in reach, and the front of this one. Its back comes again in the hand. @param {Out} o */
  function lighten(o) {
    ahead = []
    trim(new Set(near.map((i) => i.id)), 0)
    if (o.near !== 'yes') return
    asOthers(o.item.id, ['spine', 'back'])
    o.near = 'no'
  }
  /** The reader is closed: the volume has its last picture, is where the reader was, and goes back. @param {Out} o @param {import('./reader/reader.js').Last} last */
  function closed(o, last) {
    const { at, rtl, before, seen } = last
    reader = null
    // The person went back before there was a page to read: what is seen is the volume, which turns round where it is.
    if (!seen) return shut(o)
    o.at = at
    o.two = before !== null || innerWidth > innerHeight * TWO
    o.print = printOf(last, o)
    o.fit = fitOf(o, last)
    fadeTable(last)
    o.shuts = false
    if (objects.get(o.item.id)?.rtl !== rtl) {
      drop(o.item.id) // turned a moment ago, and not made again yet
      o.near = 'no'
      void fit(o.item).then(() => {
        if (over(o)) return
        objects.get(o.item.id)?.object.setFine(true)
        wear(o)
        if (o.state.phase === 'held') void comeNear(o)
      })
    }
    const covers = at > 0 ? 1 : 0
    Object.assign(o.state, { covers, pull: 1, turn: 1, near: 1, cover: covers, pullSpeed: 0, turnSpeed: 0, nearSpeed: 0, coverSpeed: 0, phase: 'open' })
    o.known = null
    wear(o)
    out = o
    covered(false)
    shut(o)
  }

  /** Its cover falls shut, and it goes in between the others: each is heard as it is seen, once. @param {Out} o */
  function sounds(o) {
    const { phase, covers, cover, pull } = o.state
    const goes = phase === 'closing' || phase === 'shelf'
    if (covers && !o.shuts && cover < 0.3 && (goes || phase === 'shutting')) {
      o.shuts = true
      paper.close(heard())
    }
    if (goes && !o.lands && pull < 0.5) {
      o.lands = true
      paper.back(heard())
    }
  }
  /** Moves them on. @param {number} dt @returns {boolean} whether something is on its way */
  function step(dt) {
    // Among spines nothing moves for a cover that comes, and a shelf that stands still is drawn sharp: `want` asks for the next picture.
    let moving = shows && !asSpines && waiting.size + names.size > 0
    shows = false
    if (softness) for (const o of outs()) {
      const it = objects.get(o.item.id)
      if (!bends.has(o)) bends.set(o, straight())
      // A book of words has its reader before it is open: what lies flat under it is what is straight.
      if (still() || o.state.phase === 'open' || !it) bends.set(o, straight())
      else if (stepBend(/** @type {import('./volume/soft.js').Bend} */ (bends.get(o)), o.state, it.object.metrics, dt)) moving = true
    }
    for (const entry of shown.values()) {
      if (!stepThickness(entry, entry.target, dt, still())) continue
      moving = true
      sized++
    }
    for (const o of outs()) {
      if (reader && o === out && o.state.phase === 'open') continue // it lies under the reader
      // The next one comes through where this one is: it is not left in front of it.
      if (o === out || !out) o.gone = Math.max(0, o.gone - dt / GOES)
      else if (o.state.turn - out.state.pull < 0.6) o.gone = Math.min(1, o.gone + dt / GOES)
      // With less motion a book is open at once, so its cover stays until there are words to open it at.
      if (still() && o.state.phase === 'opening' && o.state.covers && o.item.volume.mode === 'text' && !o.printed) continue
      if (still()) for (let i = 0; i < 400 && stepOpen(o.state, 0.05, o.held); i++); // at once
      else if (stepOpen(o.state, dt, o.held)) moving = true
      sounds(o)
      if (o !== out || o.state.phase !== 'held') continue
      if (!o.reads) o.known ??= learn(o)
      void comeNear(o)
      expect(o)
    }
    sayWait()
    const was = back.length
    back = back.filter((o) => {
      if (o.state.phase !== 'shelf') return true
      // Shut: what it was open at is let go, and it wears what the shelf's do.
      o.print = { before: null, after: null }
      wear(o)
      const it = objects.get(o.item.id)
      asOthers(o.item.id)
      if (handheld) it?.object.setFine(false)
      return false
    })
    if (back.length !== was) {
      moving = true
      if (!outs().length) moved() // the shelf is whole again
    }
    // Open at its words, the volume stops first: two of each would be seen, one over the other. Shut, with its cover to the front, there are none.
    if (out && out.item.volume.mode === 'text' && out.state.covers ? out.fit && out.state.phase === 'open' : out && nearlyOpen(out.state)) out?.comes(Boolean(out.state.covers))
    // That of a book of text is made as its cover opens: its pages are for the volume first.
    if (out?.ready && !reader && (out.item.volume.mode === 'text' || nearlyOpen(out.state))) {
      const [o, { reads }] = [out, out]
      void read(o).catch((error) => {
        console.error(error)
        if (over(o, reads)) return
        failed(() => fill(words().comics_unopened, { title: o.item.title }))
        shut(o)
      })
    }
    return moving
  }

  const [IN_FRONT, UP] = [new Vector3(0, 0.06, 1), new Vector3(0, 1, 0.45)]
  return {
    get items() { return items },
    /** @param {Shelved[]} shelf */
    set(shelf) {
      const was = new Map(items.map((i) => [i.id, saysOf(i)]))
      items = shelf.map(itemOf)
      for (const series of [...compared.keys()]) void learnFront(series)
      if (items.length) setTimeout(paper.prepare, 1500) // after what is seen
      if (items.length) setTimeout(warmUp, 1500) // and before they are asked for
      const now = new Map(items.map((i) => [i.id, saysOf(i)]))
      sized++
      for (const item of items) {
        const target = targetThickness(item.volume)
        const entry = shown.get(item.id)
        if (entry) entry.target = target
      }
      for (const id of [...shown.keys()]) if (!now.has(id)) shown.delete(id)
      for (const id of [...objects.keys()]) if (now.get(id) !== was.get(id) && !outs().some((o) => o.item.id === id)) drop(id)
      // They may have been out of reach for a moment; not one that was tried and tried.
      for (const item of items) if ((misses.get(stampOf(item.volume)) ?? 0) < TRIES) blind.delete(item.id)
      const all = new Set(items.map((i) => stampOf(i.volume)))
      for (const stamp of settled) if (!all.has(stamp)) settled.delete(stamp)
      later()
    },
    /** How many times any of them became thicker or thinner: until it changes, what `takes` says holds. */
    sized: () => sized,
    /** The colour of its spine, or the one that it has until it is seen. @param {Item} item */
    tint: tintFor,
    /** What it takes of a shelf where each touches the next. @param {Item} item */
    takes(item) {
      const kind = kindOf(item.volume, rtlOf(item.volume))
      return onShelf({ kind, height: (kind === 'manga' ? MANGA_BASE : COMIC_BASE).height, thickness: shown.get(item.id)?.thickness ?? targetThickness(item.volume) })
    },
    /** Whether its spine is at the other side. @param {Item} item */
    rtl: (item) => rtlOf(item.volume) === true,
    /** What the words of its spine are drawn from, or null for one that has its own. @param {Item} item */
    wordsOf: (item) => (objects.has(item.id) ? null : spineOf(item)),
    /** What is in reach, the nearest first: it is made in that order. @param {Item[]} seen @param {Item[]} next and after those, the ones that would come into it @param {boolean} [shelf] there each has its name on its spine already @param {number} [dots] how many pixels a centimetre of that shelf takes @param {boolean} [still] nothing moves: more than one may be made with a picture */
    want(seen, next, shelf = false, still = false, dots = 0) {
      if (seen.length !== near.length || seen[0]?.id !== near[0]?.id) sought = performance.now()
      near = seen
      ahead = next
      shows = true
      warmUp()
      asSpines = shelf
      travels = shelf && !still
      const since = performance.now()
      let more = !travels && makeOne()
      while (more && still && performance.now() - since < 6) more = makeOne()
      if (more) wake()
      void bring()
      later()
      trim(new Set([...seen, ...next].map((i) => i.id)), kept())
      void sharpen(shelf ? dots : 0)
    },
    /** The shelf shows none of them from now on: what was still to come for it is let go. */
    leave() {
      near = ahead = []
      expected = null
      void loaded?.then(({ expectBook }) => expectBook(false)).catch(() => {})
      for (const go of queue.values()) go(false)
      queue.clear()
      waiting.clear()
      names.clear()
      void sharpen(0)
      later()
    },
    step,
    /** @param {'light' | 'sound'} which @param {number} level */
    taste(which, level) {
      tastes[which] = level
      reader?.taste(which, level)
      if (which === 'light' && out) out.known = null
    },
    /** How the letters of a book are, changed from outside the one that is open. @param {Partial<import('./reader/text-tastes.js').TextTastes>} change */
    text: (change) => /** @type {any} */ (reader)?.text?.(change),
    /** What is said over the page that is open, in another language. */
    speak: () => reader?.speak(language()),
    covers: (/** @type {Item} */ item) => boundAs(item.volume),
    setCovers,
    side: () => side,
    setSide,
    /** The window as it is seen now. @param {Eye} now */
    look: (now) => { eye = now },
    /** How far the shelf is from the eye, from 0 to 1, for the one that is out: most of it at once, or its far edge would go through the ones it turns before. */
    away: () => outs().reduce((most, { state }) => Math.max(most, 1 - (1 - Math.min(1, Math.max(0, state.turn))) ** 2), 0),
    /** And how far that one is on its way to the eye, in the picture: what is looked at goes with it, step by step. */
    turned: () => outs().reduce((most, { state }) => Math.max(most, Math.min(1, state.turn)), 0),
    /**
     * Where a volume is, and how it looks there. @param {Item} item @param {number} slot @param {{ position: Vector3, quaternion: import('three').Quaternion }} pose a case's, in that place @param {Mix} mix @param {number} focus @param {number} aside how far back the shelf is for the one that is out, in centimetres
     * @returns {Pick<Placed, 'position' | 'quaternion' | 'scale' | 'book' | 'focus' | 'fade'> | null}
     */
    place(item, slot, pose, mix, focus, aside) {
      if (!warm) return null
      const made = objects.get(item.id)
      const it = made ?? standIn(item, mix.shelf > 0.5)
      // Among spines a grey one is a hole.
      const plainly = made || named.has(item.id) ? undefined : mix.shelf > 0.5 ? tintFor(item) : null
      const words = plainly ? titled(item) : null
      it.used = performance.now()
      const { object } = it
      const { metrics } = object
      const target = targetThickness(item.volume)
      let entry = shown.get(item.id)
      if (!entry) {
        entry = { thickness: target, target }
        shown.set(item.id, entry)
      } else entry.target = target
      const liveMetrics = entry.thickness === metrics.thickness ? metrics : { ...metrics, thickness: entry.thickness }
      const { scale: [w, h, d], up, away, thicker } = standing(liveMetrics, mix)
      const zFit = entry.thickness / metrics.thickness
      const { quaternion } = pose
      const position = pose.position.clone().add(new Vector3(0, up, 0).applyQuaternion(quaternion)).add(new Vector3(0, 0, away))
      const o = outs().find((each) => each.slot === slot && each.item.id === item.id)
      if (!o) {
        position.z -= aside
        return { position, quaternion, scale: new Vector3(w, h, d * zFit), focus, book: bookOf(it, () => { object.setOpen(0); object.setBend(null); if (plainly !== undefined) object.setPlain(plainly, words); object.setShelved(mix.shelf, thicker) }, mix.shelf) }
      }
      object.setHeld(o.state.turn > 0.5)
      const single = !o.two || !o.state.covers
      // In front it is as wide as its pages are, and not as its kind usually is: they lie just where the reader has them.
      const page = o.print.after ?? o.print.before
      const tall = o.fit?.tall ?? (page ? page.height / page.width : 0)
      const wide = tall ? Math.min(1.3, Math.max(o.fit ? 0.5 : 0.75, metrics.height / metrics.width / tall)) : 1
      const [own, frame] = [{ ...liveMetrics, width: metrics.width * wide }, { ...eye, singlePage: single, margin: o.two ? FILLS : 0.98, fit: o.fit, sideways: handheld && eye.aspect > 1.2, foot: handheld && eye.aspect < 0.8 ? UNDER / innerHeight : 0 }]
      depth = Math.min(readingTarget(own, frame).z, holdingTarget(liveMetrics, frame).z)
      const at = evaluateOpenPose(o.state, { position, quaternion }, liveMetrics, frame, { pullAxis: mix.crate > 0.5 ? UP : IN_FRONT, reads: own })
      const k = Math.min(1, Math.max(0, o.state.turn))
      const scale = new Vector3(w + (1 + (wide - 1) * o.state.near - w) * k, h + (1 - h) * k, (d + (1 - d) * k) * zFit)
      const [shelved, times] = [mix.shelf * (1 - k), 1 + (thicker - 1) * (1 - k)]
      // It bends as far as it would with its own thickness: what is drawn thicker is not to go farther too.
      const bend = bends.get(o)
      const bent = bend && times > 1 ? { ...bend, cover: bend.cover / times, body: bend.body / times } : bend ?? null
      return { position: at.position, quaternion: at.quaternion, scale, focus, fade: 1 - o.gone, book: bookOf(it, () => { if (plainly !== undefined) object.setPlain(null); object.setOpen(at.coverAngle, softness ? 0 : at.coverFlex, at.flatness); object.setBend(bent); object.setShelved(shelved, times) }, shelved, o, at.coverAngle, bent?.body) }
    },
    depth: () => depth,
    /** Where in the row the ones that are out go back to. */
    outAt: () => outs().map((o) => o.slot),
    isOut: (/** @type {number} */ slot) => outs().some((o) => o.slot === slot),
    take: (/** @type {Item} */ item, /** @type {number} */ slot) => void take(item, slot),
    /** Reads the one in the hand. */
    open: () => void open(),
    /** What it is doing with a volume, if anything: then the shelf is not for the hand. In the `hand` it can be turned, and read. @returns {false | 'hand' | 'moving' | 'asking' | 'reading'} */
    holds,
    /** The one in the hand. */
    inHand: () => (holds() === 'hand' && out ? out.item : null),
    /** The hand turns it, by parts of its whole way across the window. @param {number} across @param {number} down @param {number} dt */
    turnBy(across, down, dt) {
      if (holds() !== 'hand' || !out || !turns(out.state)) return
      turnBy(out.state, across * HAND, down * HAND, dt)
      wake()
    },
    /** A key's push, that dies away, in radians a second; with less motion it is one step. @param {number} yaw @param {number} pitch */
    push(yaw, pitch) {
      if (holds() !== 'hand' || !out || !turns(out.state)) return
      if (still()) return this.nudge(yaw / 14, pitch / 14)
      Object.assign(out.state, yaw ? { yawSpeed: yaw } : { pitchSpeed: pitch })
      wake()
    },
    /** It is turned so much and stays, in radians: a wheel, or a stick, which stop by themselves. @param {number} yaw @param {number} pitch */
    nudge(yaw, pitch) {
      if (holds() !== 'hand' || !out || !turns(out.state)) return
      turnBy(out.state, yaw, pitch, 1)
      Object.assign(out.state, { yawSpeed: 0, pitchSpeed: 0 })
      wake()
    },
    /** How the hand has turned it, and to turn it so again. @param {{ yaw: number, pitch: number }} [to] */
    facing(to) {
      if (out && to && turns(out.state)) Object.assign(out.state, to)
      return out ? { yaw: out.state.yaw, pitch: out.state.pitch } : undefined
    },
    /** A hand is on it, or has let go: `stops`, without a throw. @param {boolean} on @param {boolean} [stops] */
    hold(on, stops = on) {
      if (!out) return
      out.held = on
      if (stops && turns(out.state)) Object.assign(out.state, { yawSpeed: 0, pitchSpeed: 0 })
      wake()
    },
    /** It is held closer, or as at first when nothing is said. @param {number} [times] @returns {number} how much of it was done */
    closer(times) {
      if (holds() !== 'hand' || !out) return 1
      wake()
      return holdCloser(out.state, times ?? 1 / out.state.closer)
    },
    /** Where the one in the hand was left: a page from 0, of so many. @returns {{ at: number, of: number, text: boolean } | null} */
    progress: () => (out ? { at: out.at, of: out.item.volume.pages ?? 0, text: out.item.volume.mode === 'text' } : null),
    /** From its pages to the hand at once, whatever is open over them. */
    shutPages() {
      if (reader) reader.close()
      else if (out?.reads) shut(out)
    },
    closeness: () => out?.state.closer ?? 1,
    /** For the pictures: which way it faces, from the front. @param {{ yaw: number, pitch: number }} way */
    hand({ yaw, pitch }) {
      if (!out) return
      const { spineSide } = metricsOf(bodyOf(out.item.volume, { width: 2, height: 3 }))
      Object.assign(out.state, { yaw: yaw + spineSide * HELD.yaw, pitch: pitch - HELD.pitch, yawSpeed: 0, pitchSpeed: 0 })
      wake()
    },
    /** One step back: from its pages to the hand, and from there to the shelf. @returns {boolean} whether there was one */
    back() {
      if (reader) reader.back()
      else if (out?.reads) shut(out)
      else if (out) putBack()
      else return false
      return true
    },
    /** Lets go of what is far, once nobody has looked at the page for a while. @param {ReadonlySet<string>} stay */
    shed(stay) {
      trim(stay, 0)
      if (out && !out.reads) letFile(out)
    },
    reset,
    /** For the checks. */
    state: () => ({
      volumes: items.length, made, settled: settled.size, objects: objects.size, coming: coming.size + waiting.size, warm, holds: holds(), going: back.length, keen: { many: keen.size, bytes: [...keen.values()].reduce((sum, { bytes }) => sum + bytes, 0) }, reader: reader?.state() ?? null,
      ready: warm && near.every(({ id }) => objects.has(id) || blind.has(id)), out: out && { id: out.item.id, at: out.at, ...out.state, wears: out.near === 'yes', bend: bends.get(out)?.body ?? 0, side: objects.get(out.item.id)?.object.metrics.spineSide ?? -1 }
    }),
    reader: () => reader,
    /** The music is another, or in another state: the bar over what is read says so. */
    sings: () => reader?.sings(),
    /** The small cover it wears on the shelf, whatever its file is; who asks for it closes it. */
    coverOf,
    /** For the checks: the stand-in variants kept after shader preparation. */
    standIns: () => [...plain.keys()],
    /** For the checks: whether it wears its own cover, and nothing stands in its place. @param {string} id */
    wears: (id) => objects.has(id),
    /** For the checks: how it is bound. @param {string} id */
    bound: (id) => { const it = objects.get(id); return it ? { hard: it.hard, binding: it.object.metrics.binding, thickness: it.object.metrics.thickness } : null }
  }
  /** @returns {false | 'hand' | 'moving' | 'asking' | 'reading'} */
  function holds() {
    if (reader) return 'reading'
    if (!out) return false
    return out.asks ? 'asking' : out.reads ? 'moving' : 'hand'
  }
  /** @param {Made} it @param {() => void} pose what it is like in this place: the same volume may be in more than one @param {number} pressed how much it is so between others, with no bow, from 0 to 1 @param {Out | null} [o] when it is out @param {number} [coverAngle] @param {number} [bent] @returns {Book} */
  function bookOf(it, pose, pressed, o = null, coverAngle = 0, bent = 0) {
    const more = Math.abs(bent) * it.box.max.x * 2 - (Math.abs(it.object.metrics.curve) / 2) * pressed
    return {
      scene: it.scene, group: it.object.group, shadow: it.shadow, shade: it.object.shadow, box: o && o.state.cover > 0.001 ? it.open : more < 0 || more > 0.05 ? it.box.clone().expandByVector(new Vector3(0, 0, more)) : it.box, across: acrossOf(it.box.max.x, it.object.metrics.spineSide, coverAngle), out: Boolean(o),
      setWear: (much) => it.object.setWear(much),
      setView: (localEye, softPad, stands) => it.object.setView(localEye, softPad, stands),
      setFocus(much, lit) {
        pose()
        it.object.setFocus(much, lit)
      }
    }
  }
}
/** @typedef {Awaited<ReturnType<typeof createComics>>} Comics */
