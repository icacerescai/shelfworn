// The page: which view, which case is in focus, what the person's hand does, and playing the album.
import { signature } from './signature.js' // before the rest: it plays while the rest loads
import { Euler, LinearFilter, Quaternion, Vector3 } from 'three'
import { seeded } from './art.js'
import { createLyrics } from './lyrics.js'
import { createNotices } from './notices.js'
import { createVerses, ROOM } from './verses.js'
import { ACROSS, albumAt, CLOSE_UP, lensAt, lensBetween, lensFor, only, pacedTo, plasticTrip, poseAmong, poseBetween, readIn, REST, reachOf, restIn, restTurn, share, shelfSize, frameIn, spotOf, standBack, strideOf, pullOf, viewOf, windowOn } from './layouts.js'
import { bringing, FARTHEST, farthestIn, heavier, seenBy, settled, slack } from './zoom.js'
import { byUse, groups, orderFor, orderSays, ordersFor, placeOncePerGroup } from './order.js'
import { createListening, createReading, createUses, wornFrom } from './uses.js'
import { askForget, createForget } from './forget.js'
import { createResume, volumeToGoOn } from './resume.js'
import { createKeep, wholeShelf } from './reader/keep.js'
import { TASTES } from './reader/light.js'
import { createTaste } from './reader/taste.js'
import { DEFAULT_TEXT } from './reader/text-tastes.js'
import { askOnlineConsent, connected, fill, findAgain, forVersion, libraryNow, openCollection } from './library.js'
import { comicsNow, leftOut } from './comics-folders.js'
import { askUntil, stuckPanel } from './start.js'
import { headset } from './players/headset.js'
import { createPlayer } from './players/player.js'
import { shuffledPlayer } from './players/shuffled.js'
import { createBag, MODES, modeFrom, runTo } from './shuffle.js'
import { inMedium, media, mediumFor, shelfOf } from './media.js'
import { canRest, createQuality, finest, isModest, LIGHT, needs, PHONE, startsLast, STILL, volumesKept } from './quality.js'
import { bindScratch } from './scratch.js'
import { cadence, change, choose as chooseVideo, every, ladder, pick, PRESETS, qualityMode, read as readVideo, valuesOf, write as writeVideo } from './video.js'
import { reportAddress } from './report.js'
import { createRows } from './rows.js'
import { createFooting, meanOf, quietOf } from './footing.js'
import { createShelfRows, shelfRowsFrom } from './shelf-rows.js'
import { backgroundFrom, createBackdrop } from './backdrop.js'
import { isLight, onTheme, setTheme, themeChosen, themeFrom } from './theme.js'
import { createBeams, colourOf } from './beams.js'
import { createGesture, createSerpent, DISC, FAR, lens, unit } from './serpent.js'
import { come, PACE, pull, restFor, speedOf, stepOf } from './spring.js'
import { stepTurn, stopTurn, turns } from './turning.js'
import { printed, sinceStart, stage as reached } from './stages.js'
import { createStage, maskTexture, skinTexture } from './stage.js'
import { discsOf, firstOfDisc } from './discs.js'
import { getSkin, needsRedraw, onSkinChange, setSkin } from './skin.js'
import { effectsLevel, effectsOn } from './effects.js'
import { createVibration, levelFrom } from './vibration.js'
import { createGlass } from './glass.js'
import { createLoudness } from './loudness.js'
import { createReopen, placeIn } from './reopen.js'
import { createFrontName, saidOf } from './front-name.js'
import { createHud, FIRST, LEAVES, LONGER, placeOf, TOUCH_STAY } from './hud.js'
import { createBar, qualityOf } from './bar.js'
import { createMenu } from './menu.js'
import { createSearch } from './search-panel.js'
import { clock as lasting, icon, pct, sayButtons } from './parts.js'
import { createSettings } from './settings.js'
import { createTutorial, isExistingUser, STEPS as TUTORIAL_STEPS } from './tutorial.js'
import { stand, touch } from './standing.js'
import { createTouches } from './touches.js'
import { browseSounds } from './browse-sounds.js'
import { keepUnderBar } from './strip.js'
import { mayStay } from './clear.js'
import { keepNone, makeSmall, noMusic, readSmall } from './kept.js'
import { read } from './meanwhile.js'
import { createGlimpses, madeOf } from './glimpses.js'
import { createPainters, createTitlePainters } from './painters.js'
import { createTouchGestures, pullScale } from './touch-gestures.js'
import { createTitles } from './titles.js'
import { isClear, longOf, pagesOf, PRINT, rowAt, rowAtTouch } from './tracklist.js'
import { BARS, createBars } from './bars.js'
import { createSlide } from './slide.js'
import { createTray } from './tray.js'
import { VIEWS } from './views/index.js'
import { DEEP, footOf } from './views/shelf.js'
import { easeOut, ENTER, evenWay, GUIDE } from './views/pose.js'
import { usage, wrongOf } from './usage-here.js'
import { decadeIn, languageFor, WORDS } from './words.js'
import { createWear } from './worn.js'
import { createWaits, saysWhile } from './waits.js'

/** @typedef {import('./art.js').Album} Album */
/** @typedef {import('./stage.js').Placed} Placed */
/** @typedef {import('./stage.js').Skin} Skin */
/** @typedef {import('./painter.js').Pixels} Pixels */

const query = new URLSearchParams(location.search)
const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
const canvas = /** @type {HTMLCanvasElement} */ ($('stage'))
/** @param {string} what @param {AbortSignal} [signal] */
const answer = async (what, signal) => {
  const res = await fetch(what, { signal })
  if (!res.ok) throw new Error(`${what}: ${res.status}`)
  return res.json()
}
let language = languageFor(remember('language') ?? navigator.language)
let words = WORDS[language]
document.documentElement.lang = language
signature?.says(words.comics_opening)
/** Lifts the signature, and waits until it has gone: what is to be decided or said is not shown over it. */
async function uncovered() {
  signature?.ready()
  await lifted()
}
/** Waits until the signature has gone, whenever it is lifted. */
async function lifted() {
  await signature?.over
  const intro = document.getElementById('signature')
  if (intro) await Promise.all(intro.getAnimations().map((animation) => animation.finished.catch(() => {})))
}
/** `returned`: in the app of a phone, whether the page is back because the system ended it, and not the person. @typedef {{ output: string, away: boolean, library: boolean, comics?: boolean, lyrics?: boolean, returned?: boolean, about?: { version: string, windows?: string, android?: string } }} Config */
/** The discs, how this is, and how the collection is: null away from the PC, where its folders cannot be touched. */
const [albums, config, atFirst] = /** @type {[Album[], Config, import('./library.js').Status | null]} */ (await askUntil(async (signal) => {
  const config = /** @type {Promise<Config>} */ (answer('/api/config', signal))
  const got = await Promise.all([answer(`/api/albums?n=${query.get('n') ?? 'all'}`, signal), config, config.then((c) => (c.library ? libraryNow(signal) : null))])
  if (!Array.isArray(got[0])) throw new Error('no list of albums')
  return got
}, stuckPanel({ says: { slow: words.start_slow, failed: words.start_failed, again: words.start_again }, again: words.retry, uncovered })))
reached('albums known')
const { output, away, lyrics: canRead = false } = config
if (!away) new EventSource('/api/alive') // the server stops by itself when the last window closes
/** Light and dark are chosen on the person's own computer, and on a page that says which it usually is, as the website does. */
const themed = !away || document.documentElement.dataset.usual !== undefined
if (atFirst?.needsOnlineConsent) {
  await uncovered()
  await askOnlineConsent(words, atFirst)
}
/** What the shelf shows: the music, the comics, the books, or all together. @typedef {import('./media.js').Medium} Collection */
/** @returns {Collection} the one the person chose the last time */
const wished = () => /** @type {const} */ (['all', 'comics', 'books']).find((c) => c === remember('collection')) ?? 'music'
/** The comics as the server has them, when the shelf starts with them. It may be still looking at their folders. @type {import('./comics-folders.js').Told | null} */
let toldComics = null
if (config.comics && (!albums.length || wished() !== 'music')) {
  const from = performance.now()
  do {
    toldComics = await comicsNow().catch(() => null)
    // Only what is on its way is waited for: settings that were damaged have nothing coming until somebody chooses.
    if (toldComics?.volumes || !toldComics?.folders.length || !['looking', 'reading'].includes(toldComics.phase)) break
    await new Promise((resolve) => setTimeout(resolve, 150))
  } while (!albums.length || performance.now() - from < 2500)
}
const readerKeep = createKeep()
/** Covers that are carried to a telephone away from the PC, which keeps none: a screenful, at the size that its shelf asks for. */
const CARRIED = 12
const withCover = albums.filter((a) => a.hasCover)
signature?.brings(away ? withCover.slice(0, CARRIED).map(({ id }) => ({ id, url: `/api/cover/${id}?size=512`, carried: true })) : [
  ...withCover.map(({ id, was }) => ({ id, url: `/api/cover/${id}`, was: was && `/api/cover/${was}` })),
  ...(toldComics?.shelf ?? []).map((volume) => ({ id: volume.id, url: `/api/comic/${volume.id}/0`, kind: shelfOf(volume), small: () => readerKeep.cover(volume.id, volume.mark).catch(() => null) }))
])
tellWindow()
if (!albums.length && !toldComics?.volumes) {
  document.body.classList.remove('bare')
  // Nothing to show yet: where the collection is comes first, and then the page starts again.
  keepNone()
  signature?.ready()
  await signature?.over
  if (atFirst) await openCollection(words, null)
  else $('note-says').textContent = words.from_pc
  $('note').classList.toggle('on', !atFirst)
  await new Promise(() => {})
}
const missingNames = new Map(albums.map((album) => [album.id, { title: !album.title, artist: !album.artist }]))
for (const album of albums) Object.assign(album, { title: album.title || words.loose, artist: album.artist || words.unknown_artist })
/** What is remembered from one day to the next: the volume and the language. @param {string} key @param {string | null} [value] null takes it away */
function remember(key, value) {
  try {
    if (value === null) localStorage.removeItem(key)
    else if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null // a browser that keeps nothing
  }
}
/** On Android, what keeps the screen on; elsewhere there is nothing. */
const keepAwake = /** @type {{ shelfworn?: { awake?: (reading: boolean, disc: boolean) => void } }} */ (globalThis).shelfworn?.awake
/** While something is read, and, where the person asked for it in Settings, while the disc in the hand sounds. */
function screenOn() {
  keepAwake?.(comics?.holds() === 'reading', remember('awake') === 'on' && state.chosen !== null && plays(state.chosen.album.id))
}
/** The music's folders that are not connected now. */
/** The folders nobody can go into now, and why: by what is looked for in them, as each says it apart. */
const folders = { away: /** @type {Map<string, 'away' | 'closed'>} */ (new Map()), music: /** @type {Map<string, 'away' | 'closed'>} */ (new Map()), comics: /** @type {Map<string, 'away' | 'closed'>} */ (new Map()) }
const touched = matchMedia('(pointer: coarse)').matches
/** Whether it is held in the hand: a small screen, and less memory. */
const handheld = touched && Math.min(screen.width, screen.height) <= 600
/** Painters, and prints ordered at once: each has its next one, for the page is busy at times and cannot give it. */
const PAINTERS = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) >> 1))
const AT_ONCE = PAINTERS * 2
const KEEP = handheld ? 18 : 72 // skins kept on the graphics card; the ones not seen for longest go first
const AHEAD = 6 // volumes made before they come into reach: their covers are there when they do

/** The video settings: what was said, and for this card what they come to. */
let video = readVideo(remember('video'))
/** Whether a card is the processor's own, which starts with the light drawing. The web page has its own way of finding out. @param {string} card */
const weak = (card) => !away && isModest(card)
/** Whether it draws light with these values: away from the PC, or with simple glass. `?light` and `?full` say it whatever the card is. @param {import('./video.js').Values} values */
const lightWith = (values) => away || query.has('light') || (!query.has('full') && values.glass === 'simple')
/** The comics and manga: src/comics.js, once there are some. @type {import('./comics.js').Comics | null} */
let comics = null
/** The same, while it is being made. @type {ReturnType<typeof import('./comics.js').createComics> | null} */
let comicsMade = null
/** @typedef {Album & { volume?: import('./comics.js').Item['volume'] }} Thing what stands on the shelf: a disc, or a volume */
/** @type {Collection} */
let collection = toldComics?.volumes ? mediumFor(wished(), media(albums.length, toldComics.shelf ?? [])) : 'music'
/** Wear state and debug handle (`?wear=0..1` or `cds.wear`). */
const wear = createWear({ override: query.has('wear') ? Number(query.get('wear')) : null })
/** When each disc and volume was last used, and how much: src/uses.js. */
let comicsDirty = false
const uses = createUses({ read: () => remember('uses'), write: (all) => void remember('uses', all), changed: (id, use) => { wear.use(id, use); if (!use || id.startsWith('comic:')) comicsDirty = true } })
/** What was used last, to go on with it the next time: src/resume.js. */
const resume = createResume({ read: () => remember('resume'), write: (record) => void remember('resume', record) })
// The bar may come to offer it: what is said meanwhile is already over its place, and does not move as it comes.
document.body.classList.toggle('offers', resume.left() !== null)
/** What the bar offers to go on with: a disc, or a comic or a book. @type {{ album: Album, track: string, title: string, at: number } | { item: import('./comics.js').Item, at: number } | null} */
let offer = null
/** It is still being looked for. */
let mayOffer = resume.left() !== null
/** Which book is open, for when the system ends the page under it: only where that can be told. */
const reopen = config.returned === undefined ? null : createReopen({ returned: config.returned, read: () => remember('reading'), write: (what) => void remember('reading', what) })
if (collection !== 'music') await bringComics(toldComics?.shelf ?? [])
/** Everything the shelf has now. @returns {Thing[]} */
const things = () => inMedium(collection, /** @type {Thing[]} */ (albums), comics?.items ?? [])
/** The media there are to choose from. */
const mediaNow = () => media(albums.length, comics?.items.map((i) => i.volume) ?? [])
/** Whether there are discs among what the shelf shows. */
const discsShown = () => collection === 'music' || collection === 'all'
/** Where each medium keeps its order: everything together shares the music's. @param {Collection} of */
const orderKept = (of) => (of === 'comics' || of === 'books' ? `${of}-order` : 'order')
/** @param {Collection} of */
const orderNow = (of) => orderFor(remember(orderKept(of)), ordersFor(of))
const rowsNow = () => createRows(things(), orderNow(collection), (id, by) => (by === 'most' ? uses.much(id) : uses.at(id)))
let rows = rowsNow()
/** @param {Thing} thing @returns {import('./comics.js').Item | null} */
const volumeOf = (thing) => (thing?.volume ? /** @type {import('./comics.js').Item} */ (thing) : null)
/** The volume in the hand, shut, to be turned and looked at. */
const inHand = () => comics?.inHand() ?? null
/** What is said over the discs: src/notices.js. */
const notices = createNotices((notice) => {
  const note = $('note')
  // What leaves keeps its words while it fades.
  if (notice) {
    $('note-says').textContent = notice.text()
    note.classList.toggle('word', notice.kind === 'word')
  }
  note.classList.toggle('on', Boolean(notice))
  note.classList.toggle('wrong', notice?.kind === 'wrong')
  $('note-close').hidden = notice?.kind !== 'wrong'
  // It keeps its place while the notice fades, as the words do.
  if (notice) {
    $('note-act').hidden = !notice.remedy
    $('note-act').textContent = notice.remedy?.says() ?? ''
    $('note-act').onclick = notice.remedy?.act ?? null
  }
})
/**
 * With a panel open, nothing outside it is in front, nor for the hand: what is said goes with the panel, over it. So do the
 * notices, and the word that something opens.
 */
function placeSaid() {
  const panel = [...document.querySelectorAll('dialog:modal')].at(-1)
  const over = panel ?? document.body
  for (const said of [$('note'), $('waits')]) {
    if (said.parentElement === over) continue
    over.append(said)
    if (panel && 'showPopover' in said) {
      said.popover = 'manual'
      said.showPopover()
    } else said.removeAttribute('popover')
  }
}
new MutationObserver(placeSaid).observe(document.body, { subtree: true, attributeFilter: ['open'] })
$('note-close').append(icon('close'))
$('note-close').addEventListener('click', () => void notices.close())
/** Without the card there is nothing but black: it is said, and stays said. */
const noCard = () => {
  usage.note('error', 'graphics')
  document.body.classList.remove('bare')
  notices.wrong('card', () => words.no_card, { stays: true })
}
let unanswered = 0
/** Pictures since anything but a steady disc moved. */
let calm = 0
/** Whether a case in this collection holds exactly two discs: a boxed set of more is one disc and a longer list.  @param {Album} album */
const isDouble = (album) => album.discs === 2
// `?skin=classic` says it whatever was kept, for the tools.
if (query.has('skin')) setSkin(query.get('skin') ?? '')
// Before the stage, which takes its time: what was kept is read meanwhile.
const painters = createPainters(PAINTERS, away)
/** Until what was kept is known, nothing is made. */
let unread = true
/** @type {{ id: string, kept: import('./kept.js').Kept }[]} */
const fromBefore = []
const readBefore = away ? Promise.resolve() : painters.kept((id, kept) => { if (unread) fromBefore.push({ id, kept }) })
const stage = await createStage(canvas, {
  watched: () => Boolean(document.getElementById('signature')),
  doubles: albums.some(isDouble),
  phone: handheld,
  light: (card) => lightWith(valuesOf(video, card, weak)),
  taken() {
    clearTimeout(unanswered)
    unanswered = window.setTimeout(noCard, 8000)
    rest() // a picture that was being drawn may have broken off half way: with the card back, all starts again
    quality.worse(performance.now())
  },
  given() {
    clearTimeout(unanswered)
    notices.gone('card')
    glimpses?.drop() // only the card had them
    titles.drop()
    dropBare()
    comics?.reset()
    fit()
    wake()
  }
}).catch(async (error) => {
  console.error(error)
  signature?.ready()
  await signature?.over
  noCard()
  return new Promise(() => {})
})
reached('stage made')
/** Whether it draws light now. In the app it follows the video settings, as the stage does; away, the page decides once. */
let light = away || stage.modest
/** The pixels of a print in a row, and of one close up. A telephone's screen is small, and graphics without a card of their own take the PC's memory. */
const printsFor = (/** @type {boolean} */ light) => light ? [512, 1024] : [768, 1400]
let [LIST_PRINT, CLOSE_PRINT] = printsFor(light)
/** What is drawn with now. */
let values = valuesOf(video, stage.card, weak)
/** The levels of quality it moves along. Away from the PC the page has its own. @type {import('./quality.js').Level[]} */
let levels = away ? handheld ? PHONE : LIGHT : ladder(values).map((level) => video.preset === 'auto' ? level : { ...level, fullSize: true })
/** For the tools: `?sharp=1.25` draws always the same. */
const fixed = query.has('sharp') ? { ...levels[0], sharp: Number(query.get('sharp')) } : null
/** Quality stepping and starting level for the current video settings. */
const mode = () => qualityMode({ values, preset: video.preset, away, levels: levels.length })
/** Where a telephone's card that could not keep up is written down, by its name: the next time it starts there. */
const LEAST = 'least'
function newQuality() {
  const { start, modest } = mode()
  const known = handheld && video.preset === 'auto' && startsLast({ read: () => remember(LEAST), write: (card) => void remember(LEAST, card) }, stage.card)
  return createQuality(levels.length, known ? levels.length - 1 : start, modest, handheld)
}
let quality = newQuality()
/** Milliseconds between two pictures at most, 0 for as many as the screen has. */
let gap = every(values.cap)
let capped = cadence(values.cap)
stage.look(values)
document.body.classList.toggle('simple-glass', values.glass === 'simple')
const beams = createBeams(stage.renderer)
const glass = createGlass(stage.renderer, () => again(), { clear: light })
/** What is behind the shelf, when it is not the page's own colour. In 0.5.3 nobody is offered one, and what was chosen in a trial is not read: only the tools put it there. @type {import('./backdrop.js').Shown | null} */
let backdrop = null
/** @param {import('./backdrop.js').BackgroundId} id */
function setBackground(id) {
  if (id === (backdrop?.id ?? 'plain')) return
  backdrop?.dispose()
  backdrop = id === 'plain' ? null : createBackdrop({ id, stage, full: stage.full, wake: () => wake() })
}
onTheme(() => wake())
/** The program around the page has the ground to paint before the page is there: it is told what was chosen, once something was. */
function tellWindow() {
  if (remember('theme')) /** @type {{ shelfworn?: { ground?: (theme: string) => void } }} */ (window).shelfworn?.ground?.(themeChosen())
}
/** @param {string} address */
const coverAt = async (address) => {
  const answer = await fetch(address)
  if (!answer.ok) throw new Error(`${address}: ${answer.status}`)
  return answer.blob()
}
/** Tells what is behind what is in front. @param {number} dt @returns {boolean} whether it changes yet */
function lookBehind(dt) {
  if (!backdrop) return false
  const front = state.chosen?.album ?? rows.album(Math.round(state.goal))
  const volume = volumeOf(front)?.volume
  return backdrop.look({
    id: front?.id ?? '', cover: volume && comics ? () => /** @type {NonNullable<typeof comics>} */ (comics).coverOf(volume) : front?.hasCover ? () => coverAt(`/api/cover/${front.id}${away ? '?size=512' : ''}`) : null,
    travel: state.goal - state.scroll, still: restful.matches, dark: Boolean(serpent.here()), near: Boolean(state.chosen || comics?.holds()),
    width: canvas.clientWidth, height: canvas.clientHeight
  }, dt)
}
/** Makes the picture's buffers for the window and the quality of now, or for less when the card has no room. */
/** Whether the buffers were made with a case in the hand. */
let heldDrawn = false
/** The level drawn with. A case in the hand never has fewer than two samples: with none its edges turn to dots while its disc turns. */
function drawnWith() {
  const level = fixed ?? levels[quality.level()]
  heldDrawn = Boolean(state.chosen)
  return heldDrawn && level.samples < 2 ? { ...level, samples: 2 } : level
}
function fit() {
  if (underReader) return // as it is seen again
  while (!stage.resize(drawnWith()) && quality.worse(performance.now()));
  taken = need()[quality.level()]
  calm = 0
}
/** Since when the picture has to be drawn at another level, or 0. Each change is seen: it waits for things to stand still, or for the next second. */
let owed = 0
/** Milliseconds more for a finer one: nothing is wrong, and making its buffers in the middle of a movement costs two pictures. */
const FINER_WAITS = 3000
/** A phone waits for the hand to go and for all to stand still: there it would be seen. */
const finerWaits = handheld ? Infinity : FINER_WAITS
/** Megabytes of the card the buffers take. */
let taken = 0
/** And those that were free when it was last asked, null when nobody can tell. @type {number | null} */
let roomLeft = null
const need = () => needs(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, levels)
/**
 * Asks how much of the card is free, and keeps the quality within it. An answer that takes longer than
 * `patience` milliseconds is not waited for: it counts when it comes.
 * @returns {Promise<boolean>} whether the quality changed
 */
async function askRoom(patience = 700) {
  if (fixed || light || document.hidden) return false // light takes little, and a telephone's card is not the PC's
  lastRoom = performance.now()
  const asked = fetch('/api/card').then(async (res) => (res.ok ? /** @type {number | null} */ ((await res.json()).free) : null), () => null).then((free) => (roomLeft = free))
  let late = 0
  const free = await Promise.race([asked, new Promise((resolve) => { late = window.setTimeout(resolve, patience, 'late') })])
  clearTimeout(late)
  if (free !== 'late') return quality.limit(finest(need(), taken, free))
  void asked.then((free) => {
    if (quality.limit(finest(need(), taken, free))) owed ||= performance.now()
    wake()
  })
  return quality.limit(finest(need(), taken, null))
}

// --- Skins: each album's textures, made when its case comes near -----------------------------------

/** `style`: the look it was made for; `size`: its print's pixels; `busy`: another is being made to take its place; `sum`: it was kept from another day, and is still to be made again to see whether it is the same; `bare`: only the card has it. @type {Map<string, { skin: Skin | null, used: number, style: import('./skin.js').Skin, size: number, busy?: boolean, sum?: number, bare?: boolean }>} */
const skins = new Map()
/** @type {Album[]} */
let wanted = []
let making = 0

/** @type {(album: Album, how: { least: number, most: number, label: number, skin: import('./skin.js').Skin, keeps?: boolean, sum?: number, unseen?: boolean, of?: string }, glimpsed?: (glimpse: import('./glimpses.js').Glimpse | null) => void) => Promise<import('./kept.js').Prints & { blind: boolean, same?: boolean, took: Record<string, number> }>} */
const paint = painters.order
/** How many pixels across a list is painted: never fewer than the lid has on the screen. */
const listWide = () => (canvas.clientWidth * devicePixelRatio < (handheld ? 1165 : 2800) ? 1024 : 1408)
/** @type {(album: Album, tracks: List['tracks'], wide?: number) => Promise<{ ink: Pixels, lengths: number[], inks: import('./inks.js').Inks, layout: import('./tracklist.js').Layout, folds: import('./tracklist.js').Folds, told: { x: number, y: number } | null }>} */
const paintList = (album, tracks, wide) => painters.order(album, { least: 48, most: 48, label: 0, titles: tracks.map((t) => t.title), times: tracks.map((t) => (t.seconds >= 1 ? lasting(t.seconds) : '')), quiet: tracks.flatMap((t, i) => (isQuiet(t) ? [i] : [])), wide, discs: discsOf(tracks).map((d) => d.count), touch: handheld, skin: getSkin() })
/** Whether it cannot sound. AIMP plays formats the app does not. @param {List['tracks'][number]} track */
const isQuiet = ({ trouble }) => Boolean(trouble) && !(output === 'aimp' && trouble === 'format')

/** On the shelf only the spines are seen, and there are many more of them: their prints are small until they are looked at elsewhere. */
const SPINE_PRINT = 256
const printNow = () => (isShelf() ? SPINE_PRINT : LIST_PRINT)
/** How many skins are kept now: on the shelf a row alone is more than the others show, and what is under it has to be there when it is gone down to. */
const keptNow = () => (isShelf() ? 4 * KEEP : KEEP)
/** Whether an album has no skin yet, or has one made for another look of the case, and is not being made now. @param {Album} album */
const isStale = (album) => {
  const entry = skins.get(album.id)
  return !entry || ((entry.style !== getSkin() || (entry.size !== LIST_PRINT && entry.size !== printNow()) || entry.sum !== undefined) && !entry.busy)
}

/** Where a phone's cases in sight are when nothing moves, from the one in front, the nearest first. @type {number[]} */
let atRest = []
/** Whether a phone's shelf is on its way somewhere: what it goes past is gone before it is painted. */
const passing = () => handheld && Math.abs(state.goal - state.scroll) > 1
/** Whether the shelf of spines is on its way: then there are only words to make, and the rest once it stops. */
const travels = () => isShelf() && (Math.abs(state.goal - state.scroll) > 0.5 || Math.abs(state.side) > 0.1)
/** The next album to paint: one on screen, or else one that soon could be, while there is room. */
function nextToPaint() {
  if (passing()) {
    const there = atRest.map((o) => rows.album(Math.round(state.goal) + o)).find((album) => !volumeOf(album) && !skins.has(album.id))
    if (there) return there
  }
  const seen = wanted.find((album) => !skins.has(album.id) && !(passing() && glimpses?.of(album.id))) ?? wanted.find(isStale)
  if (seen || !discsShown() || skins.size >= Math.min(keptNow(), albums.length)) return seen
  const centre = Math.round(state.goal)
  for (let k = 0; k <= rows.row().length; k++) {
    for (const slot of [centre + k, centre - k]) {
      const album = rows.album(slot)
      if (!volumeOf(album) && isStale(album)) return album
    }
  }
}

const MOVING = handheld ? 5e5 : 1.5e6 // bytes of textures that go to the card with each picture
const RESTING = handheld ? 2e6 : 8e6
let feeding = false
/** Under the signature nobody sees a picture that is late. */
let covered = Boolean(signature)
// And it is not put on the screen: the signature's own pictures would wait for each of these.
if (covered) canvas.style.visibility = 'hidden'
void signature?.over.then(() => {
  covered = false
  canvas.style.visibility = ''
})
/** Gives a texture to the card a little with each picture, and faster when there are none. @param {import('three').DataTexture} texture @param {boolean} [first] before the ones that wait */
function send(texture, first) {
  const sent = stage.send(texture, first)
  const rest = () => {
    feeding = stage.feed(running && !document.hidden && !covered ? 0 : RESTING)
    if (feeding) setTimeout(rest, 4)
  }
  if (!feeding) rest()
  return sent
}

/** Gives back what a skin took of the card. @param {Partial<Skin>} skin */
const freeSkin = (skin) => void [skin.print, skin.print2, skin.front, skin.label].forEach((t) => t?.dispose())
/** What a painter made, or was kept, on the card. @param {import('./kept.js').Prints} prints @param {boolean} blind @returns {Promise<Skin>} */
async function skinFrom({ print, print2, front, spine, native }, blind) {
  const texture = (/** @type {Pixels} */ pixels) => skinTexture(pixels, stage.anisotropy)
  const skin = { print: texture(print), label: texture(/** @type {Pixels} */ (spine)), native, blind, ...(print2 ? { print2: texture(print2) } : {}), ...(front ? { front: texture(front) } : {}) }
  await Promise.all([skin.print, skin.print2, skin.front, skin.label].flatMap((t) => (t ? [send(t)] : [])))
  return skin
}
/** @template {number | undefined} [T=undefined] @param {Album} album @param {number} size the print's pixels @param {number} spineWide @param {import('./skin.js').Skin} [style] @param {T} [sum] of the one on its case, if it is from another day @returns {Promise<Skin | (T extends number ? null : never)>} null: it is the same */
async function makeSkin(album, size, spineWide, style = getSkin(), sum) {
  const asked = sinceStart()
  const keeps = size === LIST_PRINT && atStart().includes(album)
  if (keeps) keptIn.set(album.id, `${style} ${size}`)
  // The app opens first; what is painted later leaves its glimpse too.
  const of = !covered && glimpses?.wants(album) ? madeOf(album) : undefined
  const made = await paint(album, { least: size, most: size, label: spineWide, skin: style, keeps, sum, of }, (glimpse) => glimpses?.made(album, glimpse, style, of ?? ''))
  if (made.same) return /** @type {any} */ (null)
  const painted = sinceStart()
  const skin = await skinFrom(made, made.blind)
  printed({ asked, painted, sent: sinceStart(), in: wanted.includes(album), ...made.took })
  return skin
}

// --- The prints kept for the next day: those of the discs that are seen as the app opens ------------

const MOST_KEPT = 24 // a megabyte or two each
/** The places on the shelf that are seen as the app opens, before anything moves it. @type {Set<number>} */
const first = new Set()
/** The albums that would be there if it opened now. */
const atStart = () => (away ? [] : [...new Set([...first].map((slot) => rows.album(slot)))].filter((album) => !volumeOf(album)).slice(0, MOST_KEPT))
/** The look of each one made today and kept. @type {Map<string, string>} */
const keptIn = new Map()
/** What it was last seen to be all kept for. */
let keptFor = ''
/** Once all is quiet: what the app would open with now and has not been made in this look is made for that, and the rest is let go. */
async function keepStart() {
  if (!discsShown() || !first.size) return // what is kept is for the discs, and for where they start
  const [style, size, all] = [getSkin(), LIST_PRINT, atStart()]
  const look = `${style} ${size}`
  const said = [look, ...all.map((a) => a.id)].join()
  if (said === keptFor) return
  keptFor = said
  painters.keepOnly(all.map((a) => a.id))
  for (const album of all) {
    if (said !== keptFor) return
    if (document.hidden) return void (keptFor = '') // it goes on once it is back
    if (keptIn.get(album.id) === look) continue
    keptIn.set(album.id, look)
    await paint(album, { least: size, most: size, label: 128, skin: style, keeps: true, unseen: true })
  }
}


/** Puts on their cases the prints kept from another day, which have been read. */
async function wearKept() {
  unread = false
  const [style, size] = [getSkin(), LIST_PRINT]
  await Promise.all(fromBefore.splice(0).map(async ({ id, kept }) => {
    if (kept.skin !== style || kept.size !== size || skins.has(id) || !albums.some((a) => a.id === id)) return
    const entry = { skin: /** @type {Skin | null} */ (null), used: performance.now(), style, size, sum: kept.sum, busy: true }
    skins.set(id, entry)
    entry.skin = await skinFrom(kept, false)
    entry.busy = false
  }))
  reached('kept prints on the card')
  trimSkins()
  wake()
}

async function makeNext() {
  if (unread || making >= (travels() ? 1 : passing() ? PAINTERS : AT_ONCE) || document.hidden) return
  const album = nextToPaint()
  if (!album) {
    if (!making) {
      lightenSkins()
      void keepStart().then(tendGlimpses)
    }
    return
  }
  // One from another day is there to be seen: it is made again when nobody waits for anything.
  if (skins.get(album.id)?.sum !== undefined && (covered || making)) return
  making++
  const [style, size] = [getSkin(), printNow()]
  const entry = skins.get(album.id) ?? { skin: /** @type {Skin | null} */ (null), used: performance.now(), style, size }
  entry.busy = true
  skins.set(album.id, entry)
  void makeNext()
  // What was there stays on the case until its new look is ready.
  const made = await makeSkin(album, size, 128, style, entry.style === style && entry.size === size ? entry.sum : undefined)
  if (made && entry.skin) freeSkin(entry.skin)
  Object.assign(entry, { skin: made ?? entry.skin, style, size, busy: false, sum: undefined, bare: entry.bare && !made })
  making--
  trimSkins()
  if (wanted.includes(album)) wake()
  if (wanted.length && wanted.every((a) => skins.get(a.id)?.skin)) reached('all in sight have their own')
  void makeNext()
}

/** Lets go of what is past the number kept and out of the picture: those not seen for longest. */
function trimSkins() {
  for (const [id, old] of [...skins].sort((a, b) => a[1].used - b[1].used)) {
    if (skins.size <= keptNow()) break
    if (!old.skin || old.busy || wanted.some((a) => a.id === id)) continue
    freeSkin(old.skin)
    skins.delete(id)
  }
}

/**
 * The card has the prints, and the page a copy for if the card goes: it lets go of those of the discs out of sight, which would
 * be the most that it takes. One that comes back into sight does not get its copy again, on purpose: that would be painting at
 * each stop for a card that hardly ever goes. If it goes, those without a copy have their stand-in until they are painted.
 * A telephone keeps every copy: they are few and small, and it takes the card from a page that is not seen.
 */
function lightenSkins() {
  if (handheld) return
  const keep = keepWhileHidden()
  for (const [id, entry] of skins) {
    if (!entry.skin || entry.busy || entry.bare || keep.has(id)) continue
    const { print, print2, front, label } = entry.skin
    if (!colours.has(id)) colours.set(id, colourOf(print.image.data))
    for (const t of [print, print2, front, label]) if (t) t.image = { data: null, width: t.image.width, height: t.image.height }
    entry.bare = true
  }
}
/** The card came back with nothing, and the page has no copy of these. */
function dropBare() {
  for (const [id, entry] of skins) {
    if (!entry.bare || !entry.skin) continue
    freeSkin(entry.skin)
    skins.delete(id)
  }
}

// The person's choice of skin, for every view, or of the prints' size: what is on the screen is made again, one case after another.
function paintAgain() {
  glimpses?.again()
  dropReady()
  dropNear(() => false)
  const c = state.chosen
  if (c) {
    if (c.finer) freeSkin(c.finer)
    c.finer = null
    void printClose(c)
    // The disc may be another, and the sheet is of its colour.
    if (c.list) c.list.wide = 0
    void fineList()
  }
  wake()
}
onSkinChange(paintAgain)

// Zoomed in, the few cases looked at get finer textures, and lose them when the picture goes back.
const NEAR = { most: 4, print: away || handheld ? CLOSE_PRINT : 2048, spine: 384, list: handheld ? 2048 : 2816 }
/** @type {Map<string, { skin: Skin | null }>} */
const near = new Map()

function dropNear(/** @type {(id: string) => boolean} */ keep) {
  for (const [id, { skin }] of near) {
    if (keep(id)) continue
    if (skin) freeSkin(skin)
    near.delete(id)
  }
}

/** Asks for the finer textures of what is in the middle of the picture, one at a time. */
async function lookNear() {
  // Where they are no finer than those of a case close up, that one has them already.
  if (zoom.toZ < 1.15 || (state.chosen && NEAR.print === CLOSE_PRINT)) return dropNear(() => false)
  const inSight = placed.filter((p) => !p.book).map((p) => ({ id: p.album, at: stage.discAt(p) })).filter(({ at }) => Math.max(Math.abs(at.x), Math.abs(at.y)) < 1.6)
  const ids = [...new Set(inSight.sort((a, b) => Math.hypot(a.at.x, a.at.y) - Math.hypot(b.at.x, b.at.y)).map((p) => p.id))].slice(0, NEAR.most)
  dropNear((id) => ids.includes(id))
  if ([...near.values()].some((n) => !n.skin)) return
  const id = ids.find((id) => !near.has(id))
  const album = albums.find((a) => a.id === id)
  if (!album) return
  const entry = { skin: /** @type {Skin | null} */ (null) }
  near.set(album.id, entry)
  const skin = await makeSkin(album, NEAR.print, NEAR.spine)
  if (near.get(album.id) === entry) {
    entry.skin = skin
    wake()
  } else freeSkin(skin)
  void lookNear()
}

const skinOf = (/** @type {Album} */ album) => {
  const fine = near.get(album.id)?.skin
  if (fine) return fine
  const entry = skins.get(album.id)
  if (entry) entry.used = performance.now()
  return entry?.skin ?? null
}

/** One flat colour. @param {number} r @param {number} g @param {number} b */
const flat = (r, g, b) => skinTexture({ data: new Uint8ClampedArray([r, g, b, 255]), width: 1, height: 1 }, 1)
/**
 * What a phone's cases wear until their own prints are made: the opening and a swipe bring them sooner than that, and
 * without it there was nothing on the screen.
 */
const plain = { translucent: { print: flat(74, 72, 82), label: flat(196, 190, 178), native: 4096 }, classic: { print: flat(205, 208, 213), label: flat(60, 58, 66), front: flat(74, 72, 82), native: 4096 } }
/** And what they wear of their own, small, once it was made: src/glimpses.js. */
const glimpses = handheld && !away ? createGlimpses({
  albums,
  at(slot) {
    const thing = rows.album(slot)
    return volumeOf(thing) ? albums[albumAt(slot, albums.length)] : thing
  },
  look: getSkin,
  list: () => painters.glimpsesOf(albums.map((a) => a.id)),
  read: painters.glimpses,
  make: (album, skin) => new Promise((resolve) => void painters.order(album, { least: 256, most: 256, label: 0, skin, of: madeOf(album), glimpse: true }, resolve)),
  /** @returns {Promise<Skin>} */
  async wear({ cover, spine }, look) {
    const [front, label] = [cover, spine].map((pixels) => skinTexture(pixels, stage.anisotropy))
    const sizes = [cover, spine].map(({ width, height }) => ({ data: null, width, height }))
    await Promise.all([front, label].map((t) => send(t, true)))
    // The card has them: what is here would only take the same again.
    for (const [k, t] of [front, label].entries()) t.source.data = sizes[k]
    return look === 'classic' ? { ...plain.classic, front, label } : { ...plain.translucent, print: front, label }
  },
  free(skin) {
    for (const t of [skin.front ?? skin.print, skin.label]) t.dispose()
  },
  changed(album) {
    if (album && wanted.includes(album) && !skins.get(album.id)?.skin) wake()
    void makeNext()
  }
}) : null
/** What a phone's case wears until its own print is there. @param {Album} album @returns {Skin} */
const meanwhile = (album) => glimpses?.of(album.id) ?? plain[getSkin()]
/** The app has opened: the first covers are there, or it is in sight. */
let opened = false
function tendGlimpses() {
  opened ||= !unread && (!covered || (wanted.length > 0 && wanted.every((a) => skins.get(a.id)?.skin)))
  if (opened && !document.hidden && discsShown()) glimpses?.tend(state.goal, !covered && !making && !hand.down && state.scroll === state.goal)
}

// --- What is on screen ------------------------------------------------------------------------------

/** Each album's own chances, the same every day. @type {Map<string, [number, number, number]>} */
const chances = new Map()
const giveChances = () => things().forEach(({ id }) => {
  if (chances.has(id)) return
  const random = seeded(`${id} place`)
  chances.set(id, [random(), random(), random()])
})
giveChances()
/**
 * The track list inside the lid. `lit`: the line that sounds, the one that did, the one under the hand.
 * @typedef {{ page: number, left: number[], tracks: import('./players/direct.js').Track[], layout: import('./tracklist.js').Layout, folds: import('./tracklist.js').Folds, slide: ReturnType<typeof createSlide>, lengths: number[], ink: import('three').Texture,
 *   wide: number, inks: import('./inks.js').Inks, rolls: number, told: { x: number, y: number } | null, plays: number, bars: ReturnType<typeof createBars>, slid: number, mark: number, lit: { row: number, rect: import('./tracklist.js').Row | null, amount: number }[], over: number }} List `page`: which CD of a case of two it is open at, 0 for one; `left`: how far down it was left at each CD; `slid`: when the person last slid it; `rolls`: whether it slides now, from 0 to 1; `over`: the line under the hand, or the keyboard; `slide`: how far down it the lid shows, when it is longer
 * @typedef {{ album: Album, slot: number | null, out: number, outSpeed: number, asked: boolean, finer: Partial<Skin> | null, kept?: { yaw: number, pitch: number, low: number } | null, list: List | null, listing?: boolean, yaw: number, pitch: number, dyaw: number, dpitch: number,
 *   open: number, openSpeed: number, opening: boolean, settles: boolean, reading: number, words: number, gone: number, tray: ReturnType<typeof createTray> }} Chosen `gone`: how much less it is seen, as another comes through where it is; `slot`: its place on the shelf, null when it has none there; `out`: how far it is from there, 0, to the hand, 1; `asked`: its finer print and its list are on their way, or there; `reading`: how far it has gone to leave room for the lyrics; `words`: how much of them there is
 */
const state = {
  /** The view's id. */
  view: viewOf(query.get('view') ?? remember('view') ?? '').id,
  /** Seconds since the view, or the chosen case, started coming in. */
  since: 0,
  scroll: 0,
  goal: 0,
  /** How fast it goes along, in places a second, and where a throw takes it: anywhere else it goes by steps. */
  speed: 0,
  thrown: /** @type {number | null} */ (null),
  /** Where they lie in rows, how far the picture is below the row in focus, in rows, and how fast that goes. */
  side: 0,
  sideSpeed: 0,
  /** @type {Chosen | null} */
  chosen: null,
  /** The ones on their way back to the shelf, the last first. @type {Chosen[]} */
  back: [],
  /** How far the picture is from that of the shelf, 0, to that of the case taken out, 1. */
  near: 0,
  nearSpeed: 0,
  fade: 1,
  /** What to do once the picture has gone dark. @type {(() => void) | null} */
  then: null
}
/** @type {(Placed & { album: string })[]} */
let placed = []
/** The place on the shelf of each one in `placed`. @type {number[]} */
let slots = []
const now = { playing: false, albumId: /** @type {string | null} */ (null), trackId: /** @type {string | null} */ (null) }
/** `moves`: it carries the picture, and not what is in it, until it lets go; `rolls`: two fingers on a touchpad have it, rows and all; `caught`: it came down on a shelf that was going by, and stopped it; `left`: how far that one still had to go, and `since` when it is caught. */
const hand = { down: false, moves: false, rolls: false, slides: /** @type {boolean | null} */ (null), x: 0, y: 0, far: 0, at: 0, missed: 0, caught: false, left: 0, since: 0, trail: /** @type {{ x: number, y: number, time: number }[]} */ ([]) }
/** Whether the last thing used was the keyboard; `here`: and it is on the shelf, or on what came out of it; `glow`: how much that stands out. */
const keyboard = { used: false, here: false, glow: 0, repeats: false }
const HELD_GLOW = 2.2 // of what is out: close, its plastic gives back a third of the light, so to the eye it is softer than on the shelf
/** The picture's size and place, and where they are going. `asked`: the size the hand asks for, before it stops at a limit. */
const zoom = { z: 1, x: 0, y: 0, toZ: 1, toX: 0, toY: 0, asked: 1 }
/** The size and place that are not in use: the shelf's while a case is out, and those the last case had while it is not. */
const other = { ...zoom }
function swapZoom() {
  const now = { ...zoom }
  Object.assign(zoom, other)
  Object.assign(other, now)
}
const sound = { level: Math.min(1, Math.max(0, Number(remember('volume') ?? 0.8) || 0)), muted: false }
/** Where in the track the arrows are taking the disc, before it gets there. @type {number | null} */
let seeking = null

const EXIT = 0.16 // seconds to go dark between one thing and the next
/** One shelf gives way to another while there is this much light left: at none the screen would be black for a picture. */
const HALF_LIGHT = 0.3
const toward = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ rate, /** @type {number} */ dt) =>
  Math.abs(b - a) < 0.0004 ? b : b + (a - b) * Math.exp(-rate * dt)

// Changing views: each view's share is a spring, so a change of mind half way bends the path
// instead of starting it again. Cases further from the focus live a little in the past.
const LAG = 0.03 // seconds per place
/** How much of the room is seen from top to bottom in the views that are not the Shelf, in centimetres: see standBack. */
const HIGH = 31
let mix = only(state.view)
/** The same before the pace of the eye: what the springs move. */
let mixPulled = mix
let mixSpeed = only()
let clock = 0
/** @type {{ at: number, mix: import('./layouts.js').Mix, shares: import('./rows.js').Shares }[]} */
let trail = []

function settleView() {
  rows.settle()
  mix = mixPulled = only(state.view)
  mixSpeed = only()
  trail = []
}

const serpent = createSerpent()
const wakes = createGesture()
const restful = matchMedia('(prefers-reduced-motion: reduce)')
/** The window's shape. */
const aspect = () => (canvas.clientWidth || 1) / (canvas.clientHeight || 1)
/**
 * Serpent. `head`: the place in the row of the disc that sounds when it wakes, the first of them;
 * `awaits`: the album that was put on for it, until it sounds.
 * @type {{ on: boolean, head: number, ear: ReturnType<NonNullable<import('./players/player.js').Player['ear']>>, awaits: string | null }}
 */
const snake = { on: false, head: 0, ear: null, awaits: null }
/** Discs in the current row, used only by the website's mixed sample shelf. */
const snakeDiscs = () => rows.row().filter((item) => !volumeOf(item))
/** Who is in it, from the lowest notes to the highest. The row goes round, so a small collection fills it too. */
const inSnake = () => {
  if (away && collection === 'all') {
    const list = snakeDiscs()
    if (!list.length) return []
    return Array.from({ length: serpent.room().n }, (_, k) => list[albumAt(snake.head + k, list.length)])
  }
  return Array.from({ length: serpent.room().n }, (_, k) => rows.album(snake.head + k))
}
/** Each cover's own colour, by its album. @type {Map<string, [number, number, number]>} */
const colours = new Map()

/** It comes with what sounds; in silence, it puts on the disc in front and comes with it. */
function callSnake() {
  if (snake.on || snake.awaits || state.chosen || restful.matches || !player.ear || (away ? !discsShown() : collection !== 'music')) return
  if (now.playing) return wakeSnake()
  const item = rows.album(Math.round(state.goal))
  if (away && volumeOf(item)) return
  const { id } = item
  snake.awaits = id
  void (id === now.albumId ? player.resume() : player.play(id))
}
function wakeSnake() {
  const at = away && collection === 'all' ? snakeDiscs().findIndex((a) => a.id === now.albumId) : rows.placeOf(now.albumId)
  if (snake.on || state.chosen || (away ? !discsShown() : collection !== 'music') || !now.playing || at < 0 || restful.matches || !player.ear) return
  // If it is still on its way back, it is the same snake.
  if (!serpent.here()) snake.head = at
  snake.on = true
  beams.warm()
  zoomRest()
  wake()
}
function calmSnake() {
  snake.on = false
  snake.awaits = null
  wake()
}
function deafen() {
  snake.ear?.stop()
  snake.ear = null
}
/** Returns whether it is in the picture, and moves. */
function stepSnake(/** @type {number} */ dt) {
  const { n } = serpent.room()
  if (snake.ear && (snake.ear.n !== n || snake.ear.over())) deafen()
  if (snake.on) snake.ear ??= player.ear?.(n) ?? null
  const all = inSnake()
  const ready = all.length > 0 && all.every((a) => skins.get(a.id)?.skin)
  const moves = serpent.step(dt, { on: snake.on, ready, aspect: aspect(), notes: now.playing && snake.ear ? snake.ear.hear() : null })
  if (!snake.on && !serpent.here()) deafen()
  return moves
}
/** Its discs, where the stage wants them. */
function arrangeSnake() {
  const all = inSnake()
  wanted = [...new Set(all)]
  void makeNext()
  const size = unit(serpent.room())
  const middle = new Vector3(-DISC.x, 0, -DISC.z)
  serpent.discs().forEach((d, k) => {
    const skin = all[k] && skinOf(all[k])
    if (!skin) return
    const quaternion = new Quaternion().setFromEuler(new Euler(d.lean, 0, 0))
    const position = new Vector3(d.x * size, d.y * size, -FAR).add(middle.clone().applyQuaternion(quaternion))
    placed.push({ position, quaternion, skin, open: 0, spin: d.spin, bare: true, album: all[k].id })
    slots.push(snake.head + k)
  })
}
/** The light they stand on. */
function drawBeams() {
  const all = inSnake()
  beams.draw(serpent.discs().map((d, k) => {
    const item = all[k]
    if (!item) return { ...d, colour: /** @type {[number, number, number]} */ ([0.5, 0.5, 0.5]) }
    const { id } = item
    const data = colours.has(id) ? null : skinOf(item)?.print.image.data
    if (data) colours.set(id, colourOf(data))
    return { ...d, colour: colours.get(id) ?? [0.5, 0.5, 0.5] }
  }), serpent.room(), serpent.floor)
}

/**
 * How much of a view may be left to come, by its share, for all to be where it will be within a pixel or two: its spring takes
 * most of a second more to stop altogether, and what is drawn finer at rest waits for that.
 */
const THERE = 0.0012
/** Returns whether any case is still on its way to the view. */
function travel(/** @type {number} */ dt) {
  clock += dt
  // With the system's less motion, a change of view is made at once.
  if (restful.matches) {
    const changes = rows.step(dt) || mix[state.view] !== 1
    if (changes) settleView()
    return changes
  }
  const goal = only(state.view)
  let far = 0
  const next = { ...mixPulled }
  for (const { id: v } of VIEWS) {
    ;[next[v], mixSpeed[v]] = pull(mixPulled[v], mixSpeed[v], goal[v], dt)
    far = Math.max(far, Math.abs(next[v] - goal[v]), Math.abs(mixSpeed[v]))
  }
  if (far < 0.0006) {
    mix = mixPulled = goal
    mixSpeed = only()
  } else {
    mixPulled = next
    mix = pacedTo(next, 'shelf', shelfRows.room().high / HIGH)
  }
  const sorting = rows.step(dt)
  if (far < 0.0006 && !sorting && !trail.length) return false
  trail.push({ at: clock, mix, shares: rows.shares() })
  while (trail.length && clock - trail[0].at > 0.5) trail.shift()
  // No case looks back further than twelve places.
  const looked = trail.filter((s) => s.at >= clock - LAG * 13)
  if (!sorting && looked.every((s) => 1 - (s.mix[state.view] ?? 0) < THERE && s.shares[rows.newest()] === 1)) {
    mix = goal
    mixSpeed = only()
    trail = []
    rows.settle()
  }
  return true
}

/** How it all was a moment ago, for a case that far from the focus. @param {number} o */
function pastFor(o) {
  const at = clock - LAG * Math.min(12, Math.abs(o))
  let i = trail.length - 1
  while (i > 0 && trail[i].at > at) i--
  const a = trail[i]
  const b = trail[i + 1]
  if (!a) return { mix, shares: rows.shares() }
  if (!b || a.at >= at) return a
  const k = (at - a.at) / (b.at - a.at)
  // What was not there yet had no share.
  const between = (/** @type {Record<string, number>} */ p, /** @type {Record<string, number>} */ q) =>
    Object.fromEntries(Object.keys(q).map((key) => [key, (p[key] ?? 0) + (q[key] - (p[key] ?? 0)) * k]))
  return { mix: between(a.mix, b.mix), shares: between(a.shares, b.shares) }
}

/** Milliseconds after sliding the list in which it is still the person's. */
const GOES_ABOUT = 8000
/** What the bars by the song that plays listen with, only while they are there to be seen. AIMP and Android play outside of the page: there they move by themselves. @type {ReturnType<NonNullable<import('./players/player.js').Player['ear']>>} */
let barsEar = null
/** @param {Chosen | null} c */
function hearForBars(c) {
  const wanted = Boolean(c?.opening && c.list && now.playing && !restful.matches && soundingRow(c.list.tracks, c.album.id) >= 0)
  if (barsEar && (!wanted || barsEar.over())) {
    barsEar.stop()
    barsEar = null
  }
  if (wanted) barsEar ??= player.ear?.(BARS) ?? null
}
/** Lights the line that sounds and the one under the hand, and lets go of the others. @param {Chosen} c @param {List} list @param {number} dt */
function lightList(c, list, dt) {
  const sounds = soundingRow(list.tracks, c.album.id)
  const { lit, slide, layout: { rows: lines } } = list
  // The next song comes into view by itself, but not from under who is going about the list.
  if (sounds !== lit[0].row && lines[sounds]) {
    const cd = pageOf(list, sounds)
    // The tray goes with the music to the other CD. While it stays on one, whoever turned to look at the other is let be.
    if (lit[0].row < 0 || pageOf(list, lit[0].row) !== cd) faceDisc(c, cd, lines[sounds])
    else if (cd === list.page && !hand.down && performance.now() - list.slid > GOES_ABOUT) slide.show(lines[sounds], restful.matches)
  }
  const line = (/** @type {number} */ row) => ({ row, rect: lines[row] ? { ...lines[row], width: list.lengths[row] + 0.1 } : null, amount: 0 })
  if (lit[0].row !== sounds) [lit[1], lit[0]] = [lit[0], lit[1].row === sounds ? lit[1] : line(sounds)]
  if (lit[2].row !== list.over && list.over >= 0) lit[2] = line(list.over)
  const goals = [sounds >= 0 ? 1 : 0, 0, list.over >= 0 ? 1 : 0]
  // Under a mouse the rule is fainter than for the keys, which have no arrow to say where they are.
  const mark = keyboard.used ? 1 : 0.45
  // They move while the disc turns, which draws the page anyway: they ask for no picture of their own.
  if (now.playing && sounds >= 0) list.bars.step(dt, barsEar?.hear() ?? null, restful.matches)
  const plays = now.playing ? 1 : 0
  let moving = list.mark !== mark || (sounds >= 0 && list.plays !== plays)
  list.plays = toward(list.plays, plays, 8, dt)
  list.mark = toward(list.mark, mark, 14, dt)
  lit.forEach((l, i) => {
    moving ||= l.amount !== goals[i]
    l.amount = toward(l.amount, goals[i], i === 2 ? 14 : 5, dt)
  })
  return moving
}

// --- The lyrics -------------------------------------------------------------------------------------

/** The bar under what is in the hand, once it is made. The website has a row of its own. @type {ReturnType<typeof createBar> | null} */
let bar = null
const lyrics = createLyrics({
  ask: async (track) => (canRead ? answer(`/api/lyrics/${track}`) : null), // where there is nobody to ask, nobody is
  at: () => seeking ?? player.position()?.at ?? null,
  came() {
    bar?.draw()
    wake()
  }
})
/** Whether the person wants them, also for the next song and tomorrow. */
let reads = remember('lyrics') === 'on'
const verses = createVerses($('guides'), (at) => { if (showsWords()) void player.seek(at).then(wake) }, () => output !== 'aimp')
/** Whether the case close up is the one that sounds, shut: the words go where its lid would open. */
const sounds = (/** @type {Chosen | null} */ c) => c !== null && !c.opening && c.album.id === now.albumId
const showsWords = () => reads && lyrics.now() !== null && sounds(state.chosen)

/** Where the menu is a sheet over the lower half: as in style.css. */
const sheet = matchMedia('(max-width: 600px) and (orientation: portrait)')
/** Shows them, or hides them. Where they cannot be seen, it goes to where they can. */
function toggleLyrics() {
  if (!lyrics.now() || state.then) return
  const c = state.chosen
  reads = !showsWords()
  if (reads) usage.note('feature', 'lyrics')
  remember('lyrics', reads ? 'on' : 'off')
  if (c?.album.id !== now.albumId) return rows.placeOf(now.albumId) < 0 ? goToSounding(true) : choose(slotOf(rows.placeOf(now.albumId)))
  if (c?.opening) return toggleLid() // which is heard by itself
  touches.did(reads ? 'take' : 'back')
  wake()
}

/** The person goes on, or back, in the ones that do not follow the song. @param {1 | -1} by @param {number} [lines] @returns {boolean} whether there was anything to move */
function readOn(by, lines = 6) {
  if (!showsWords() || lyrics.now()?.times) return false
  verses.move(by * lines)
  return true
}

/** Returns whether the case is on its way to leave them room, or back, or they to be seen. @param {Chosen} c @param {number} dt */
function stepLyrics(c, dt) {
  const words = lyrics.now()
  const shows = showsWords()
  if (shows !== wordsOut) {
    wordsOut = shows
    buttonsAway()
    bar?.draw()
  }
  if (shows && words) {
    if (!c.reading || !c.words) verses.bring(words)
    if (verses.has(words)) verses.light(lyrics.line())
  }
  // Between two songs it waits: the next one may have them too.
  const room = shows || (reads && lyrics.asking() && sounds(c) && c.reading > 0) ? 1 : 0
  const seen = shows && verses.has(words) && c.reading > 0.35 ? 1 : 0
  const moving = c.reading !== room || c.words !== seen
  c.reading = room ? Math.min(1, c.reading + dt / 0.6) : Math.max(0, c.reading - dt / 0.5)
  c.words = seen ? Math.min(1, c.words + dt / 0.35) : Math.max(0, c.words - dt / 0.2)
  return moving
}

/** Where the words go: under the case only on a screen that is touched. In a narrow window of a PC they stay at its side. */
const reading = () => readIn(touched ? aspect() : 1)
/**
 * The case goes to the side of its words. They stand as it does when nobody has turned it, and stay so: a hand turns the case, about
 * its own middle. @template {Placed} P @param {P} p the case as it is without them @param {import('three').Quaternion} still how it stands when nobody has turned it @param {Chosen} c @returns {P}
 */
function withWords(p, still, c) {
  if (!c.reading) return p
  const k = eased(c.reading)
  const at = reading()
  const aside = new Quaternion().setFromEuler(new Euler(0, (at.yaw - REST.yaw) * k, 0))
  const words = aside.clone().multiply(still)
  const position = p.position.clone().lerp(new Vector3(at.x, at.y, at.z), k).add(new Vector3(at.pivot * k, 0, 0).applyQuaternion(words))
  return { ...p, position, quaternion: aside.multiply(p.quaternion), pivot: (p.pivot ?? 0) * (1 - k), words }
}
/** Puts them beside their case, wherever it is. */
function placeVerses() {
  const c = state.chosen ?? state.back[0]
  const shut = placed[0]
  const much = c && shut ? c.words * state.fade * c.out : 0
  if (much && reading().stacked) {
    verses.placeStacked()
    return verses.show(much)
  }
  const plane = much && shut?.words ? stage.planeOf({ ...shut, quaternion: shut.words }, { at: [ROOM.left, ROOM.top, 0], right: [1, 0, 0], up: [0, 1, 0], left: 0 }) : null
  if (!plane) return verses.show(0)
  verses.place(plane)
  verses.show(much)
}

/** Returns whether the light on what the keyboard is on is still changing. @param {number} dt */
function stepGlow(dt) {
  const glow = !keyboard.here ? 0 : state.chosen || comics?.holds() ? HELD_GLOW : 1
  const moving = keyboard.glow !== glow
  keyboard.glow = toward(keyboard.glow, glow, 9, dt)
  return moving
}

/** @param {number} dt */
function stepZoom(dt) {
  if (zoom.z === zoom.toZ && zoom.x === zoom.toX && zoom.y === zoom.toY) return false
  // All three at the same pace: so the point under the pointer stays under it all the way.
  zoom.z = toward(zoom.z, zoom.toZ, 9, dt)
  zoom.x = toward(zoom.x, zoom.toX, 9, dt)
  zoom.y = toward(zoom.y, zoom.toY, 9, dt)
  return true
}

/** The picture never shows what is outside of it, and there is always some case in its middle. */
function holdZoom() {
  const { size, y } = normal()
  if (zoom.toZ === size) return void Object.assign(zoom, { toX: 0, toY: y })
  const most = slack(zoom.toZ, farthest())
  const [x0, y0, x1, y1] = stage.extent(state.chosen ? placed.slice(0, 1) : placed)
  const within = (/** @type {number} */ v, /** @type {number} */ from, /** @type {number} */ to) =>
    Math.max(-most, -Math.max(0, to) * zoom.toZ, Math.min(most, -Math.min(0, from) * zoom.toZ, v))
  zoom.toX = within(zoom.toX, x0, x1)
  zoom.toY = within(zoom.toY, y0, y1)
}

/** Moves the closer picture, in half pictures. @param {number} x @param {number} y @param {boolean} [softly] instead of with the hand */
function moveZoom(x, y, softly = false) {
  if (!zooms() || zoom.toZ === normalSize()) return
  const { toX, toY } = zoom
  zoom.toX += x
  zoom.toY += y
  holdZoom()
  if (!softly) {
    zoom.x += zoom.toX - toX
    zoom.y += zoom.toY - toY
  }
  nearSoon()
  wake()
}

/** While the discs go by, the closer picture goes along so that the one in front is in sight, whatever moves them. */
function keepFront() {
  if (state.chosen || !zooms() || zoom.toZ === normalSize() || fingers.pinching()) return
  const [x, y] = spotOf(viewOf(state.view), aspect())
  Object.assign(zoom, { toX: bringing(x, zoom.toZ, zoom.toX), toY: bringing(y, zoom.toZ, zoom.toY) })
  holdZoom()
  nearSoon()
}
/** How many times farther than as the view is framed a hand goes now, across and down. @param {number} [scale] what a pixel across takes, against the view's own @returns {[number, number]} */
function heavy(scale = 1) {
  if (state.chosen || !zooms()) return [1, 1]
  const view = viewOf(state.view)
  const size = Math.max(1, normalSize())
  const [across, down] = strideOf(view, aspect())
  const pull = pullOf(view, aspect(), canvas.clientWidth, canvas.clientHeight)
  return [heavier(zoom.z / size, (across * size * canvas.clientWidth) / 2, pull[0] * (view.rows ? 1 : scale)), heavier(zoom.z / size, (down * size * canvas.clientHeight) / 2, pull[1])]
}
/** How many places a hand takes with each pixel, across and down. @param {number} [scale] as for `heavy` @returns {[number, number]} */
function pullNow(scale = 1) {
  const [pull, [across, down]] = [pullOf(viewOf(state.view), aspect(), canvas.clientWidth, canvas.clientHeight), heavy(scale)]
  return [pull[0] / across, pull[1] / down]
}

/** Of the view that has them, also while going to another. */
const ROWS = Math.max(0, ...VIEWS.map((v) => v.rows ?? 0))
/** Turned while it is close, a case turns about what is being looked at: that point of it stays where it is in the picture. @type {{ point: [number, number, number], x: number, y: number } | null} */
let pin = null
function keepPin() {
  const c = state.chosen
  const turning = c && turns(c) && ((hand.down && !hand.moves) || c.dyaw !== 0 || c.dpitch !== 0)
  if (!turning || zoom.toZ <= 1 || zoom.z !== zoom.toZ || !placed[0]) pin = null
}
/** Before the case turns. */
function pinHere() {
  if (pin || zoom.toZ <= 1 || zoom.z !== zoom.toZ || !placed[0]) return
  const point = stage.lookedAt(placed[0])
  if (!point) return
  const at = stage.inPicture(placed[0], point)
  pin = { point, x: at.x * zoom.z + zoom.x, y: at.y * zoom.z + zoom.y }
}
function followPin() {
  if (!pin) return
  const at = stage.inPicture(placed[0], pin.point)
  const most = zoom.z - 1
  zoom.x = zoom.toX = Math.max(-most, Math.min(most, pin.x - at.x * zoom.z))
  zoom.y = zoom.toY = Math.max(-most, Math.min(most, pin.y - at.y * zoom.z))
}

const CLOSEST = handheld ? 3.5 : 4.5
const COARSE = handheld ? 1.7 : 2.2 // screen pixels for each of the cover's
/** How close some cases can come before the cover of any looks coarse. @param {Placed[]} cases */
function closest(cases) {
  // Edge on, what is looked at is the spine, which is drawn as fine as needed.
  if (!state.chosen && viewOf(state.view).spines) return CLOSEST
  // A larger original cannot add detail past the phone's close-up texture.
  const print = (/** @type {Placed} */ p) => handheld ? Math.min(CLOSE_PRINT, p.skin.native) : p.skin.native
  return Math.max(handheld ? 1.4 : 1.6, Math.min(CLOSEST, ...cases.map((p) => (print(p) * COARSE) / stage.discAt(p).size)))
}

/** The words of a song are beside its case, and not under it: the two are one thing that already fills the window. */
const wordsBeside = () => Boolean(state.chosen?.reading) && !reading().stacked
/** Whether the views are brought closer and farther too: asked for in Settings, and off for who never did. */
let zoomsViews = remember('zoom-views') === 'on'
/** What is taken out and shut is looked at closer or farther, and an open case stays put. The shelf is framed, but for who asked for more. */
const zooms = () => (state.chosen ? turns(state.chosen) : zoomsViews && !state.then && !snake.on && !serpent.here() && !comics?.holds())
/** The farthest that goes: with the words beside a case, no farther than normal. */
const farthest = () => (!state.chosen ? farthestIn(viewOf(state.view), aspect(), normalSize()) : wordsBeside() ? 1 : FARTHEST)
/** What the margin and the rows of buttons take of the window: asked of the page once for each shape of it. @type {Parameters<typeof frameIn>[3] | null} */
let rowsTaken = null
function takenNow() {
  if (rowsTaken) return rowsTaken
  const [over, under] = [$('more').getBoundingClientRect(), $('views').getBoundingClientRect()]
  const side = over.height ? Math.max(0, innerWidth - over.right) : 16
  const top = (over.height ? over.bottom : side + 48) + side
  const now = { side, top, bottom: under.height ? innerHeight - under.top + side : top }
  // Before the buttons are on the page it is a guess, and is asked again.
  if (over.height && under.height) rowsTaken = now
  return now
}
/** How the shelf is framed, whatever is out in front of it. */
const framed = () => frameIn(viewOf(state.view), canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, takenNow(), collection !== 'music')
/** Normal size and place now: a case is taken out to be looked at, and fills the window at 1. */
const normal = () => (state.chosen ? { size: 1, y: 0 } : framed())
const normalSize = () => normal().size

/** How close it can come about some of the cases, by their places, and the one in front. @param {number[]} [places] */
function closestAt(places = []) {
  const front = state.chosen ? 0 : slots.indexOf(Math.round(state.goal))
  return closest([...new Set([...places, front])].flatMap((i) => placed[i] ?? []))
}

/**
 * Brings what is taken out, or the view, closer or further about a point of the picture. @param {number} times @param {number} x @param {number} y from -1 to 1
 * @param {boolean} [held] by fingers, which it follows at once
 * @returns {number} how much of `times` there was room for
 */
function zoomBy(times, x, y, held = false) {
  if (!zooms()) return 1
  const page = [((x + 1) / 2) * canvas.clientWidth, ((1 - y) / 2) * canvas.clientHeight]
  const under = stage.pick(placed, page[0], page[1])
  const was = zoom.asked
  zoom.asked = Math.max(farthest(), Math.min(Math.max(zoom.toZ, closestAt([under])), zoom.asked * times))
  const to = settled(zoom.asked, normalSize())
  zoom.toX = x - ((x - zoom.toX) * to) / zoom.toZ
  zoom.toY = y - ((y - zoom.toY) * to) / zoom.toZ
  zoom.toZ = to
  holdZoom()
  if (held) Object.assign(zoom, { z: zoom.toZ, x: zoom.toX, y: zoom.toY })
  nearSoon()
  wake()
  if (times > 1 && state.chosen) usage.note('feature', 'closer')
  return zoom.asked / was
}

/** To normal size, in the middle. @param {boolean} [atOnce] in the dark, between one thing and the next */
function zoomRest(atOnce = false) {
  const { size, y } = normal()
  Object.assign(zoom, { toZ: size, toX: 0, toY: y, asked: size }, atOnce ? { z: size, x: 0, y } : {})
  nearSoon()
  wake()
}

/** The shelf is as it is framed, also while something is out in front of it. */
function frameShelf() {
  if (!state.chosen) return zoomRest(true)
  const { size, y } = framed()
  Object.assign(other, { z: size, toZ: size, asked: size, x: 0, toX: 0, y, toY: y })
}

let nearTimer = 0
/** Once the hand rests, and the picture is nearly there. */
function nearSoon() {
  clearTimeout(nearTimer)
  nearTimer = window.setTimeout(() => {
    trimSkins()
    void lookNear()
    void fineList()
  }, 260)
}

/** The track list, finer while it is looked at closely. */
async function fineList() {
  const c = state.chosen
  const list = c?.list
  if (handheld && !c?.opening) return // under the lid nobody reads it
  const wide = zoom.toZ > 1.3 ? NEAR.list : c?.list ? listWide() : 0
  if (!c || !list || list.wide === wide) return
  list.wide = wide
  const { ink, ...made } = await paintList(c.album, list.tracks, wide)
  const finer = maskTexture(ink, stage.anisotropy)
  if (state.chosen === c && list.wide === wide) await send(finer)
  if (state.chosen !== c || list.wide !== wide) return finer.dispose()
  list.ink.dispose()
  // With other titles it may be longer, or shorter.
  if (longOf(made.layout) !== longOf(list.layout)) {
    list.slide = createSlide(longOf(made.layout), PRINT.height, made.layout.rows[0]?.y)
    list.left = [0, pagesOf(made.layout)[1] ?? 0]
    list.slide.to(list.left[list.page], true)
  }
  Object.assign(list, { ink: finer, ...made })
  wake()
}

const WHIRL = 1.25 // radians a second: a turn every five, slow enough to read the art
/**
 * The discs that are not at rest. `left`: how far one that no longer plays has to go to be straight;
 * `out`: how far its case stands out of the row, from 0 to 1.
 * @type {Map<string, { spin: number, whirl: number, left: number | null, out: number }>}
 */
const discs = new Map()
const AT_REST = { spin: 0, whirl: 0, left: /** @type {number | null} */ (null), out: 0 }
const discOf = (/** @type {string} */ id) => discs.get(id) ?? AT_REST
const TURN = Math.PI * 2
/** The speed at which a disc coming home slows down to nothing just as it gets there: the last third of a turn, in four seconds. */
const homing = (/** @type {number} */ left) => WHIRL * (left / 1.8) ** (2 / 3)

/**
 * The disc that plays turns, and takes its time to start and to stop. Paused it stays where it is;
 * once another plays, or nothing does, it goes on the same way until its print is straight.
 * @param {number} dt @returns {'still' | 'steady' | 'changing'}
 */
function turnDiscs(dt) {
  if (now.playing && now.albumId && !discs.has(now.albumId)) discs.set(now.albumId, { ...AT_REST })
  /** @type {'still' | 'steady' | 'changing'} */
  let how = 'still'
  for (const [id, disc] of discs) {
    const mine = now.albumId === id
    const plays = mine && now.playing
    const seen = placed.some((p) => p.seen && p.album === id)
    const { whirl, out } = disc
    if (!seen && !mine) {
      discs.delete(id) // nobody sees it
      continue
    }
    disc.out = seen ? toward(out, plays ? 1 : 0, plays ? 1.5 : 1.1, dt) : plays ? 1 : 0
    if (mine) {
      disc.left = null
      if (scratch.follow(disc, dt)) {
        if (seen && how !== 'changing') how = disc.out === out && Boolean(whirl) === Boolean(disc.whirl) ? 'steady' : 'changing'
        continue
      }
      disc.whirl = seen ? toward(whirl, plays ? WHIRL : 0, plays ? 1.5 : 1.1, dt) : plays ? WHIRL : 0
      if (seen) disc.spin = (disc.spin + disc.whirl * dt) % TURN
    } else {
      disc.left ??= (TURN - disc.spin) % TURN
      // Too near to stop in time: once more round.
      if (homing(disc.left) < whirl - 0.02) disc.left += TURN
      disc.whirl = Math.min(toward(whirl, WHIRL, 1.5, dt), homing(disc.left))
      disc.left = Math.max(0, disc.left - disc.whirl * dt)
      if (disc.left < 0.0005) Object.assign(disc, { left: 0, whirl: 0 })
      disc.spin = (TURN - (disc.left % TURN)) % TURN
      if (!disc.left && !disc.out) discs.delete(id)
    }
    if (!seen) continue
    if (disc.whirl !== whirl || disc.out !== out) how = 'changing'
    else if (disc.whirl && how === 'still') how = 'steady'
  }
  return how
}

/** Seconds in which one that goes back is no longer seen, when another comes. */
const GOES = 0.1
/** Moves on the case that comes to the hand, and those that go back. @param {number} dt @returns {boolean} whether any is on its way */
function stepOut(dt) {
  const c = state.chosen
  const goal = c ? 1 : 0
  const to = (/** @type {number} */ at, /** @type {number} */ speed, /** @type {number} */ goal, pace = PACE.out) => restful.matches ? /** @type {[number, number]} */ ([goal, 0]) : come(at, speed, goal, dt, pace)
  const turns = outNow().filter((o) => o.tray.step(dt)).length > 0
  const moving = turns || state.near !== goal || state.back.length > 0 || (c !== null && c.out !== 1)
  ;[state.near, state.nearSpeed] = to(state.near, state.nearSpeed, goal)
  if (c) {
    ;[c.out, c.outSpeed] = to(c.out, c.outSpeed, 1)
    c.gone = Math.max(0, c.gone - dt / GOES)
    // Of those that a held key goes past, only the one it stays at.
    if (!c.asked && (c.out > 0.5 || !keyboard.repeats)) {
      c.asked = true
      void printClose(c)
      void printList(c)
    }
  }
  for (const b of state.back) {
    ;[b.out, b.outSpeed] = to(b.out, b.outSpeed, 0)
    ;[b.open, b.openSpeed] = to(b.open, b.openSpeed, 0, PACE.lid)
    ;[b.yaw, b.dyaw] = to(b.yaw, b.dyaw, 0)
    ;[b.pitch, b.dpitch] = to(b.pitch, b.dpitch, 0)
    // The next one comes through where this one is: before they meet, this one is not seen any more.
    if (!c) b.gone = Math.max(0, b.gone - dt / GOES)
    else if (b.out - c.out < 0.6) b.gone = Math.min(1, b.gone + dt / GOES)
    b.reading = Math.max(0, b.reading - dt / 0.5)
    b.words = Math.max(0, b.words - dt / 0.15)
  }
  if (state.back.some((b) => !b.out)) {
    for (const b of state.back) if (!b.out) letBe(b)
    state.back = state.back.filter((b) => b.out)
    if (!c && !state.back.length) controls()
  }
  return moving
}

let besideWords = false
/** Moves everything but the discs on by dt seconds. Returns whether anything is still moving. */
function step(/** @type {number} */ dt) {
  state.since += dt
  // Each touch move wakes the page. Between them a held case needs no duplicate pictures.
  let moving = (hand.down && !(handheld && state.chosen)) || state.then !== null || state.since < ENTER + 0.8 || state.fade < 1 || state.scroll !== state.goal || state.side !== 0
  if (state.then) {
    state.fade = Math.max(HALF_LIGHT, state.fade - dt / EXIT)
    if (state.fade === HALF_LIGHT) {
      state.then()
      state.then = null
      // They are on their way already: at the very beginning of it a short row is still out of the picture, which would be black.
      state.since = restful.matches ? 60 : ENTER / 2
      if (restful.matches) state.fade = 1
    }
  } else state.fade = Math.min(1, state.fade + dt / EXIT)
  if (state.scroll !== state.goal || state.side) keepFront()
  // With less motion, what is on its way is there.
  // One taken out leaves its place slower than it comes, or it would be swung past the hand.
  const pace = state.goal === state.thrown || state.chosen ? PACE.glide : PACE.step
  ;[state.scroll, state.speed] = restful.matches ? [state.goal, 0] : come(state.scroll, state.speed, state.goal, dt, pace)
  if (!hand.down && !hand.rolls) [state.side, state.sideSpeed] = restful.matches ? [0, 0] : come(state.side, state.sideSpeed, 0, dt, pace)
  keepPin()
  if (stepPick(dt)) moving = true
  if (stepSnake(dt)) moving = true
  if (travel(dt)) moving = true
  if (stepGlow(dt)) moving = true
  if (stepBetween(dt)) moving = true
  if (stepName(dt)) moving = true
  if (stepZoom(dt)) moving = true
  letters = false
  if (comics?.step(dt)) moving = true
  if (stepOut(dt)) moving = true
  const c = state.chosen
  hearForBars(c)
  if (!c) return moving
  if (stepLyrics(c, dt)) moving = true
  if (wordsBeside() !== besideWords) {
    besideWords = !besideWords
    if (zoom.toZ <= 1) zoomRest()
  }
  // The lid comes down once the tray that lay on it is well on its way back: two steps of a hand, and one movement.
  const goal = c.opening || (c.open > 0.9 && c.tray.at > LETS_GO) ? 1 : 0
  if (makeRoom(dt)) moving = true
  moving ||= c.open !== goal
  ;[c.open, c.openSpeed] = restful.matches ? [goal, 0] : come(c.open, c.openSpeed, goal, dt, PACE.lid)
  if (stepTurn(c, dt, { held: hand.down, still: restful.matches })) moving = true
  if (c.list) {
    const lights = lightList(c, c.list, dt)
    const was = c.list.slide.at
    // Its last step too: what is under the mouse is another line, and there is one more picture to light it in.
    const slides = c.list.slide.step(dt) || c.list.slide.at !== was
    if (slides && pointer === 'mouse' && !keyboard.used && !hand.down) reachFor(trackUnder(mouse.x, mouse.y))
    // Of a case that is still only the letters are drawn again, where they go on the finished picture.
    const rolls = slides || performance.now() - c.list.slid < 250 ? 1 : 0
    letters = lights || slides || rolls > 0 || c.list.rolls > 0
    c.list.rolls = toward(c.list.rolls, rolls, rolls ? 14 : 4, dt)
    if (letters && !stage.printsLast()) moving = true
  }
  return moving
}

/**
 * The row each case is in, where they lie in rows, for as long as anything is on its way: at the end
 * of a row it would go on at the other side of the next, in sight of everyone. By layer and place.
 * @type {Map<string, number>}
 */
const held = new Map()
function rowFor(/** @type {string} */ key, /** @type {number} */ o, /** @type {number} */ wider) {
  if (!trail.length || !ROWS) return undefined
  const most = Math.ceil(18 * wider)
  const row = held.get(key) ?? Math.round(Math.max(-most, Math.min(most, o)) / ROWS)
  held.set(key, row)
  return row
}

/** The CD each track of a case of two is on, by the track's id: 0 or 1. @type {Map<string, number>} */
const trackDisc = new Map()
/** Which CD of the album that sounds sounds: the first, until it is known. */
const playingDisc = () => (now.trackId ? trackDisc.get(now.trackId) ?? 0 : 0)
/** Learns which of the two CDs each track of a case is on. @param {string} albumId */
async function learnDiscs(albumId) {
  const tracks = /** @type {import('./discs.js').Tracked[]} */ (await answer(`/api/tracks/${albumId}`).catch(() => []))
  discsOf(tracks).forEach((d, i) => tracks.slice(d.from, d.from + d.count).forEach((t) => trackDisc.set(t.id, Math.min(i, 1))))
  wake()
}
/**
 * What is placed for the discs of a case: one that turns, or for two, which of them does. The disc that sounds is the one that turns.
 * @param {Album} album @param {number} spin where the disc that turns is @param {number} [open] how far the lid is open @param {number} [tray] and its first tray, when the lid is
 */
function discsFor(album, spin, open = 0, tray = 0) {
  if (!isDouble(album)) return { spin }
  const on = now.albumId === album.id ? playingDisc() : 0
  // It comes out after the lid, and as it shuts it goes in before it, never through it.
  const leaf = Math.min(open, tray * eased(Math.max(0, (open - 0.3) / 0.7)))
  return { double: true, playing: on, leaf, spin: on === 0 ? spin : 0, spin2: on === 1 ? spin : 0 }
}

/** Where the bar under a case begins, in pixels from the top; far below when there is none. */
function controlsTop() {
  const row = $('close-up')
  return row.getClientRects().length ? row.getBoundingClientRect().top : Infinity
}
/**
 * What the buttons leave of the window for a case that is open: between those over it and those under it. Of a PC's large window
 * it does not take all, or there would be no table round it. @returns {import('./views/pose.js').Free}
 */
function freeNow() {
  const high = canvas.clientHeight || 1
  const over = Math.max(wordsOut ? corner : 0, ...[$('more'), $('help-button')].filter((e) => e && !e.hidden).map((e) => e.getBoundingClientRect()).filter((r) => r.height).map((r) => r.bottom)) // one that is leaving is still there, and counts no more
  const under = Math.min(high, controlsTop())
  return { top: over / high, bottom: under / high, across: touched ? 0.9 : 0.72, air: handheld ? 16 / high : 0.04 }
}
/** As it was last seen, for asking the page at each picture would have it laid out each time; and where the case has got to on its way there. @type {import('./views/pose.js').Free | undefined} */
let spared
/** @type {import('./views/pose.js').Free | undefined} */
let free
/** How a case that is out is shown in the window as it is now. @param {Album} [album] */
const restNow = (album) => restIn(aspect(), handheld, free, Boolean(album && isDouble(album)), canvas.clientHeight || undefined)
/** A button that comes or goes gives the case less room or more, and it goes there softly. */
function seeRoom() {
  if (spared) return
  free = spared = freeNow()
  const again = () => {
    const now = freeNow()
    if (spared && now.top === spared.top && now.bottom === spared.bottom) return
    spared = now
    wake()
  }
  const rooms = new ResizeObserver(again)
  // The bars of the telephone and of the browser move them and leave them as large as they were.
  new MutationObserver(again).observe(document.documentElement, { attributeFilter: ['style'] })
  for (const id of ['more', 'help-button', 'close-up']) if ($(id)) rooms.observe($(id))
}
/** @param {number} dt @returns {boolean} whether it still goes */
function makeRoom(dt) {
  if (!free || !spared || free === spared) return false
  const [top, bottom] = /** @type {const} */ ([[free.top, spared.top], [free.bottom, spared.bottom]]).map(([a, b]) => a + (b - a) * (1 - Math.exp(-dt * 9)))
  const there = restful.matches || !state.chosen?.open || Math.abs(top - spared.top) + Math.abs(bottom - spared.bottom) < 0.0005
  free = there ? spared : { ...spared, top, bottom }
  return !there
}
let clearing = false
/**
 * A case turned by hand goes no lower behind the buttons than it was: what is not allowed is given up, first for one of its two
 * turns and then for both. Close up, with the zoom, nothing is held, nor on its way to its front as it opens.
 * @param {Chosen} c
 */
function keepClear(c) {
  if (zoom.toZ > 1 || !turns(c)) return void (c.kept = null)
  const rect = canvas.getBoundingClientRect()
  const lowest = () => rect.top + ((1 - (stage.extent(placed.slice(0, 1))[1] * zoom.z + zoom.y)) / 2) * rect.height
  const top = controlsTop()
  let low = lowest()
  const was = c.kept ?? null
  // Only a turn is held: a case that grows as its lid opens is not a case turned by hand.
  if (was && (was.yaw !== c.yaw || was.pitch !== c.pitch) && !mayStay({ low, was: was.low, top })) {
    const [yaw, pitch] = [c.yaw, c.pitch]
    clearing = true
    try {
      for (const [y, p] of [[yaw, was.pitch], [was.yaw, pitch], [was.yaw, was.pitch]]) {
        Object.assign(c, { yaw: y, pitch: p })
        arrange()
        low = lowest()
        if (mayStay({ low, was: was.low, top })) break
      }
    } finally { clearing = false }
    if (c.yaw !== yaw) c.dyaw = 0
    if (c.pitch !== pitch) c.dpitch = 0
  }
  c.kept = { yaw: c.yaw, pitch: c.pitch, low }
}
/** A window of little height, in pixels, as in the style sheet. */
const LOW = 480
/** What the controls leave free for the Shelf, and the window it was measured in. It is measured again as they or the window change, and not for each picture. */
const between = {
  of: '', /** From the feet to the name, and from there to the bar, in pixels. */ name: 0, now: /** @type {import('./views/shelf.js').Free | undefined} */ (undefined),
  /** What the bar that offers to go on takes over the views, of the height of the page, and how much of that it has now, from 0 to 1. */
  takes: 0, much: mayOffer ? 1 : 0, speed: 0
}
/**
 * The controls keep a margin to the edge of the page. The Shelf keeps the same one to them, and its name the same one to the bar and to what it is the name of:
 * half of it where there is little height, as on a telephone that lies down.
 * It counts on them also while they are out of sight: it does not move as they come and go.
 */
function betweenControls() {
  const now = measuredBetween()
  return now && between.much ? { ...now, under: now.under + between.takes * between.much } : now
}
/**
 * What the bar offers over the views has its place under the Shelf too, from before it comes, and while one is out. Once there is nothing to offer the Shelf comes down to where it is without it.
 * @param {number} dt @returns {boolean} whether it is on its way
 */
function stepBetween(dt) {
  const goal = offer || mayOffer ? 1 : 0
  if (between.much === goal) return false
  ;[between.much, between.speed] = restful.matches || !spinesSeen() ? [goal, 0] : come(between.much, between.speed, goal, dt, PACE.step)
  return between.much !== goal
}
function measuredBetween() {
  const [wide, high] = [canvas.clientWidth, canvas.clientHeight]
  const of = `${wide} ${high}`
  if (between.of === of) return between.now
  const [top, foot, name] = [$('more'), document.getElementById('foot') ?? $('views'), document.getElementById('front-name')].map((e) => e?.getBoundingClientRect())
  // While something else has their place they have none: what was last known stays.
  if (!top?.height || !foot?.height || !high) return between.now
  between.of = of
  const margin = wide - top.right
  between.name = high <= LOW ? margin / 2 : margin
  // Before it is there, and while the bar is that of what is out, it is as high as the views, and 8 pixels over them.
  const offers = offered() ? $('close-up').getBoundingClientRect() : null
  between.takes = (offers?.height ? foot.top - offers.top : foot.height + 8) / high
  // The window's own bar takes them down for as long as it is out.
  const from = parseFloat(document.documentElement.style.getPropertyValue('--bar')) ? margin : top.top
  return (between.now = { over: (from + top.height + margin) / high, under: (high - foot.top + 2 * between.name + (name?.height ?? 0)) / high, beside: margin / wide })
}
/** The shelf, whose things touch: where each is depends on how thick the ones before it are. */
const shelfRows = createShelfRows({
  row: () => rows.row(), count: shelfRowsFrom(remember('shelf-rows')), aspect, normal: () => shelfSize(aspect()), free: betweenControls, sized: () => comics?.sized() ?? 0,
  double: isDouble,
  takes(album) {
    const volume = volumeOf(album)
    return (volume && comics?.takes(volume)) || null
  }
})
const isShelf = () => state.view === 'shelf'
/** Whether anything is there, or on its way there or from there. */
const spinesSeen = () => isShelf() || mix.shelf !== 0 || trail.some((s) => s.mix.shelf !== 0)
const footing = createFooting()
/** How far back the shelf goes for the one that is out, in centimetres. */
let shelfAside = 0
/** The colour of each disc's spine that was seen today. @type {Map<string, [number, number, number]>} */
const spineTints = new Map()
/** That of one, or a quiet one, the same for all of whoever made it, until its own is seen. @param {Album} album @param {Skin | null} skin its own, if it is there */
function spineTint(album, skin) {
  if (skin?.label.image.data && !spineTints.has(album.id)) spineTints.set(album.id, meanOf(/** @type {any} */ (skin.label.image)))
  return spineTints.get(album.id) ?? quietOf(album.artist)
}
// The words of the spines, while their covers are on their way. `wide` and `high` go by steps: they are not drawn again for each size of the window.
const titlePainters = createTitlePainters(handheld ? 1 : 2)
/** @typedef {{ id: string, of: string, words: import('./title-painter.js').Words }} Title */
/** @typedef {{ texture: import('three').DataTexture, there: boolean, skin: Skin | null, look: string }} Titled */
/** @param {{ width: number, height: number, data: Uint8ClampedArray<ArrayBuffer> }} drawn @returns {Titled} */
function wearTitle(drawn) {
  const worn = { texture: skinTexture(drawn, stage.anisotropy), there: false, skin: null, look: '' }
  // About as large as it is seen, so there is no smaller one to make: hundreds of those hold the card back.
  Object.assign(worn.texture, { generateMipmaps: false, minFilter: LinearFilter })
  const { width, height } = drawn
  void send(worn.texture, true).then(() => {
    // The card has it: what is here would only take the same again.
    worn.texture.source.data = { data: null, width, height }
    worn.there = true
    wake()
  })
  return worn
}
/** @type {ReturnType<typeof createTitles<Title, Titled>>} */
const titles = createTitles({
  wear: wearTitle, free: ({ texture }) => texture.dispose(), came: wake, few: 12, lanes: handheld ? 2 : 4, most: handheld ? 160 : 450, draw: (some) => titlePainters.draw(some.map(({ words }) => words))
})
const sizeFor = (/** @type {number[]} */ steps, /** @type {number} */ much) => steps.find((n) => n >= much) ?? steps[steps.length - 1]
/** @param {readonly number[]} light a colour as light @returns {[number, number, number]} and as a screen says it */
const said = (light) => /** @type {[number, number, number]} */ (light.map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))))
/** What the words of one are drawn from, or nothing where it has its own already. @param {Album} album @param {number} dots how many pixels a centimetre of the shelf takes @returns {Title[]} */
function titleOf(album, dots) {
  const volume = volumeOf(album)
  if (volume) {
    const words = comics?.wordsOf(volume)
    const high = sizeFor([192, 288, 416, 576, 800], dots * (comics?.takes(volume).tall ?? 26))
    return words ? [{ id: album.id, of: `${words.of} ${high}`, words: { ...words, colour: said(comics?.tint(volume) ?? [0.05, 0.05, 0.05]), high } }] : []
  }
  if (skins.get(album.id)?.skin || glimpses?.of(album.id)) return []
  const wide = sizeFor([20, 28, 40, 56, 80], dots * 1.2)
  return [{ id: album.id, of: `${madeOf(album)} ${wide}`, words: { album, colour: said(spineTint(album, null)), wide } }]
}
/**
 * The shelf's things in the order they are made: where it is going, the nearest to that first, and then what is still seen on the way there.
 * @param {ReturnType<typeof rows.inReach>} seen from the one in front @param {number} wider
 */
function whereItGoes(seen, wider) {
  if (!travels()) return seen
  const there = rows.inReach(state.goal, ...shelfRows.reach(state.goal, 0, wider)).sort((a, b) => Math.abs(a.slot - state.goal) - Math.abs(b.slot - state.goal))
  const slots = new Set(there.map(({ slot }) => slot))
  return [...there, ...seen.filter(({ slot }) => !slots.has(slot))]
}
/** Asks for the words of what is on the shelf, or will be: a row more to each side is there before it is gone to. @param {{ slot: number, album: Album }[]} nearest the first ones first */
function wantTitles(nearest) {
  if (!isShelf() || !nearest.length) return titles.drop()
  titlePainters.ready()
  const { high, rows: many } = shelfRows.room()
  // By the screen's own pixels: how finely it is drawn changes as it moves, and the words would be drawn again each time.
  const dots = ((canvas.clientHeight * devicePixelRatio) / high) * Math.max(1, shelfZoom().toZ)
  const at = nearest.map(({ slot }) => slot)
  const [first, last] = [Math.min(...at), Math.max(...at)]
  const more = Math.ceil((last - first + 1) / many)
  // On the way there is enough to do with where it stops.
  const beyond = travels() ? [] : Array.from({ length: 2 * more }, (_, i) => rows.album(i % 2 ? first - (i + 1) / 2 : last + 1 + i / 2))
  const all = [...new Set([...nearest.map(({ album }) => album), ...beyond])]
  titles.want(all.flatMap((album) => (album ? titleOf(album, dots) : [])))
}
/** What a disc wears with only its words. @param {string} id @returns {Skin | null} */
function titledSkin(id) {
  const one = titles.of(id)
  if (!one?.there) return null
  if (one.look !== getSkin()) Object.assign(one, { look: getSkin(), skin: { ...plain[getSkin()], label: one.texture } })
  return one.skin
}
/**
 * How much one is on its feet already, from 0 to 1. On the way from another view it is still in the air, and its shade would be a line on the floor with nobody over it.
 * @param {Placed} p @param {ReturnType<typeof footOf>} at
 */
function landed({ position, scale, book }, at) {
  const under = (book ? book.box.min.y : -6.25) * (scale?.y ?? 1)
  // How far in it stands is not the same for all: what counts is what is farther than that.
  const deep = Math.max(0, Math.abs(position.z + DEEP - at.z - at.comes) - 4)
  const off = Math.hypot(position.x - at.x, position.y + under - at.y - at.lift, deep)
  return 1 - eased(Math.min(1, Math.max(0, (off - 0.4) / 2.6)))
}
/** What is seen under the things of the shelf, as much as they are there. */
function feetNow() {
  const much = spinesSeen() && !serpent.here() ? mix.shelf ** 3 * easeOut(state.since / ENTER) ** 3 * (1 - state.near) : 0
  if (much < 0.004 || rows.changing()) return null
  return footing.under(placed.flatMap((p, i) => {
    if (!p.seen && p.seen !== undefined || comics?.isOut(slots[i]) || p.out !== undefined) return []
    const o = slots[i] - state.scroll
    const at = footOf(o, { chance: [0.5, 0.5, 0.5], slot: slots[i], side: state.side, line: standsAt({ layer: rows.newest(), slot: slots[i], o }) })
    at.z -= shelfAside // what they stand on goes back with them
    return [{ ...at, colour: /** @type {[number, number, number]} */ (p.tint ?? spineTints.get(p.album) ?? [0.05, 0.05, 0.05]), much: much * landed(p, at) }]
  }), shelfRows.room().high)
}
/** Where the shelf ends in the picture, as much as it is there. While one is out it is seen from as much farther as it goes back. They are the row's: one that is alone in the hand has none, or it would lose its edges to them. */
function endsNow() {
  const much = mix.shelf ** 2
  if (much < 0.004) return null
  const { frame, back } = shelfRows.room()
  return { ...frame, across: (frame.across * back) / (back + shelfAside), far: frame.far + shelfAside, much, normal: shelfSize(aspect()) }
}
/** How much one stands out from the shelf, as the one in front. @param {number} slot */
function litAt(slot) {
  const o = slot - state.scroll
  if (Math.abs(o) >= 1 || mix.shelf < 0.01 || state.near || rows.changing() || serpent.here()) return 0
  return mix.shelf * (footOf(o, { chance: [0.5, 0.5, 0.5], slot, side: state.side, line: standsAt({ layer: rows.newest(), slot, o }) }).lift / shelfRows.room().rise)
}
/** @param {number} n */
function askShelfRows(n) {
  if (n === shelfRows.count()) return
  shelfRows.ask(n)
  remember('shelf-rows', String(n))
  wake()
}
/** Where one stands on it. @param {{ layer: number, slot: number, o: number }} l */
function standsAt({ layer, slot, o }) {
  const items = rows.rowOf(layer)
  const key = `shelf ${layer} ${slot}`
  return shelfRows.stands(items, albumAt(slot, items.length), slot, o, (row) => {
    if (!trail.length) return row
    held.set(key, held.get(key) ?? row)
    return Number(held.get(key))
  })
}

/** Where a case goes on the shelf. @param {ReturnType<typeof rows.inReach>[number]} each @param {number} fov the lens now @param {number} wider @param {number} [since] */
function poseOnShelf({ album, at }, fov, wider, since = state.since) {
  const { mix: parts, shares } = pastFor(at.reduce((sum, { o, share }) => sum + share * Math.min(12, Math.abs(o)), 0))
  const chance = chances.get(album.id) ?? [0.5, 0.5, 0.5]
  const volume = volumeOf(album)
  const rtl = Boolean(volume && comics?.rtl(volume))
  const touching = spinesSeen()
  const pose = poseAmong(
    at.map((l) => ({
      share: shares[l.layer] ?? 0,
      pose: () => poseBetween(parts, l.o, since, fov, { chance, slot: l.slot, side: state.side, light, row: rowFor(`${l.layer} ${l.slot}`, l.o, wider), wider, rtl, tall: aspect() < ACROSS, ...(touching ? { line: standsAt(l) } : {}) })
    })),
    chance[0]
  )
  pose.position.z -= through().back
  const { out } = discOf(album.id)
  if (out) pose.position.add(new Vector3(...[0, 1, 2].map((axis) => out * share(parts, (v) => v.out?.[axis] ?? 0))))
  return pose
}

/** From here on the shelf behind a case that is out is not seen, and not drawn. */
const DARK = 0.996
/** How much of its way to the hand a case goes straight on before it turns: what is beside it on the shelf is that near. */
const STRAIGHT_ON = 0.14
/** Smooth at both ends, from 0 to 1. @param {number} t */
const eased = (t) => t * t * (3 - 2 * t)
/**
 * A case that is out, on its way from its place on the shelf to the hand or back, or in the hand. It goes in the lens of now: its
 * place in the hand is taken from the plane that lens looks at, as the shelf's are.
 * @param {Chosen} c @param {number} fov @returns {Placed & { album: string }}
 */
function placeOut(c, fov) {
  const skin = skinOf(c.album) ?? meanwhile(c.album)
  const { open: o, out: k } = c
  const { tall, roll, y, up, lens } = restNow(c.album)
  const place = withWords({
    position: new Vector3(REST.shut.x, mixed(up, y, o), REST.shut.z + (REST.open.z - REST.shut.z) * o),
    quaternion: restTurn(o, roll, c.pitch, c.yaw),
    skin: near.get(c.album.id)?.skin ?? { ...skin, ...c.finer, ...(c.finer ? { front: c.finer.front, print2: c.finer.print2 } : {}) },
    open: o,
    ...discsFor(c.album, discOf(c.album.id).spin + roll * o, o, c.tray.at), // what is on the disc stays upright
    tall,
    album: c.album.id,
    list: c.list,
    focus: keyboard.glow,
    pivot: REST.open.x * o
  }, restTurn(o, roll), c)
  if (k === 1 && state.near > DARK) return place
  place.position.z += standBack(mixed(lens, CLOSE_UP, c.reading)) - standBack(fov)
  const home = homeOf(c, fov)
  if (home) {
    const { position, quaternion } = home
    // It comes out towards the eye before it turns, as a hand takes it from between the others.
    place.position.lerpVectors(position, place.position, evenWay(k, -position.z, -place.position.z)).z += 7 * Math.sin(Math.PI * k) * (1 - k)
    place.quaternion.copy(quaternion.clone().slerp(place.quaternion, eased(Math.max(0, (k - STRAIGHT_ON) / (1 - STRAIGHT_ON)))))
    place.pivot = (place.pivot ?? 0) * k
  } else place.position.z -= 40 * (1 - k)
  // Over a shelf that is not seen, it comes out of the dark and goes back to it.
  const dark = Math.min(1, k / 0.45)
  return { ...place, out: k, fade: (home ? mixed(1, dark, state.near) : dark) * (1 - c.gone) }
}
/** Its place on the shelf, wherever that is; null when the shelf has none for it. @param {Chosen} c @param {number} fov */
function homeOf({ slot, album }, fov) {
  if (slot === null) return null
  const each = rows.inReach(slot, 0, 0).find((e) => e.slot === slot && e.album === album)
  return each ? poseOnShelf({ ...each, at: each.at.map((l) => ({ ...l, o: l.o + slot - state.scroll })) }, fov, widerNow()) : null
}
/** Moments of the shelf's coming in, in seconds. */
const COMING_IN = [0, 0.25, 0.5]
function arrange() {
  placed = []
  slots = []
  const c = state.chosen
  const view = seenNow()
  const outs = c ? [c, ...state.back] : state.back
  for (const each of outs) placed.push(placeOut(each, view.fov))
  slots.push(...outs.map((each) => each.slot ?? Math.round(state.goal)))
  if (c) followPin()
  if (state.near > DARK) {
    // Phone controls are temporary overlays. In landscape even the resting lid
    // reaches behind them, so using them as a stop can block the entire turn.
    if (c?.out === 1 && !handheld && !clearing) keepClear(c)
    if (c && !wanted.includes(c.album)) {
      wanted = [c.album, ...wanted]
      void makeNext()
    }
    return
  }
  if (serpent.here()) return arrangeSnake()
  const seen = VIEWS.filter(({ id: v }) => v === state.view || mix[v] !== 0 || trail.some((s) => s.mix[v] !== 0))
  // While the order changes the reach is always the same, so no disc on its way is left out, or let in, half way.
  // Farther than normal more of the row comes into the picture, from the start of the way there.
  const wider = widerNow()
  const [before, after] = [0, 1].map((side) => Math.max(...(rows.changing() ? VIEWS : seen).map((v) => (v.id !== 'shelf' ? reachOf(v, light, wider) : spinesSeen() ? shelfRows.reach(state.scroll, state.side, wider) : [0, 0])[side])))
  const { fov } = view
  if (!trail.length) held.clear()
  const beside = isShelf() ? 0 : (viewOf(state.view).rows ?? 0) * state.side
  // Rows away from the one in focus, it is those round the picture that are drawn, and not all from there to here.
  const reach = /** @type {[number, number]} */ ([before - beside, after + beside])
  // A volume that is out is drawn wherever the shelf is.
  for (const slot of comics?.outAt() ?? []) {
    reach[0] = Math.max(reach[0], state.scroll - slot)
    reach[1] = Math.max(reach[1], slot - state.scroll)
  }
  const inReach = rows.inReach(state.scroll, ...reach).filter(({ slot, album }) => !outs.some((o) => o.slot === slot && o.album === album))
  // The ones nearest the focus are made first.
  const middle = state.scroll + beside
  const byFocus = [...inReach].sort((a, b) => Math.abs(a.slot - middle) - Math.abs(b.slot - middle))
  /** @type {Map<(typeof inReach)[number], import('./layouts.js').Pose>} */
  const posed = new Map(handheld ? inReach.map((each) => [each, poseOf(each)]) : [])
  if (handheld) stage.lookFrom(view)
  // A phone's window is narrow: it loads what is seen through it, or soon will be, and not all in reach.
  // What soon could be seen is a margin round the picture: in the cases' size, which farther off is smaller.
  const margin = 0.3 * Math.min(1, shelfZoom().z)
  const soon = (/** @type {(typeof inReach)[number]} */ each) => stage.inFrame(/** @type {import('./layouts.js').Pose} */ (posed.get(each)), margin)
  // Under the signature there is time for those that will only pass as the shelf comes in, after the others.
  const passes = handheld && covered && !restful.matches ? byFocus.filter((each) => !soon(each) && COMING_IN.some((t) => stage.inFrame(poseOf(each, t), 0))) : []
  const nearest = handheld ? [...byFocus.filter(soon), ...passes] : isShelf() ? whereItGoes(byFocus, wider) : byFocus
  wanted = [...new Set([...outs.map((o) => o.album), ...(snake.on ? inSnake() : []), ...nearest.flatMap(({ album }) => (volumeOf(album) ? [] : [album]))])]
  if (comics && collection !== 'music') {
    // As it goes, those it comes to; still, some at each side.
    const way = Math.sign(state.goal - state.scroll)
    const at = nearest.map(({ slot }) => slot)
    const beyond = (/** @type {number} */ k) => rows.album(k > 0 ? Math.max(...at) + k : Math.min(...at) + k)
    const next = at.length ? Array.from({ length: isShelf() ? 4 * AHEAD : AHEAD }, (_, i) => beyond(way ? way * (i + 1) : i % 2 ? -(i + 1) / 2 : i / 2 + 1)) : []
    const volumes = (/** @type {(Album | null | undefined)[]} */ all) => [...new Set(all.flatMap((album) => (album && volumeOf(album)) || []))]
    comics.want(volumes(nearest.map(({ album }) => album)), volumes(next), isShelf(), !travels(), stage.finest() / shelfRows.room().high)
  }
  wantTitles(nearest)
  if (!state.scroll && !state.goal && state.view === VIEWS[0].id) for (const { slot } of nearest) first.add(slot)
  if (handheld && state.scroll === state.goal) atRest = nearest.filter((each) => stage.inFrame(/** @type {import('./layouts.js').Pose} */ (posed.get(each)), 0)).map(({ slot }) => slot - Math.round(state.goal))
  void makeNext()
  tendGlimpses()
  const waiting = new Set(handheld ? nearest : [])
  // While one is taken out, the rest make room for it.
  const out = comics?.away() ?? 0
  comics?.look({ fov: lensFor(lensAt(mix), aspect(), through().wide), aspect: aspect() })
  let aside = 0
  shelfAside = 0
  if (out || state.near) {
    for (const each of inReach) if (!posed.has(each)) posed.set(each, poseOf(each))
    // As far back as it has to be for none to stand in front of it. From the Shelf most of that is at once, before the one that is out turns, or it would turn into those it touched.
    const nearest = Math.max(...[...posed].flatMap(([{ slot }, { position }]) => (comics?.isOut(slot) ? [] : [position.z])))
    const behind = (/** @type {number} */ depth) => Math.max(20, nearest - depth + 14)
    aside = Math.max(out && comics ? out * behind(comics.depth()) : 0, state.near ? mixed(state.near, 1 - (1 - state.near) ** 3, mix.shelf) * behind(REST.shut.z + standBack(restNow(c?.album).lens) - standBack(fov)) : 0)
    shelfAside = aside
  }
  /** @param {(typeof inReach)[number]} each @param {number} [since] */
  function poseOf(each, since) {
    return poseOnShelf(each, fov, wider, since)
  }
  for (const each of inReach) {
    const { album, slot } = each
    const { id } = album
    const volume = volumeOf(album)
    if (volume) {
      const it = comics?.place(volume, slot, posed.get(each) ?? poseOf(each), mix, slot === Math.round(state.goal) ? keyboard.glow : 0, aside)
      if (!it) continue
      placed.push({ ...it, lit: comics?.isOut(slot) ? 0 : litAt(slot), tint: comics?.tint(volume), skin: PAPER, open: 0, spin: 0, album: id })
      slots.push(slot)
      continue
    }
    const own = skinOf(album)
    const words = own || !spinesSeen() ? null : glimpses?.of(id) ?? titledSkin(id)
    const skin = own ?? words ?? (waiting.has(each) || isShelf() ? meanwhile(album) : null) // on the shelf one that is missing would be a gap
    if (!skin) continue
    const pose = posed.get(each) ?? poseOf(each)
    pose.position.z -= aside
    placed.push({ ...pose, skin, open: 0, lit: litAt(slot), ...(spinesSeen() ? { tint: spineTint(album, own), waits: !own && !words } : {}), ...discsFor(album, discOf(id).spin), album: id, focus: slot === Math.round(state.goal) ? keyboard.glow : 0 })
    slots.push(slot)
  }
}

/** For what asks a volume for a disc's skin: how many pixels its cover has. @type {Skin} */
const PAPER = { ...plain.classic, native: 1000 }
/** How the views are seen now: in a window much taller than wide, through a tall window of their own picture. */
const through = () => windowOn(mix, aspect())
const WHOLE = { z: 1, x: 0, y: 0 }
const mixed = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) => a + (b - a) * t
/** The shelf's own size and place, whichever is in use. */
const shelfZoom = () => (state.chosen ? other : zoom)
/** How many times more than at normal size is seen of the shelf, now or where it is going. */
function widerNow() {
  const { z, x, y, toZ, toX, toY } = shelfZoom()
  return Math.max(seenBy({ z, x, y }), seenBy({ z: toZ, x: toX, y: toY }))
}
/**
 * What the eye sees now: the shelf, the case taken out, or what is between them, for the picture goes from one to the other
 * as the case does. @returns {{ fov: number, wide: number, zoom: import('./stage.js').Zoom, slide: number, lift: number, dusk: number }}
 */
function seenNow() {
  const shelf = shelfView()
  const c = state.chosen ?? state.back[0]
  if (!c || !state.near) return shelf
  const rest = restNow(c.album)
  const { z, x, y } = state.chosen ? zoom : other
  const [k, lens] = [state.near > DARK ? 1 : state.near, mixed(rest.lens, CLOSE_UP, c.reading)]
  // By how much more the narrow window sees, which is what the eye sees change.
  const more = (/** @type {number} */ wide) => Math.max(1, wide / aspect())
  const wide = more(mixed(mixed(rest.shut, rest.wide, c.open), reading().wide, c.reading))
  return {
    fov: lensBetween(shelf.fov, lens, k), wide: mixed(more(shelf.wide), wide, k) * aspect(), slide: shelf.slide * (1 - k), lift: shelf.lift * (1 - k), dusk: Math.max(shelf.dusk, state.near),
    zoom: { z: mixed(shelf.zoom.z, z, k), x: mixed(shelf.zoom.x, x + serpent.view().moved, k), y: mixed(shelf.zoom.y, y, k) }
  }
}
/** The shelf, as the stage is asked for it. */
function shelfView() {
  const zoom = shelfZoom()
  // A volume is read as large as the window, whatever the shelf's size and place were.
  // That goes with it evenly: at another pace than its own, it would rush at first and then come back a little.
  const out = Math.max(0, comics?.turned() ?? 0)
  return { fov: lensAt(mix), wide: through().wide, zoom: { z: mixed(zoom.z, 1, out), x: mixed(zoom.x + serpent.view().moved, 0, out), y: mixed(zoom.y, 0, out) }, slide: through().x * (1 - out), lift: share(mix, (v) => v.lift?.() ?? 0) * (1 - out), dusk: comics?.away() ?? 0 }
}
/** What is over the shelf comes with the first of what is on it. */
function dress() {
  if (!document.body.classList.contains('bare')) return
  document.body.classList.remove('bare')
  hud.come(greeting)
}
/**
 * Closer than it comes, what is out can reach the buttons of a telephone: those go away while it is under them, and there is
 * nothing over what is being looked at. The bottom edge brings it back to its size, with all of them: `hudBring`.
 */
const BUTTONS = ['more', 'search-button', 'help-button', 'fresh', 'close-up'].map((id) => document.getElementById(id)).filter((e) => e !== null) // the website has not all of them
/** Pixels: into a button, for it to go, and around it, for it to come back. Without the difference it would come and go at the edge. */
const REACHES = -3
const CLEARS = 6
/** Pixels from one point looked at to the next: a case has no corner so thin that it fits between two. */
const APART = 14
function uncover() {
  if (!handheld) return
  const closer = state.chosen ? zoom.z : inHand() ? comics?.closeness() ?? 1 : 1
  const out = closer > 1.001 ? placed[state.chosen ? 0 : slots.findIndex((slot) => comics?.isOut(slot))] : undefined
  for (const e of BUTTONS) e.classList.toggle('aside', Boolean(out && reaches(out, e)))
  const away = BUTTONS.some((e) => e.classList.contains('aside'))
  if (away === document.body.classList.contains('covered')) return
  document.body.classList.toggle('covered', away)
}
/** @param {Placed} c @param {HTMLElement} e */
function reaches(c, e) {
  const { left, top, width, height } = e.getBoundingClientRect()
  if (!width) return false
  const more = e.classList.contains('aside') ? CLEARS : REACHES
  const [w, h] = [width + 2 * more, height + 2 * more]
  const [across, down] = [Math.ceil(w / APART), Math.ceil(h / APART)]
  for (let i = 0; i <= across; i++) for (let j = 0; j <= down; j++) if (stage.covers(c, left - more + (w * i) / across, top - more + (h * j) / down)) return true
  return false
}

/** @param {boolean} [onlyDiscs] when nothing else moved since the last picture */
function render(onlyDiscs = false) {
  arrange()
  applyWear(placed)
  if (serpent.here()) {
    stage.draw(placed, { fov: lens(serpent.room()), wide: 0, fade: 1, close: 0, bend: 0, dim: 0, flat: 1, zoom: WHOLE, live: running })
    drawBeams()
  } else {
    const { light: lit } = serpent.view()
    const alone = state.near > DARK
    const open = (state.chosen ?? state.back[0])?.open ?? 0
    const view = seenNow()
    stage.draw(placed, { ...view, ...(alone ? { dusk: 0 } : {}), fade: state.fade * lit, close: alone ? 1 : 0, bend: open, dim: alone ? 0 : share(mix, (v) => v.dim ?? 0), flat: alone ? 0 : share(mix, (v) => (v.rows ? 1 : 0)), live: running, rests: standing, feet: feetNow(), frame: alone ? null : endsNow(), stands: mix.shelf > 0.5, trip: plasticTrip(state.view, mix, trail) }, onlyDiscs ? placed.filter((p) => discOf(p.album).whirl) : undefined)
  }
  if (!onlyDiscs) uncover()
  glass.draw(state.scroll - state.goal)
  if (placed.length && !covered) dress()
  if (onlyDiscs) return
  placeGuides()
  nameFront()
  placeVerses()
}

const frontName = {
  ...createFrontName(), now: { slot: 0, much: 0, aside: 0 }, was: 0, id: '',
  /** Where there is room for it in the picture: looked for as the shelf stops, and not for each picture. */
  room: { key: '', y: 0, fits: false }
}
/** @param {number} dt @returns {boolean} whether it goes on by itself */
function stepName(dt) {
  const { moving, ...now } = frontName.step({ scroll: state.scroll, goal: state.goal, moved: state.scroll - frontName.was, dt })
  Object.assign(frontName, { was: state.scroll, now })
  return moving && state.view === 'shelf'
}
/** Under the feet of the one in front, as far from them as it is from the bar at least. @param {HTMLElement} e */
function roomForName(e) {
  const under = (offered() ? $('close-up') : $('foot')).getBoundingClientRect()
  const foot = (1 - (shelfRows.room().frame.low * zoom.z) / normalSize() - zoom.y) * 0.5 * canvas.clientHeight
  const { height } = e.getBoundingClientRect()
  // Seen closer or farther there is less room, or more: it is then half way.
  return { y: Math.min(foot + between.name + height / 2, (foot + under.top) / 2), fits: under.top - foot >= height + 2 * 8 }
}
/** How much the shelf is there, where the one in front is: as much as the last of those round it. @param {number} slot */
function frontLanded(slot) {
  let least = slots.includes(slot) ? 1 : 0
  for (const [i, p] of placed.entries()) {
    const o = slots[i] - state.scroll
    // Of those that are out, only the one it names is waited for: on its way back it goes by where the name is.
    if (Math.abs(o) > 12 || (slots[i] !== slot && (p.out !== undefined || comics?.isOut(slots[i])))) continue
    least = Math.min(least, landed(p, footOf(o, { chance: [0.5, 0.5, 0.5], slot: slots[i], side: state.side, line: standsAt({ layer: rows.newest(), slot: slots[i], o }) })))
  }
  return least
}
/** In the Shelf the one in front is named, as only its spine is seen. While one is out its name is in the bar. */
function nameFront() {
  const e = document.getElementById('front-name')
  if (!e) return
  const { slot, much, aside } = frontName.now
  const seen = state.view === 'shelf' && !state.then && !snake.on && !serpent.here() && !rows.changing()
  const album = seen ? rows.album(slot) : null
  // From another view it is not there until the one it names is in its place.
  const there = album ? much * eased(Math.max(0, (mix.shelf - 0.9) / 0.1)) * frontLanded(slot) : 0
  if (there < 0.01 || !album) return void e.style.setProperty('--much', '0')
  if (frontName.id !== album.id) {
    const { title, by } = saidOf(album)
    frontName.id = album.id
    e.children[0].textContent = title
    e.children[1].textContent = by
  }
  const key = [zoom.z, zoom.y, shelfRows.room().frame.low, canvas.clientWidth, canvas.clientHeight, Boolean(offered())].join()
  if (frontName.room.key !== key) {
    frontName.room = { ...roomForName(e), key }
    e.style.setProperty('--at', `${frontName.room.y.toFixed(1)}px`)
  }
  e.style.setProperty('--much', frontName.room.fits ? there.toFixed(3) : '0')
  e.style.setProperty('--aside', restful.matches ? '0' : `${(aside * 2).toFixed(3)}em`)
}

const guides = { /** The view they have come to. */ view: '', on: remember('guides') === 'on', by: /** @type {object | null} */ (null), says: /** @type {ReturnType<typeof groups>} */ ([]), /** By disc; `spot`: which of the view's places it is at; `slot`: the disc's place. @type {Map<string, { e: HTMLElement, spot: number, slot: number }>} */ shown: new Map() }

function groupsNow() {
  if (guides.by !== rows.row()) Object.assign(guides, { by: rows.row(), says: groups(rows.row(), rows.by()) })
  return guides.says
}
/** @param {NonNullable<ReturnType<typeof groups>[number]>} says */
const groupName = (says) => ('letter' in says ? says.letter : says.year === null ? words.no_year : says.decade ? decadeIn(language, says.year) : String(says.year))

/** The room around a guide's letters, in their own size: as in the style sheet. */
const GUIDE_PAD = 0.3
const guideText = () => $('guides').appendChild(document.createElement('span'))
/** A view's own place for a text, or its first when it has not that many. @param {import('./views/pose.js').View} v @param {number} n */
const spotIn = (v, n) => (v.guide ?? GUIDE)[n] ?? (v.guide ?? GUIDE)[0]

/** @param {DOMRect} box */
const cornersOf = ({ left, top, right, bottom }) => [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }]

/** One is not taken away from under the eye: it fades where it is. @param {HTMLElement} e */
function guideGoes(e) {
  e.className = 'gone'
  setTimeout(() => e.remove(), 300)
}
/** The letter or the year of each group, standing on its first disc's case: only where it is read, and covers no disc nor another text. */
function placeGuides() {
  /** @type {Set<string>} */
  const used = new Set()
  /** What is written on the page, after all that is asked of it: asked again after each one, it would be laid out for each one. @type {(() => void)[]} */
  const writes = []
  if (guides.on && !state.chosen && !state.then && !snake.on && !comics?.holds() && serpent.view().gone === 0) {
    const groupAt = groupsNow()
    const font = parseFloat(getComputedStyle($('guides')).fontSize)
    // On the way between two views it goes from its place in one to its place in the other.
    const blend = (/** @type {number} */ n, /** @type {'at' | 'right' | 'up'} */ what) => /** @type {[number, number, number]} */ ([0, 1, 2].map((axis) => share(mix, (v) => spotIn(v, n)[what][axis])))
    const places = (viewOf(state.view).guide ?? GUIDE).length
    const settled = mix[state.view] > 0.98
    const arrived = settled && guides.view !== state.view
    guides.view = settled ? state.view : ''
    /** @type {{ x: number, y: number }[][]} */
    const taken = handheld ? ['more', 'views', 'media'].map((id) => cornersOf($(id).getBoundingClientRect())) : []
    const nearest = placed.map((p, i) => ({ p, i, slot: slots[i] })).filter(({ p }) => p.seen).sort((a, b) => Math.abs(a.slot - state.scroll) - Math.abs(b.slot - state.scroll))
    placeOncePerGroup(nearest, groupAt, ({ p, i, slot }, index) => {
      const says = /** @type {NonNullable<ReturnType<typeof groups>[number]>} */ (groupAt[index])
      const key = `${p.album} ${Math.floor(slot / rows.row().length)}`
      const guide = guides.shown.get(key) ?? { e: guideText(), spot: 0, slot }
      guides.shown.set(key, guide)
      guide.slot = slot
      const text = groupName(says)
      const write = () => guide.e.textContent !== text && (guide.e.textContent = text)
      write()
      const box = { width: guide.e.offsetWidth, height: guide.e.offsetHeight, font, pad: font * GUIDE_PAD }
      /** How it would stand at one of its places, if there it is read whole and nothing else is there. @param {number} n */
      const look = (n) => {
        const plane = stage.planeOf(p, { at: blend(n, 'at'), right: blend(n, 'right'), up: blend(n, 'up'), left: 0 })
        const stands = plane && stand(plane, box, share(mix, (v) => spotIn(v, n).left))
        if (!stands) return null
        const corners = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([right, down]) => stands.at(right, down))
        if (corners.some(({ x, y }) => x < 4 || y < 4 || x > canvas.clientWidth - 4 || y > canvas.clientHeight - 4)) return null
        if (taken.some((other) => touch(other, corners))) return null
        const covers = [[0.1, 0.3], [0.5, 0.3], [0.9, 0.3], [0.1, 0.7], [0.5, 0.7], [0.9, 0.7]].some(([right, down]) => {
          const { x, y } = stands.at(right, down)
          const under = stage.pick(placed, x, y)
          return under >= 0 && under !== i && (placed[under].position.z > p.position.z || stage.onDisc(placed[under], x, y))
        })
        return covers ? null : { ...stands, corners, n }
      }
      // It stays at the place it had for as long as there is room, and looks for the best one when a view has come in.
      let there = arrived ? null : look(guide.spot)
      for (let n = 0; n < places && !there; n++) if (arrived || n !== guide.spot) there = look(n)
      if (there) taken.push(there.corners)
      writes.push(() => {
        if (there && there.n !== guide.spot) {
          // It does not jump: it goes out there and comes up here.
          if (guide.e.classList.contains('on')) {
            guideGoes(guide.e)
            guide.e = guideText()
            write()
            void guide.e.offsetWidth
          }
          guide.spot = there.n
        }
        if (there) guide.e.style.transform = there.transform
        guide.e.classList.toggle('on', Boolean(there))
      })
      used.add(key)
      return Boolean(there)
    })
  }
  for (const go of writes) go()
  for (const [key, { e }] of guides.shown) {
    if (used.has(key)) continue
    guideGoes(e)
    guides.shown.delete(key)
  }
}

let before = 0
/** How long the picture before took, in milliseconds. */
let took = 0
let running = false
/** Whether the card is ready to draw the shelf. A picture before that would have it make all its programs at once, and hold back the signature. */
let warmed = false
/** The picture that was asked for. */
let next = 0
let frozen = false
/** The reader is over the shelf: nobody sees it. */
let underReader = false
/** Settings is over the shelf: over all of it nothing is drawn, and beside it only what changes. @type {'all' | 'some' | null} */
let underSettings = null
let paceWanted = false
let paceRaf = 0
let paceTurn = 0
let roomTimer = 0
let lastRoom = 0
let shedTimer = 0
/** Since when all stands still, but for the discs that turn; 0 while anything moves. */
let stillSince = 0
/** Milliseconds of that before the shelf is drawn finer than it moves: between two turns of a wheel it is not. */
const SETTLES = 350
/** On the shelf of spines sooner: what is looked for there is letters. */
const settles = () => (isShelf() ? 180 : SETTLES)
let settling = 0
/** Whether the shelf is drawn as what stands still. */
let standing = false
/** The person's own quality is kept to, and `?sharp=` always draws the same. */
const mayRest = () => !fixed && video.preset === 'auto' && stage.canRest(state.near > DARK) && canRest(needs(canvas.clientWidth, canvas.clientHeight, devicePixelRatio, [STILL])[0], roomLeft)
/** When the last whole picture was drawn, if it was the one before. */
let lastWhole = 0
/** Milliseconds the page itself took for the last picture, and from how many on it may be the one that is late, and not the card. */
let worked = 0
const WORKS = 9
/** Only the light behind the shelf changes, which takes seconds: half the pictures of a usual screen are as smooth, and half the work. */
let slowly = false
const SLOW = 30
/** Whether the open case's list slides, or a line of it changes its light. */
let letters = false
/** The last intervals between frames, in milliseconds. @type {number[]} */
const frames = []

/** Whether all that is wanted on the card is made, and so is every other there is room for. */
const allMade = () => making === 0 && wanted.length > 0 && wanted.every((a) => skins.get(a.id)?.skin && !isStale(a))
/** Whether it has been so once. */
let arrived = false

function frame(/** @type {number} */ t) {
  // Fewer pictures than the screen has: this one is left for the next turn.
  if (capped(t) || (slowly && before && t - before < SLOW)) {
    next = requestAnimationFrame(frame)
    return
  }
  if (before) frames.push(t - before)
  if (frames.length > 2000) frames.shift()
  const dt = before ? stepOf(t - before, took) : 1 / 60
  took = before ? t - before : 0
  const moving = step(dt)
  if (!moving && comicsDirty) reorder()
  const discs = turnDiscs(dt)
  before = t
  scratch.look(Boolean(state.chosen?.opening && now.albumId === state.chosen.album.id))
  touches.look({ id: state.chosen?.album.id ?? null, opened: Boolean(state.chosen?.opening), goal: state.goal, busy: hand.down || keyboard.repeats, thing: rows.album(Math.round(state.goal)) })
  if (!moving && document.title !== caption) document.title = caption
  const turnsBehind = lookBehind(dt)
  // A case taken or put back: at a level with no samples the buffers are made again, once it all stands still.
  if (heldDrawn !== Boolean(state.chosen) && (fixed ?? levels[quality.level()]).samples < 2) owed ||= Infinity
  // New buffers wipe the canvas: they are made before the picture, or the screen would be given an empty one. So slow that it stands
  // still by itself: at once.
  if (owed && (!moving || t - owed > 1000 || (owed < Infinity && lastWhole && t - lastWhole > 100))) {
    owed = 0
    fit()
  }
  calm = moving || turnsBehind || discs === 'changing' ? 0 : calm + 1
  stillSince = calm ? stillSince || t : 0
  // While a disc turns that picture goes on being drawn, in part: the processor's own graphics are late with it.
  // The controls that come back once it stops are drawn for a moment more, over the shelf as it was: it is drawn finer once, after
  // them, and not with each of theirs. If it is finer already it stays so, or it would blur each time one of them goes.
  standing = calm > 0 && t - stillSince >= settles() && (standing || !glass.changing()) && (discs === 'still' || !isModest(stage.card)) && mayRest()
  syncRoom()
  const from = performance.now()
  // Under the signature nobody sees the shelf, and drawing it takes what the signature itself is drawn with: on a PC without
  // a fast card its pieces stopped in the air. The cases are still given their places, which says whose covers are wanted.
  if (covered) arrange()
  else render(calm > 2)
  stage.feed(MOVING)
  // While a telephone is still getting its covers, what is slow may be the getting: its card is judged again once they are there.
  if (handheld && !arrived && allMade()) {
    arrived = true
    if (quality.afresh()) owed = t + finerWaits
  }
  // Only whole pictures say what the card can do, and not the first after a rest.
  const was = quality.level()
  // What it takes to draw what stands still says nothing of how it moves.
  if (!owed && !standing && lastWhole && calm <= 2 && !(handheld && worked > WORKS && t - lastWhole < worked * 2.2) && quality.frame(t - lastWhole, t)) {
    owed = quality.level() < was ? t + finerWaits : t
    // The next one up is tried now and then, and holds for as long as nothing hard is asked: it is no proof.
    const above = levels.length - 1 - quality.level()
    if (handheld && arrived && above !== 1) remember(LEAST, above ? '' : stage.card)
  }
  // On a phone it is often the page that is late, with many cases to tell the card about: fewer pixels would only be uglier.
  worked = performance.now() - from
  if (handheld) makeReady()
  lastWhole = calm <= 2 && !standing ? t : 0
  const turning = discs !== 'still' || (now.playing && Boolean(now.albumId) && placed.some((p) => p.seen && p.album === now.albumId))
  const owes = owed > 0 && !moving // nothing else would ask for the picture that they come with
  slowly = turnsBehind && !owes && !moving && !letters && !turning && !stage.light() && !glass.changing()
  if (slowly) lastWhole = 0 // it waits on purpose: it says nothing of the card
  const more = (owes || moving || letters || turnsBehind || stage.light() || (turning && !underSettings) || glass.changing()) && !document.hidden && !frozen && !underReader && underSettings !== 'all'
  if (covered) behind(moving)
  else if (more) next = requestAnimationFrame(frame)
  else {
    rest()
    if (!standing && mayRest()) settling = window.setTimeout(again, settles() + 20) // a picture's own clock is a little behind this one
  }
}
/** Whether the card is still at the last picture under the signature, and whether another was asked for meanwhile. */
let [behindAt, behindMore] = [false, false]
/** Under the signature nothing is drawn: the next turn waits for what was sent to the card, the pictures of the covers. @param {boolean} more */
function behind(more) {
  rest()
  ;[behindAt, behindMore] = [true, more]
  void stage.done().then(() => {
    behindAt = false
    if (behindMore) again()
  })
}
/** No more pictures until somebody asks. */
function rest() {
  cancelAnimationFrame(next)
  running = false
  before = 0
  lastWhole = 0
  syncRoom()
  runPace()
}
/** Nothing is drawn while nothing moves: a still shelf costs the graphics card nothing. */
function wake() {
  calm = 0
  slowly = false
  again()
}
/** More pictures of what there is, when only the controls change. */
function again() {
  if (!warmed || running || frozen || underReader || underSettings === 'all' || document.hidden) return
  if (behindAt) return void (behindMore = true)
  clearTimeout(settling)
  running = true
  stopPace()
  syncRoom()
  next = requestAnimationFrame(frame)
}

// --- Going places -----------------------------------------------------------------------------------

function cut(/** @type {() => void} */ then) {
  state.then = then
  wake()
}

$('views').append(...VIEWS.map(({ id }) => {
  const b = document.createElement('button')
  Object.assign(b.dataset, { view: id, word: id })
  return b
}))

/** Puts every text of the page in a language. @param {import('./words.js').Language} to */
function speak(to) {
  const changed = language !== to
  language = to
  words = WORDS[to]
  if (changed) {
    for (const album of albums) {
      const missing = missingNames.get(album.id)
      if (!missing?.title && !missing?.artist) continue
      if (missing.title) album.title = words.loose
      if (missing.artist) album.artist = words.unknown_artist
      const skin = skins.get(album.id)?.skin
      if (skin) skin.blind = true
      dropNear((id) => id !== album.id)
      if (ready?.album === album) dropReady()
      if (state.chosen?.album === album) void printClose(state.chosen)
    }
    if (albums.some((album) => missingNames.get(album.id)?.title || missingNames.get(album.id)?.artist)) {
      const moved = rows.change(rows.by(), Math.round(state.goal))
      rows.settle()
      state.scroll += moved
      state.goal += moved
      void drawAgain()
    }
  }
  document.documentElement.lang = to
  const text = (/** @type {string | undefined} */ key) => words[/** @type {keyof typeof words} */ (key)]
  for (const e of document.querySelectorAll('[data-word]')) e.textContent = text(/** @type {HTMLElement} */ (e).dataset.word)
  for (const e of document.querySelectorAll('[data-label]')) e.setAttribute('aria-label', text(/** @type {HTMLElement} */ (e).dataset.label))
  notices.draw()
  settings.speak(words)
  menu.speak(words)
  bar?.speak(words)
  searchPanel?.translate()
  drawTutorial()
  for (const e of document.querySelectorAll('#guides .gone')) e.remove()
  // For the server, which has a page of its own when the library cannot be read.
  document.cookie = `language=${to}; max-age=31536000; samesite=strict`
  controls()
  wake()
}

const listWaits = createWaits(() => words.comics_opening)
/** A lid that opens on a list that is still on its way says so. */
function sayList() {
  const c = state.chosen
  listWaits.wait(Boolean(c?.opening && c.listing && !c.list))
}
/** The window's title. Writing it can hold the picture for a tenth of a second, so it waits until nothing moves. */
/** The page's own title, for when nothing is out: `Shelfworn` in the app, and what it is on the site. */
const OWN_TITLE = document.title
let caption = ''
/** Whether what is in the hand was open, as the buttons were last told. */
let wasOpen = false
function controls() {
  screenOn()
  sayList()
  const c = state.chosen
  const volume = inHand()
  const out = isOut()
  // Others came: they are shown, whatever brought them.
  const left = offered()
  if ($('close-up').hidden && (c || volume || left)) hud.come(FIRST)
  else if ($('views').hidden !== out || wasOpen !== Boolean(c?.opening)) hud.come()
  wasOpen = Boolean(c?.opening)
  overShelf(out)
  document.getElementById('front-name')?.toggleAttribute('hidden', out)
  $('close-up').hidden = !(c || volume || left)
  $('read').hidden = !volume
  bar?.draw() // before anybody asks how much room it takes
  $('disc-pad-hint').hidden = !(c?.opening && isDouble(c.album))
  buttonsAway()
  if (c) seeRoom()
  for (const b of $('views').querySelectorAll('button')) press(b, b.dataset.view === state.view)
  drawMedia()
  const picks = words[`surprise_${collection}`]
  for (const name of ['aria-label', 'title']) document.getElementById('surprise')?.setAttribute(name, picks)
  caption = c ? `${c.album.title} · ${c.album.artist}` : volume?.title ?? OWN_TITLE
  if (!running) document.title = caption
}

/**
 * Whether something is out of the shelf. It is the one rule of all that is over it, the views, the media, the menu and
 * the die: they go together as something is taken out, and come back together as it is let go, while it is still on its way.
 * A die pressed by then waits for it: stepPick.
 */
const isOut = () => Boolean(state.chosen || comics?.holds())

/** Whether the words of a song were beside the case, as the buttons were last told. */
let wordsOut = false
/** How far down the menu's reaches in its corner: beside the words of a song a case stays under there. */
let corner = 0
/**
 * All of it goes at once, or comes. The page is measured before, and never between one and the next: a measure begins the fade
 * of those already told, and the one told after it began a picture later, which a slow machine shows for as long as it stands still.
 * @param {boolean} out
 */
function overShelf(out) {
  const [more, search, help, die] = ['more', 'search-button', 'help-button', 'surprise'].map((id) => document.getElementById(id))
  if (out && more && !more.hidden) corner = more.getBoundingClientRect().bottom
  $('views').hidden = out
  for (const e of [more, search, help]) e?.toggleAttribute('hidden', out)
  die?.toggleAttribute('hidden', out || !things().length)
}

/** How they were the last time. */
let buttonsWere = ''
/**
 * With something in the hand the menu leaves its corner, and a case takes their room. The menu is then in the row
 * under it, with Back.
 */
function buttonsAway() {
  const are = `${isOut()} ${wordsOut}`
  if (are === buttonsWere) return
  buttonsWere = are
  if (spared) spared = freeNow()
  drawTutorial()
}

function show(/** @type {string} */ view) {
  if (state.chosen || state.then || comics?.holds()) return
  if (view !== state.view) touches.did('view', rows.album(Math.round(state.goal)))
  state.view = view
  remember('view', view)
  usage.note('view', view)
  state.goal = Math.round(state.goal)
  zoomRest()
  controls()
  wake()
}

/** The next order. The disc that sounds, if it is in sight, stays where it is; or else the one in front. */
const nextOrder = () => {
  const all = ordersFor(collection)
  orderBy(all[(all.indexOf(rows.by()) + 1) % all.length])
}
/** @param {import('./order.js').Order} by */
function orderBy(by) {
  // By use, choosing it again puts them in order again.
  if (state.then || comics?.holds() || !ordersFor(collection).includes(by) || (by === rows.by() && !byUse(by))) return
  touches.did('order', rows.album(Math.round(state.goal)))
  usage.note('feature', 'order')
  const sounding = state.chosen ? -1 : placed.findIndex((p) => p.seen && p.album === now.albumId)
  const moved = rows.change(by, slots[sounding] ?? Math.round(state.goal))
  glimpses?.again()
  if (state.chosen) rows.settle()
  state.scroll += moved
  state.goal += moved
  for (const o of outNow()) if (o.slot !== null) o.slot += moved
  remember(orderKept(collection), by)
  say(() => words[/** @type {'artist'} */ (orderSays(by, collection))], 1000)
  // What was used last, or most, is what is looked for: it comes to the front.
  if (byUse(by) && !state.chosen) goTo(0)
  wake()
}

/** The case that is out, and those on their way back. */
const outNow = () => (state.chosen ? [state.chosen, ...state.back] : state.back)
/** @param {Album} album @param {number | null} slot @returns {Chosen} */
const caseOf = (album, slot) => ({ album, slot, out: 0, outSpeed: 0, asked: false, finer: null, list: null, yaw: 0, pitch: 0, dyaw: 0, dpitch: 0, open: 0, openSpeed: 0, opening: false, settles: false, gone: 0, reading: 0, words: 0, tray: createTray() })
/** The nearest place of an album on the shelf, or null when it is not there. @param {Album} album */
function placeFor(album) {
  const at = rows.placeOf(album.id)
  return at < 0 ? null : slotOf(at)
}

/**
 * Takes a case out of the shelf, from wherever it is there: from its place, or half way back to it. One that was out goes back
 * meanwhile. @param {Album} album @param {number | null} slot @param {boolean} [opening] whether its lid opens as it comes
 */
function takeOutOf(album, slot, opening = false) {
  const was = state.chosen
  if (was?.album === album && was.slot === slot) return
  if (was) sendBack(was)
  else swapZoom()
  const again = state.back.find((b) => b.album === album && b.slot === slot)
  state.back = state.back.filter((b) => b !== again)
  const c = again ?? caseOf(album, slot)
  c.opening = opening
  state.chosen = c
  zoomRest(state.near < 0.02)
  if (slot !== null) {
    // From far along the shelf, which nobody sees go by: from a little before.
    if (state.near > DARK && Math.abs(slot - state.scroll) > 6) state.scroll = slot - 3 * Math.sign(slot - state.scroll)
    state.goal = slot
  }
  if (!again && showsWords()) c.reading = 1 // it comes to its place already
  controls()
  wake()
}
/** @param {Chosen} c */
function sendBack(c) {
  Object.assign(c, { opening: false, asked: false, yaw: c.yaw - TURN * Math.round(c.yaw / TURN) })
  state.chosen = null
  state.back.unshift(c)
  for (const old of state.back.splice(3)) letBe(old) // a key held down goes past many
  pin = null
  notices.gone('quiet')
  notices.gone('list')
}

/** For the tools: one album's case is close, with nothing on its way. @param {Album} album @param {Partial<Chosen>} [pose] */
function bringClose(album, pose) {
  putBack()
  const c = { ...caseOf(album, placeFor(album)), out: 1, asked: true, ...pose }
  swapZoom()
  Object.assign(state, { chosen: c, near: 1, nearSpeed: 0 })
  zoomRest(true)
  if (showsWords()) c.reading = 1
  controls()
  return Promise.all([printClose(c), printList(c)])
}

/** The print of an album close up: it deserves every pixel the cover has. It has still to go to the card. @param {Album} album @param {import('./skin.js').Skin} style @returns {Promise<Partial<Skin>>} */
async function closePrint(album, style) {
  // The spine has the same care: the shelf's label is made for a case far off, and blurs when it is looked at.
  const { print, print2, front, spine } = await paint(album, { least: LIST_PRINT, most: CLOSE_PRINT, label: NEAR.spine, skin: style })
  const texture = (/** @type {Pixels} */ pixels) => skinTexture(pixels, stage.anisotropy)
  return { print: texture(print), ...(spine ? { label: texture(spine) } : {}), ...(print2 ? { print2: texture(print2) } : {}), ...(front ? { front: texture(front) } : {}) }
}

/** @param {Chosen} c */
async function printClose(c) {
  const style = getSkin()
  const made = takeReady(c.album)
  const finer = (await made) ?? await closePrint(c.album, style)
  if (!made && state.chosen === c) await Promise.all(Object.values(finer).map((t) => send(/** @type {import('three').DataTexture} */ (t))))
  if (state.chosen !== c || style !== getSkin()) return freeSkin(finer)
  if (c.finer) freeSkin(c.finer)
  c.finer = finer
  wake()
}

/**
 * On a phone, the close print of the case in focus is made and sent as the shelf comes to rest: with the disc on its way
 * out, all of it at once holds pictures back.
 * @type {{ album: Album, style: import('./skin.js').Skin, finer: Promise<Partial<Skin> | null> } | null}
 */
let ready = null
function dropReady() {
  void ready?.finer.then((finer) => finer && freeSkin(finer))
  ready = null
}
function makeReady() {
  if (!discsShown() || hand.down || state.near || Math.abs(state.scroll - state.goal) > 0.1) return
  const album = rows.album(Math.round(state.goal))
  const style = getSkin()
  if (serpent.here() || !skins.get(album.id)?.skin || (ready?.album === album && ready.style === style)) return
  dropReady()
  const mine = { album, style, finer: closePrint(album, style).then(async (finer) => {
    if (ready === mine) await Promise.all(Object.values(finer).map((t) => send(/** @type {import('three').DataTexture} */ (t))))
    return finer
  }) }
  ready = mine
}
/** What was made ready for an album, for whoever asks to keep; null when it was for another. @param {Album} album */
function takeReady(album) {
  const made = ready?.album === album && ready.style === getSkin() ? ready.finer : null
  if (made) ready = null
  else dropReady()
  return made
}

/** Prints the list inside the lid. One that cannot be read is said while the lid is open, and asked for again as it opens. @param {Chosen} c */
async function printList(c) {
  if (c.list || c.listing) return
  c.listing = true
  sayList()
  /** @type {List['tracks']} */
  const tracks = await answer(`/api/tracks/${c.album.id}`).catch((error) => (console.error(error), []))
  if (!tracks.length) {
    c.listing = false
    sayList()
    if (state.chosen === c && c.opening) notices.wrong('list', () => words.list_failed)
    return
  }
  const wide = listWide()
  const { ink, lengths, inks, layout, folds, told } = await paintList(c.album, tracks, wide)
  const sheet = maskTexture(ink, stage.anisotropy)
  // On a phone after the case has come: under its lid nobody misses it, and its texture is the largest.
  if (handheld && !c.opening) await new Promise((resolve) => setTimeout(resolve, 900))
  if (state.chosen === c) await send(sheet)
  if (state.chosen !== c) {
    c.listing = false
    return sheet.dispose()
  }
  const none = () => ({ row: -1, rect: null, amount: 0 })
  c.list = { tracks, layout, folds, page: 0, left: [0, pagesOf(layout)[1] ?? 0], slide: createSlide(longOf(layout), PRINT.height, layout.rows[0]?.y), lengths, ink: sheet, wide, inks, rolls: 0, told, plays: now.playing ? 1 : 0, bars: createBars(), slid: -Infinity, mark: 0, lit: [none(), none(), none()], over: -1 }
  sayList()
  if (c.opening) toSounding(c)
  tellQuiet(c)
  wake()
}
/** Of the song that sounds, when it is one of these; or else -1. @param {List['tracks']} tracks @param {string} albumId */
const soundingRow = (tracks, albumId) => (now.albumId === albumId ? tracks.findIndex((t) => t.id === now.trackId) : -1)
/** As the lid opens, the song that sounds is in the middle of a list that slides, and in a case of two its CD is the one in view. @param {Chosen} c */
function toSounding(c) {
  const { list, album } = c
  if (!list) return
  const { tracks, layout, slide } = list
  const sounds = soundingRow(tracks, album.id)
  const row = layout.rows[sounds]
  if (isDouble(album)) faceDisc(c, row ? pageOf(list, sounds) : c.tray.cd, row)
  else if (row) slide.to(slide.middle(row), true)
}
/** Which CD of a case a song of its list is on, from 0. @param {List} list @param {number} row */
const pageOf = ({ layout: { heads, rows } }, row) => (rows[row] ? Math.max(0, heads.findLastIndex((head) => head.y < rows[row].y)) : 0)
/**
 * One of the two CDs of a case comes into view: its tray turns, and its list begins where the CD does, with the songs of the one before over
 * it. The list that is left stays as it was, for as long as it is seen. The music goes on as it was.
 * @param {Chosen} c @param {number} cd 0 or 1 @param {import('./tracklist.js').Row} [row] a song that has to be in view
 */
function faceDisc(c, cd, row) {
  // Under a lid that is hardly open nobody sees it turn.
  c.tray.turn(cd, restful.matches || c.open < 0.3)
  const { list } = c
  if (list) {
    const { slide, page, left } = list
    left[page] = slide.at
    list.page = cd
    slide.to(pagesOf(list.layout)[cd] ?? 0, true)
    if (row && !slide.shows(row)) slide.show(row, true)
  }
  bar?.draw()
  wake()
}
/** Where the tray of a case of two is, in half turns, when the lid that shuts begins to come down. */
const LETS_GO = 0.6
/** The case of two that is open in the hand, or null. */
const openDouble = () => (state.chosen?.opening && !state.then && isDouble(state.chosen.album) ? state.chosen : null)
/** Turns its tray, as a hand does. @param {number} [cd] the CD to see, or else the other @returns {boolean} whether there is such a case */
function turnTray(cd) {
  const c = openDouble()
  if (!c) return false
  const to = cd ?? 1 - c.tray.cd
  if (to === c.tray.cd) return true
  const sounds = c.list ? soundingRow(c.list.tracks, c.album.id) : -1
  if (c.list) c.list.over = -1
  faceDisc(c, to, c.list && sounds >= 0 && pageOf(c.list, sounds) === to ? c.list.layout.rows[sounds] : undefined)
  if (c.album.id === now.albumId) hud.come(LONGER)
  return true
}

/** A case is in its place again, or nobody will see it: what it had for the hand is let go. @param {Chosen} c */
function letBe(c) {
  if (handheld && c.finer) {
    // It is the case in focus, most times: it may well come out again.
    dropReady()
    ready = { album: c.album, style: getSkin(), finer: Promise.resolve(c.finer) }
  } else if (c.finer) freeSkin(c.finer)
  c.list?.ink.dispose()
}
/** Whatever is out is in its place at once, in the dark or for the tools. */
function putBack() {
  if (state.chosen) swapZoom()
  for (const c of outNow()) letBe(c)
  Object.assign(state, { chosen: null, back: [], near: 0, nearSpeed: 0 })
  notices.gone('quiet')
  notices.gone('list')
}

function choose(/** @type {number} */ slot) {
  const volume = volumeOf(rows.album(slot))
  if (volume) {
    // It comes out of the shelf as it is: there is no other picture to go to.
    if (state.chosen || state.then || !comics || comics.holds()) return
    state.goal = slot
    comics.take(volume, slot) // it is heard as the paper it is, and not as a case
    if (vibration) vibration.feel(12)
    else if (touching() && !restful.matches) shake?.(12)
    return wake()
  }
  if (!state.then) takeOutOf(rows.album(slot), slot)
}

/** Goes to the album that sounds, wherever it is. */
function goToSounding(close = false) {
  if (now.albumId && rows.placeOf(now.albumId) < 0 && albums.some((a) => a.id === now.albumId)) return showCollection('music', now.albumId, close)
  goTo(rows.placeOf(now.albumId))
}

/** Goes to one album, the short way round. @param {number} at its place in the row */
function goTo(at) {
  if (at < 0 || state.then || comics?.holds() || state.chosen?.album === rows.album(at)) return
  goToSlot(slotOf(at))
}
/** The nearest of its places on the shelf, which goes round. @param {number} at */
function slotOf(at) {
  const from = Math.round(state.goal)
  const all = rows.row().length
  const ahead = albumAt(at - from, all)
  return from + (ahead > all / 2 ? ahead - all : ahead)
}

/** @param {number} slot */
function goToSlot(slot) {
  if (state.chosen) return choose(slot)
  const { rows: wide } = viewOf(state.view)
  if (wide) changeRow(isShelf() ? shelfRows.between(state.goal, slot) : Math.round((slot - Math.round(state.goal)) / wide)) // straight there, not along every row
  // A change of row moves the goal too, and the place asked for is still the same one.
  state.goal = slot
  wake()
}

/** To the first disc of the next group, or of the one before. @param {1 | -1} by */
function goToGroup(by) {
  if (state.then || comics?.holds()) return
  const says = groupsNow()
  const front = Math.round(state.goal)
  const firstOf = (/** @type {number} */ slot) => Boolean(says[albumAt(slot, says.length)])
  let slot = front
  // Back: first to where this group starts, and from there to the one before it.
  if (by < 0) while (!firstOf(slot)) slot--
  do slot += by
  while (!firstOf(slot))
  const says1 = says[albumAt(slot, says.length)]
  if (says1) say(() => groupName(says1), 1000)
  goToSlot(slot)
}

/** How loud what the hand does is, from 0 to 1, and whether it is heard at all. */
const touchLevel = () => effectsLevel(remember)
const touching = () => effectsOn(remember)
/** The telephone's own motor, in the Android app: how strong it is has its own slider, apart from the sounds. */
const motor = /** @type {{ shelfworn?: { motor?: import('./vibration.js').Motor | null } }} */ (globalThis).shelfworn?.motor
const vibration = motor ? createVibration(motor, { level: levelFrom(remember('vibration'), touching()), still: () => restful.matches, keep: (level) => remember('vibration', String(level)) }) : null
/** In a browser, which only says how long: it goes with the sounds. */
const shake = !motor && matchMedia('(pointer: coarse)').matches && 'vibrate' in navigator ? (/** @type {number} */ ms) => navigator.vibrate(ms) : null
/** The small sounds of what the hand does, and the touch that goes with each on a telephone that can. */
const touches = createTouches({
  sound, now,
  level: touchLevel,
  on: touching,
  async open() {
    const context = new AudioContext({ latencyHint: 'interactive' })
    const { loadSounds } = await import(/** @type {string} */ ('/brand/shelfworn-intro.js'))
    const [files, books] = await Promise.all([loadSounds(context), browseSounds(context).catch((error) => { console.warn('No shelf sounds for volumes:', error); return {} })])
    return { context, files: { ...files, ...books } }
  },
  music: () => player.loudness?.() ?? null,
  vibrate: shake,
  feel: vibration?.feel,
  still: () => restful.matches
})
touches.prepare()
for (const what of ['pointerdown', 'keydown']) addEventListener(what, touches.wake)
// Last, when what the button does has been heard already if it has a sound of its own.
addEventListener('click', (e) => e.target instanceof Element && e.target.closest('button:not(#read)') && touches.did('button'))
addEventListener('close', (e) => e.target instanceof HTMLDialogElement && touches.did('shut'), true)
addEventListener('keyup', () => {
  if (!keyboard.repeats) return
  keyboard.repeats = false
  wake() // where the key left it is the disc it has come to
})
/** For the menu. @returns {boolean} whether they are on now */
function turnTouches() {
  const on = remember('touches') === 'off'
  remember('touches', on ? 'on' : 'off')
  if (on) void bringTouches()
  return on
}

function leave() {
  if (!state.chosen) return
  touches.did('back')
  sendBack(state.chosen)
  swapZoom()
  // The shelf is as it was left; only the window may have changed.
  zoomRest(true)
  controls()
  wake()
}

function toggleLid() {
  const c = state.chosen
  if (!c) return
  c.opening = !c.opening
  // Open it stays in its place: a size it was looked at in goes with the turn it was given.
  if (c.opening) zoomRest()
  if (!c.opening && isDouble(c.album)) faceDisc(c, 0)
  tellQuiet(c)
  notices.gone('list')
  if (c.opening) {
    toSounding(c)
    void printList(c)
    tutorial.done('open')
  }
  controls()
  wake()
}

/** What will not sound of an open disc, said before anybody tries, for as long as it is open. @param {Chosen} c */
function tellQuiet({ list, opening }) {
  const quiet = opening ? list?.tracks.filter(isQuiet) ?? [] : []
  if (!list || !quiet.length) return notices.gone('quiet')
  const { trouble, codec = '' } = quiet[0]
  const why = () => words[/** @type {'format'} */ (trouble)].replace('{format}', codec)
  notices.wrong('quiet', () => (quiet.length < list.tracks.length ? fill(words.some_quiet, { n: quiet.length, all: list.tracks.length, why: why() }) : why().replace(/^./, (first) => first.toUpperCase())))
}

// --- Playing --------------------------------------------------------------------------

/** A confirmation, which leaves by itself. @param {() => string} text @param {number} [ms] */
function say(text, ms) {
  notices.say(text, ms)
}
/** Troubles of the player that are over once music sounds again. */
const OVER_WHEN_IT_SOUNDS = ['away_wait', 'closed', 'bside_closed', 'no_tracks', 'failed', 'silent', 'sound_lost'] // `silent`: the website's samples with no music

/** Of the last track that did not sound: no name, only what kind of file it is. @type {{ reason: string, codec: string } | null} */
let lastTrouble = null
/**
 * A new issue, already written, in the person's browser: what is sent, and whether it is, they decide there. The
 * browser puts it in whichever of its windows was used last, perhaps on another screen: Windows does not let the app choose.
 */
async function report() {
  const build = /** @type {{ shelfworn?: { build?: string | null } }} */ (window).shelfworn?.build
  const address = reportAddress({ ...config.about, build, card: stage.card, light, discs: albums.length, track: lastTrouble }, words)
  window.open(address, '_blank', 'noopener')
  say(() => words.report_opened, 6000)
  return address
}

const songWaits = createWaits(() => words.comics_opening)
/** Whether a press on the button is to stop: that disc sounds, or was asked for and is on its way. Without one, whatever does. */
function plays(albumId = player.coming?.()?.albumId ?? now.albumId) {
  const coming = player.coming?.()
  return coming?.albumId === albumId ? !coming?.held : now.playing && now.albumId === albumId
}
const player = shuffledPlayer((listener) => createPlayer(output, listener, { far: away }), {
  trouble(what, about, codec = '') {
    if (codec) lastTrouble = { reason: what, codec }
    const wrong = wrongOf(what)
    if (wrong) usage.note('error', wrong, codec || undefined)
    snake.awaits = null
    const known = what in words ? what : 'failed'
    const text = () => words[/** @type {keyof typeof words} */ (known)].replace('{format}', codec)
    const shut = known === 'closed' ? [...folders.away].find(([, why]) => why === 'closed')?.[0] : undefined
    notices.wrong(`player ${known}`, () => (about ? `${about}: ${text()}` : text()), { remedy: shut ? remedyFor(shut) : null })
  },
  waits() {
    const coming = player.coming?.()
    if (coming) withdrawOffer()
    songWaits.wait(Boolean(coming && !coming.held))
    comics?.sings()
    controls()
    menu.draw()
  },
  heard(level) {
    if (level) sound.level = level
    sound.muted = level === 0
    bar?.draw()
  },
  changed({ playing, albumId, trackId }) {
    if (now.playing === playing && now.albumId === albumId && now.trackId === trackId) return
    const began = playing && !now.playing
    const was = now.albumId
    if (began) for (const what of OVER_WHEN_IT_SOUNDS) notices.gone(`player ${what}`)
    Object.assign(now, { playing, albumId, trackId })
    if (playing) {
      usage.note('opened', 'music')
      usage.note('first', 'song')
    }
    if (albumId) withdrawOffer()
    tally()
    noteLeft()
    const album = albums.find((a) => a.id === albumId)
    if (album && isDouble(album) && trackId && !trackDisc.has(trackId)) void learnDiscs(album.id)
    if (album && was && was !== album.id && player.shuffle() !== 'off') matchDisc(was, album)
    if (playing && snake.awaits) {
      if (albumId === snake.awaits) wakeSnake()
      snake.awaits = null
    }
    comics?.sings()
    // The next song comes by itself: only at its own step does another one count.
    if (began || (playing && TUTORIAL_STEPS[tutorial.step() ?? -1] === 'play')) tutorial.done('play')
    controls()
    if (/** @type {HTMLDialogElement} */ ($('menu')).open) menu.draw()
    wake()
    if (!document.hidden) void lyrics.follow(trackId)
    void buttons?.tell(now)
  }
}, { mode: modeFrom(remember('shuffle')), albums: () => albums.map((a) => a.id) })
/** The PC's own keys for music stay with whoever has them. */
const buttons = away ? headset(player, (id) => {
  const album = albums.find((a) => a.id === id)
  return album && { ...album, cover: album.hasCover ? `/api/cover/${id}?size=512` : null }
}) : null

if (!player.ownsVolume) player.volume(sound.level)

/**
 * Shuffled, the next song can be of another disc. Whoever was looking at the one that sounded, taken out or in front,
 * sees the new one; whoever went to look at another is left there.
 * @param {string} was @param {Album} album
 */
function matchDisc(was, album) {
  if (taking || comics?.holds() || state.then) return
  const c = state.chosen
  if (!c) {
    if (rows.album(Math.round(state.goal))?.id === was) goTo(rows.placeOf(album.id))
    return
  }
  if (c.album.id === was) takeOutOf(album, placeFor(album), c.opening)
}

/** @param {import('./shuffle.js').Mode} to */
function setShuffle(to) {
  if (!player.shuffles) return
  remember('shuffle', to)
  void player.setShuffle(to)
  menu.draw()
  settings.draw()
}
function nextShuffle() {
  if (!player.shuffles) return
  const to = MODES[(MODES.indexOf(player.shuffle()) + 1) % MODES.length]
  setShuffle(to)
  say(() => words[`shuffle_says_${to}`], 1600)
}

// --- Without looking ----------------------------------------------------------------------------------

const bag = createBag()
/**
 * One thing on its way off the shelf, that nobody chose: first whatever is out goes back, then the shelf is run along to
 * it, and it is taken out. `left`: the case that was out. `expected`: where the run left the shelf, which anything else
 * that moves it takes over.
 * @type {{ thing: Thing, left: string | undefined, run: ReturnType<typeof runTo> | null, next: number, wait: number, expected: number, out: boolean } | null}
 */
let taking = null
/** A pick still being drawn, while there is nothing to take yet. @type {object | null} */
let drawing = null

/** Leaves the shelf to the person, unless the case is already on its way out of it. @returns {boolean} whether there was a pick to stop */
function stopPick() {
  const stops = drawing !== null || (taking !== null && !taking.out)
  drawing = null
  if (stops) taking = null
  return stops
}

/** The shelf the volume in the hand would go to. */
function moveTo() {
  const item = inHand()
  return item ? (shelfOf(item.volume) === 'books' ? /** @type {const} */ ('comics') : /** @type {const} */ ('books')) : null
}

/** Whether there is something on a disc that can sound. A player that cannot say takes it that there is. @param {string} id */
const sounding = async (id) => !player.songs || Boolean((await player.songs(id).catch(() => null))?.some((s) => !s.trouble))

/** Takes a disc, or a volume, off the shelf without looking, and puts the disc on. */
async function surprise() {
  const held = comics?.holds()
  if (drawing || taking || state.then || held === 'reading' || held === 'asking') return
  const mine = drawing = {}
  usage.note('feature', 'surprise')
  calmSnake()
  try {
    const all = things()
    let ids = all.map((t) => t.id)
    const not = state.chosen?.album.id ?? inHand()?.id ?? now.albumId
    /** @type {Thing | undefined} */
    let thing
    while (!thing && ids.length && drawing === mine) {
      const id = bag.draw(ids, not)
      const drawn = all.find((t) => t.id === id)
      if (drawn && (volumeOf(drawn) || await sounding(drawn.id))) thing = drawn
      else ids = ids.filter((other) => other !== id)
    }
    if (drawing !== mine) return
    if (!thing) return notices.wrong('pick', () => words.no_tracks)
    const left = state.chosen?.album.id
    if (inHand()) void comics?.back()
    else if (left) leave()
    taking = { thing, left, run: null, next: 0, wait: 0, expected: 0, out: false }
    wake()
  } finally {
    if (drawing === mine) drawing = null
  }
}

/** Moves it on. @param {number} dt @returns {boolean} whether there is one on its way */
function stepPick(dt) {
  if (!taking) return false
  if (taking.out) {
    // The case has come: its lid opens, as by a hand.
    if (state.chosen?.album.id !== taking.thing.id) taking = null
    else if (state.chosen.out > 0.6) {
      if (!state.chosen.opening) toggleLid()
      taking = null
    }
    return true
  }
  if (!taking.run) {
    // The person took another case, or has a hand on the shelf.
    if (hand.down || (state.chosen && state.chosen.album.id !== taking.left)) {
      taking = null
      return false
    }
    // What was out is on its way back.
    if (state.then || state.chosen || state.near > 0.3 || comics?.holds()) return true
    const at = rows.placeOf(taking.thing.id)
    if (at < 0) {
      taking = null
      return false
    }
    const from = Math.round(state.goal)
    taking.run = restful.matches ? { start: slotOf(at), stops: [] } : runTo(from, slotOf(at), rows.row().length)
    // Too far to be run along: most of the way is gone at once, and the end of it is seen.
    if (taking.run.start !== from) {
      goToSlot(taking.run.start)
      state.scroll = state.goal
      state.side = 0
    }
    taking.expected = state.goal
  }
  if (state.goal !== taking.expected || state.then || state.chosen || comics?.holds() || hand.down) {
    taking = null // the person has the shelf
    return false
  }
  taking.wait -= dt
  const stop = taking.run.stops[taking.next]
  if (stop && taking.wait <= 0) {
    taking.next++
    taking.wait = stop.stays
    goToSlot(stop.slot)
    taking.expected = state.goal
  } else if (!stop && taking.wait <= 0 && Math.abs(state.scroll - state.goal) < 0.05) takeOut()
  return true
}

/** The one the shelf stopped at comes out. */
function takeOut() {
  if (!taking) return
  const { thing } = taking
  const slot = Math.round(state.goal)
  if (volumeOf(thing)) {
    // It comes to the hand, and is not opened.
    taking = null
    return choose(slot)
  }
  taking.out = true
  takeOutOf(thing, slot)
  touches.did('play')
  void player.play(thing.id)
}

/** With a case close up, its album; anywhere else whatever was sounding, or else the album in front. */
function playOrPause() {
  if (offered()) return goOn()
  // A disc asked for and not heard yet: the press is about it, not about what the page was last told sounds.
  const coming = player.coming?.()
  const front = rows.album(Math.round(state.goal))
  const albumId = state.chosen?.album.id ?? coming?.albumId ?? now.albumId ?? (volumeOf(front) ? null : front.id)
  if (!albumId) return // nothing sounded yet, and a volume does not
  const asked = coming?.albumId === albumId ? coming : null
  const pauses = plays(albumId)
  if (!pauses) touches.did('play')
  if (!asked && albumId !== now.albumId) void player.play(albumId)
  else void (pauses ? player.pause() : player.resume())
  if (pauses) touches.did('pause') // the music is gone already: it is heard as in silence
}
/**
 * A click on a disc of the open case: it sounds, or stops if it already does. Of two, the one clicked.
 * @param {Chosen} c @param {number} disc 0 or 1
 */
function playDisc(c, disc) {
  const tracks = c.list?.tracks
  const mine = now.albumId === c.album.id
  if (!isDouble(c.album) || !tracks || (mine && playingDisc() === disc)) return playOrPause()
  const first = firstOfDisc(tracks, disc)
  if (first) playTrack(c.album.id, first.id)
}
/** @param {1 | -1} by */
function skip(by) {
  if (now.albumId) touches.did('skip')
  void player.skip(by)
}
/** @param {string} albumId @param {string} trackId */
function playTrack(albumId, trackId) {
  touches.did('play')
  void player.play(albumId, trackId)
}

const loudness = createLoudness()
/** How loud it is now is read in the control that is in sight, that of the menu or that of the bar. With neither, it is said for a moment. */
function tellVolume() {
  bar?.draw()
  if (/** @type {HTMLDialogElement} */ ($('menu')).open || bar?.tells()) return loudness.hide()
  loudness.show(sound.muted ? 0 : sound.level, language)
}
/** @param {number} level */
function setVolume(level, muted = false) {
  if (!muted) sound.level = Math.min(1, Math.max(0, level))
  sound.muted = muted
  player.volume(muted ? 0 : sound.level)
  remember('volume', sound.level.toFixed(3))
  tellVolume()
  wake()
}

let landing = 0
/** Moves inside the track that sounds. Several in a row are one jump. @param {number} seconds */
function moveBy(seconds) {
  const place = player.position()
  if (!place || now.albumId !== state.chosen?.album.id) return
  seeking = Math.max(0, (seeking ?? place.at) + seconds)
  bar?.draw()
  clearTimeout(landing)
  landing = window.setTimeout(() => {
    const to = seeking ?? 0
    seeking = null
    void (to < place.of ? player.seek(to) : player.skip(1))?.then(() => bar?.draw())
  }, 160)
  wake()
}

// --- Nothing on screen but the discs ------------------------------------------------------------------

const CONTROLS = '#views, #media, #close-up, #fresh, #more, #search-button, #help-button, #surprise, .web-round, #home'
const onControl = (/** @type {EventTarget | null} */ e) => e instanceof Element && e.closest(CONTROLS) !== null
/** What moved last: a mouse stays on what it is on, a finger does not. @type {'mouse' | 'touch' | 'out'} */
let pointer = 'out'
/** The fingers that are down, and whether they found the controls there. @type {Set<number>} */
const fingersDown = new Set()
let found = false
/** Whether a control took the last finger that came down: it was still seen, and that touch is for it. */
let forControl = false
const place = () => placeOf({ out: isOut(), open: Boolean(state.chosen?.opening), reads: comics?.holds() === 'reading', lyrics: showsWords() })
const hud = createHud({
  held: () => !LEAVES[place()] || (pointer === 'mouse' && document.querySelector(CONTROLS.replace(/(#[\w-]+)/g, '$1:hover')) !== null) || hand.down || document.querySelector('dialog[open]') !== null || document.querySelector('button:focus-visible, .bar input:focus-visible') !== null,
  changed(shown) {
    const { classList } = document.body
    classList.toggle('quiet', !shown)
    // The touch that brings them is not for whatever comes up under it, however long it takes to leave.
    classList.toggle('coming', shown && pointer === 'touch' && !forControl)
    if (shown) haveCome()
    else if (!keyboard.used) reachFor(-1)
    if (!shown) trayRises(false)
    // They go out of sight and keep their room, or the case would take it. What a click left on one of them is let go: the next Enter is not for what is not seen.
    if (!shown && onControl(document.activeElement)) /** @type {HTMLElement} */ (document.activeElement).blur()
    bar?.draw()
  }
})
function haveCome() {
  setTimeout(() => { if (!fingersDown.size) document.body.classList.remove('coming') }, 350)
}
for (const what of ['pointerup', 'pointercancel']) addEventListener(what, (e) => { if (fingersDown.delete(/** @type {PointerEvent} */ (e).pointerId)) haveCome() }, { capture: true })
for (const what of /** @type {const} */ (['pointermove', 'pointerdown'])) {
  addEventListener(what, (e) => {
    pointer = e.pointerType === 'touch' ? 'touch' : 'mouse'
    if (pointer === 'touch') {
      if (what === 'pointerdown') {
        if (e.isPrimary) {
          fingersDown.clear()
          found = hud.shown()
          forControl = onControl(e.target)
        }
        fingersDown.add(e.pointerId)
      }
      // Any touch brings them, and does what it does all the same. What is read has its own way.
      if (place() !== 'read') hud.come(TOUCH_STAY)
    } else if (what === 'pointerdown') hud.come()
    else hud.moved(e.clientX, e.clientY)
    if (!keyboard.used && !keyboard.here) return
    keyboard.used = keyboard.here = false
    reachFor(-1)
    wake()
  })
}
document.documentElement.addEventListener('pointerleave', (e) => {
  if (e.pointerType === 'touch') return
  pointer = 'out'
  hud.left()
})
addEventListener('focusin', (e) => {
  hud.come()
  if (e.target === canvas || !keyboard.here) return
  keyboard.here = false
  wake()
})
// Tab is let go of where it has come to.
addEventListener('keyup', (e) => {
  if (e.key !== 'Tab' || document.activeElement !== canvas) return
  keyboard.here = true
  wake()
})
addEventListener('keydown', (e) => {
  if (!['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(e.key)) hud.come(LONGER)
})
const greeting = remember('seen') ? undefined : FIRST
/** Away from the PC, and on the website, there is no guide. */
const hasGuide = !away
const existingUser = isExistingUser(remember)
if (remember('tutorial') === null && existingUser) remember('tutorial', 'existing')
void signature?.over.then(() => {
  hud.come(greeting) // there is nothing to find under the signature
})
remember('seen', '1')

// --- The hand ------------------------------------------------------------------------------------------

let settle = 0
/** How many rows were gone down in all. */
let gone = 0

/** Where they lie in rows: the focus goes some rows down, and nothing moves in the picture. @param {number} by */
function changeRow(by) {
  const { rows: wide = 0 } = viewOf(state.view)
  state.side -= by
  gone += by
  for (const [key, row] of held) held.set(key, row - by)
  if (isShelf()) {
    // What is under it is seldom just under it: at rest, it goes the little that is left.
    const [scroll, goal] = [state.scroll, state.goal].map((slot) => shelfRows.down(slot, by))
    return void Object.assign(state, { scroll, goal: Number.isInteger(state.goal) ? Math.round(goal) : goal })
  }
  state.scroll += wide * by
  state.goal += wide * by
}

function settleSoon() {
  clearTimeout(settle)
  settle = window.setTimeout(() => {
    state.goal = Math.round(state.goal)
    hand.rolls = false
    wake()
  }, 140)
}
/** @param {number} amount in places @param {boolean} [held] it is where the hand has it, with nothing to catch up with */
function scrollBy(amount, held = false) {
  state.goal += amount
  if (held) Object.assign(state, { scroll: state.goal, speed: 0 })
  checkBrowseTutorial()
  settleSoon()
  wake()
}
/** The most rows that one throw goes over: each is as many cases to make as it holds. */
const ROWS_THROWN = 4
const AGAIN = 400 // milliseconds from a hand on it to its throw, for that to add to the last one
/** A hand comes down: the case close up, or a shelf that goes by, stops under it. */
function catchIt() {
  const c = state.chosen
  hand.caught = !c && Math.max(Math.abs(state.speed), Math.abs(state.sideSpeed)) > 2
  if (c) return stopCase(c)
  hand.rolls = false
  state.sideSpeed = 0
  Object.assign(hand, { left: state.thrown === null ? 0 : state.goal - state.scroll, since: performance.now() })
  if (state.scroll === state.goal || comics?.holds()) return
  clearTimeout(settle)
  Object.assign(state, { goal: state.scroll, speed: 0, thrown: null })
}
/** A hand lets go of the shelf: it goes on as fast as the hand left it, and comes to rest at a place. @param {number} along places a second @param {number} down rows a second */
function letGo(along, down) {
  if (comics?.holds()) return
  clearTimeout(settle)
  hand.rolls = false
  const smaller = Math.min(1, zoom.z)
  /** As fast as takes it there, when that is not as far as the hand threw it. @param {number} speed @param {number} far */
  const enough = (speed, far) => (speed * far > 0 ? Math.sign(speed) * Math.min(Math.abs(speed), Math.abs(far) * PACE.glide * 1.25) : 0)
  // Closer, a hand takes fewer of them along, but throws as many.
  const narrow = pullScale(canvas.clientWidth)
  const [across, below] = heavy(narrow)
  if (down) {
    const lines = Math.max(-ROWS_THROWN, Math.min(ROWS_THROWN, restFor(state.side, (down * below) / smaller)))
    if (lines) changeRow(lines)
    state.sideSpeed = enough(down / smaller, -state.side)
  }
  // Thrown again while it was going, it goes on from where it was going to.
  const left = hand.left * along > 0 && performance.now() - hand.since < AGAIN ? hand.left : 0
  hand.left = 0
  // In rows a narrow window does not hurry the case under the finger, only the throw.
  const throws = along * across * (viewOf(state.view).rows ? narrow : 1)
  state.goal = isShelf() ? shelfRows.thrown(state.scroll + left, throws / smaller) : restFor(state.scroll + left, throws / smaller)
  state.speed = enough(along / smaller, state.goal - state.scroll)
  state.thrown = state.speed || state.sideSpeed ? state.goal : null // a hand that stopped first only puts it right
  checkBrowseTutorial()
  wake()
}

/** The track under a point of the page, or -1. @param {number} x @param {number} y */
function trackUnder(x, y) {
  const list = state.chosen?.list
  return list ? rowAt(list.layout, list.lengths, listUnder(x, y)) : -1
}
function reachFor(/** @type {number} */ row) {
  const list = state.chosen?.list
  if (!list || list.over === row) return
  list.over = row
  again()
}

/** What is touched of the open case's list, or null: anywhere on it, however short the names are. @param {number} x @param {number} y */
function listUnder(x, y) {
  const c = state.chosen
  const at = c?.list && c.opening && c.open > 0.9 && !state.then && (!isDouble(c.album) || c.tray.rests) ? stage.onList(placed[0], x, y) : null
  if (!at || !c?.list) return null
  const { layout, page, slide } = c.list
  return { x: at.x, y: isClear(layout, page, slide.at, at.y) ? -1 : at.y + slide.at }
}
/** Pixels round an edge or a corner of an open case of two that are still it: for a finger, as wide as a button. */
const EDGE = { touch: 24, mouse: 16 }
/** What of an open case of two is touched, besides its songs and its discs: one of the case's own corners, which close it, its tray, which turns, or null. @param {number} x @param {number} y @param {number} [reach] */
function plasticUnder(x, y, reach = EDGE.mouse) {
  const c = openDouble()
  return c && c.open > 0.9 ? stage.plasticUnder(placed[0], x, y, reach) : null
}
/** The tray says that it turns: a hand for it instead of the finger, and its edge comes up. @param {boolean} on */
function trayRises(on) {
  canvas.classList.toggle('turns', on)
  if (state.chosen?.tray.lift(on, restful.matches)) wake()
}
/** The open case's list when it is longer than the lid, or null. */
function longList() {
  const c = state.chosen
  return c?.list?.slide.most && c.opening && !state.then ? c.list : null
}
/** How many centimetres of the list a pixel of the page is, down from a point. @param {number} x @param {number} y */
function finely(x, y) {
  const [a, b] = [y - 10, y + 10].map((at) => stage.onList(placed[0], x, at, true))
  return a && b ? Math.abs(b.y - a.y) / 20 : 0.03
}
/** Where on the lid the finger that slides the list has it, and where on the page it is. */
const grip = { on: 0, x: 0, y: 0 }
/** The list that slides under a finger, or under a mouse that drags it. */
const dragged = {
  /** @param {number} x @param {number} y */
  start(x, y) {
    longList()?.slide.hold()
    Object.assign(grip, { on: stage.onList(placed[0], x, y, true)?.y ?? 0, x, y })
  },
  /** @param {number} x @param {number} y */
  move(x, y) {
    const list = longList()
    const at = stage.onList(placed[0], x, y, true)
    if (!list || !at) return
    list.slid = performance.now()
    list.slide.drag(grip.on - at.y)
    Object.assign(grip, { on: at.y, x, y })
    again()
  },
  /** @param {number} down pixels a second */
  end(down) {
    state.chosen?.list?.slide.letGo(-down * finely(grip.x, grip.y), restful.matches)
    again()
  }
}
/** Moves a list that slides by a key. @param {(list: List) => number} to @returns {boolean} whether there is one */
function slideTo(to) {
  const list = longList()
  if (!list) return false
  list.slid = performance.now()
  list.slide.to(to(list), restful.matches)
  again()
  return true
}
/** What is under a point of the page, or -1. With a case or a volume in the hand the shelf is dark, and there is nothing else. @param {number} x @param {number} y */
function under(x, y) {
  const i = stage.pick(placed, x, y)
  if (state.chosen) return i === 0 ? 0 : -1
  return inHand() && !comics?.isOut(slots[i]) ? -1 : i
}
/** A hand comes down on the case close up: neither it nor its list goes on. A touch that stops the list is for nothing else. @param {Chosen} c */
function stopCase(c) {
  stopTurn(c)
  hand.caught = c.list?.slide.hold() ?? false
}
/** What fingers do. A mouse and a pen have their own way, below. */
const fingers = createTouchGestures({
  still: () => restful.matches,
  view: () => ({
    // A volume in the hand is a case that is shut: it is turned, comes closer, and a tap on it is the next step.
    chosen: state.chosen !== null || inHand() !== null, turns: !state.chosen || turns(state.chosen), opening: Boolean(state.chosen?.opening), open: state.chosen?.open ?? 0, ...(inHand() ? { zoom: comics?.closeness() ?? 1, normal: 1 } : { zoom: zoom.toZ, normal: normalSize() }), busy: Boolean(state.then) || hand.caught,
    width: canvas.clientWidth, height: canvas.clientHeight, pull: pullNow(pullScale(canvas.clientWidth)), rows: viewOf(state.view).rows ?? 0
  }),
  pick: under,
  onList: (x, y) => listUnder(x, y) !== null,
  trackAt: (x, y) => (state.chosen?.list ? rowAtTouch(state.chosen.list.layout, listUnder(x, y)) : -1),
  slides: (x, y) => longList() !== null && listUnder(x, y) !== null,
  slideStart: dragged.start,
  slideMove: dragged.move,
  slideEnd: dragged.end,
  onDisc: (x, y) => (stage.onDisc(placed[0], x, y) ? stage.discUnder(placed[0], x, y) : -1),
  snapshot: () => ({ goal: state.goal, side: state.side, gone, yaw: state.chosen?.yaw ?? 0, pitch: state.chosen?.pitch ?? 0, slid: state.chosen?.list?.slide.at, facing: comics?.facing() }),
  restore(was) {
    const { goal, side, gone: rowsGone, yaw, pitch, slid, facing } = /** @type {{ goal: number, side: number, gone: number, yaw: number, pitch: number, slid?: number, facing?: { yaw: number, pitch: number } }} */ (was)
    if (inHand()) return void comics?.facing(facing)
    if (state.chosen) {
      if (slid !== undefined) state.chosen.list?.slide.to(slid, true)
      if (turns(state.chosen)) Object.assign(state.chosen, { yaw, pitch })
      return
    }
    if (gone !== rowsGone) changeRow(rowsGone - gone)
    Object.assign(state, { goal, side })
  },
  choose: (i) => choose(slots[i]),
  playTrack(row) {
    const c = state.chosen
    const track = c?.list?.tracks[row]
    if (c && track) playTrack(c.album.id, track.id)
  },
  playDisc(disc) {
    if (state.chosen) playDisc(state.chosen, disc)
  },
  plastic: (x, y) => plasticUnder(x, y, EDGE.touch),
  turnTray: () => void turnTray(),
  toggleLid: () => (inHand() ? comics?.open() : toggleLid()),
  // On nothing, it sends them away if they were there as it came down.
  hudTap: () => { if (found) hud.tapped(TOUCH_STAY) },
  onEdge: (y) => handheld && y >= $(state.chosen || inHand() ? 'close-up' : 'views').getBoundingClientRect().top,
  hudBring() {
    const covered = document.body.classList.contains('covered')
    hud.come(TOUCH_STAY)
    if (covered) inHand() ? comics?.closer() : zoomRest()
    return covered
  },
  goToSounding: () => goToSounding(),
  zoomBy: (times, x, y) => (inHand() ? comics?.closer(times) ?? 1 : zoomBy(times, x, y, true)),
  zoomNormal: () => (inHand() ? void comics?.closer() : zoomRest()),
  moveZoom: (x, y) => (inHand() ? undefined : moveZoom(x, y)),
  orbit: (dx, dy, dt) => turnCase(dx, dy, dt, Math.min(canvas.clientWidth, canvas.clientHeight)),
  stopInertia() {
    if (inHand()) comics?.hold(true)
    catchIt()
  },
  scroll: goAlong,
  letGo,
  dragging: (on) => void canvas.classList.toggle('dragging', on),
  wake
})
const scratch = bindScratch(canvas, player, now, {
  wake, fingers, project: stage.roundDisc, restful: () => restful.matches, feel: vibration?.feel,
  tap: playOrPause, grabbed: () => usage.note('feature', 'turn by hand'),
  open: () => !state.then && state.chosen?.opening && state.chosen.open > 0.9 && placed[0]?.seen ? placed[0] : null
})
for (const [what, does] of /** @type {const} */ ([['pointerdown', 'down'], ['pointermove', 'move'], ['pointerup', 'up'], ['pointercancel', 'cancel']])) {
  canvas.addEventListener(what, (e) => {
    if (e.pointerType !== 'touch') return
    if (does === 'down' && comics?.holds() && !inHand()) return
    if (does === 'down') canvas.setPointerCapture(e.pointerId)
    fingers[does]({ id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp })
    hand.down = fingers.active()
    if (inHand()) comics?.hold(hand.down, false)
    if (!hand.down && !state.chosen && !Number.isInteger(state.goal)) settleSoon()
  })
}

/** Turns the case close up with the hand, while it is shut. @param {number} dx @param {number} dy @param {number} dt @param {number} across how many pixels are a whole hand's way */
function turnCase(dx, dy, dt, across) {
  if (inHand()) return comics?.turnBy(dx / across, dy / across, dt)
  const c = state.chosen
  if (!c || !turns(c)) return
  const k = 3.4 / across
  pinHere()
  c.yaw += dx * k
  c.pitch += dy * k
  c.dyaw = c.dyaw * 0.6 + ((dx * k) / dt) * 0.4
  c.dpitch = c.dpitch * 0.6 + ((dy * k) / dt) * 0.4
}
/** Takes the shelf with the hand, and leaves it there until the hand lets go. @param {number} along in discs @param {number} down in rows */
function goAlong(along, down) {
  if (comics?.holds()) return // a hand that was on the volume as it opened
  // Farther off the cases are smaller under the hand: as far a way takes more of them.
  const smaller = Math.min(1, zoom.z)
  scrollBy(isShelf() ? shelfRows.byHand(state.goal, along / smaller) - state.goal : along / smaller, true)
  clearTimeout(settle)
  if (!down) return
  state.side += down / smaller
  if (Math.abs(state.side) > 0.5) changeRow(Math.sign(state.side))
}
/** One row up or down, by a key or a wheel's notch. @param {number} by @returns {boolean} whether they lie in rows, and the shelf is what is gone over */
function walk(by) {
  if (!viewOf(state.view).rows || state.chosen || snake.on || comics?.holds()) return false
  state.goal = Math.round(state.goal)
  changeRow(by)
  checkBrowseTutorial()
  wake()
  return true
}
/** A wheel or two fingers where they lie in rows. @param {number} dx @param {number} dy in pixels @param {boolean} fine by fingers: it goes with them, and not by whole places */
function rollOver(dx, dy, fine) {
  const [along, down] = [dx, dy].map((d) => Math.max(-3, Math.min(3, d * ROLL)))
  if (!fine) return void (down ? walk(Math.sign(down) * Math.max(1, Math.round(Math.abs(down)))) : scrollBy(along))
  hand.rolls = true
  goAlong(along, down)
  settleSoon()
  checkBrowseTutorial()
  wake()
}

/** Where the mouse is on the page. */
const mouse = { x: 0, y: 0 }
/** How far a click may stray, in pixels. */
const SLACK = 5
/** How many places along, and rows down, a way of the mouse is worth. @param {number} dx @param {number} dy @returns {[number, number]} */
function byMouse(dx, dy) {
  const pull = pullNow()
  const [x, y] = [dx * pull[0], dy * pull[1]]
  return viewOf(state.view).rows ? [x, y] : [x + y, 0]
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.button > 1 || !e.isPrimary || e.pointerType === 'touch' || (comics?.holds() && !inHand())) return
  canvas.setPointerCapture(e.pointerId)
  const moves = e.ctrlKey || e.button === 1
  Object.assign(hand, { down: true, moves, slides: null, x: e.clientX, y: e.clientY, far: 0, at: performance.now(), trail: [{ x: e.clientX, y: e.clientY, time: e.timeStamp }] })
  if (state.chosen || !moves) catchIt()
  if (inHand()) comics?.hold(true)
})
canvas.addEventListener('pointermove', (e) => {
  if (!e.isPrimary || e.pointerType === 'touch') return
  Object.assign(mouse, { x: e.clientX, y: e.clientY })
  if (!hand.down) {
    const [row, plastic] = [trackUnder(e.clientX, e.clientY), plasticUnder(e.clientX, e.clientY)]
    canvas.classList.toggle('over', !state.then && !e.ctrlKey && (plastic !== null || under(e.clientX, e.clientY) >= 0))
    reachFor(row)
    trayRises(row < 0 && !e.ctrlKey && plastic === 'tray')
    return
  }
  const dx = e.clientX - hand.x
  const dy = e.clientY - hand.y
  const dt = Math.max(0.004, (performance.now() - hand.at) / 1000)
  Object.assign(hand, { x: e.clientX, y: e.clientY, at: performance.now(), far: hand.far + Math.hypot(dx, dy) })
  hand.trail.push({ x: e.clientX, y: e.clientY, time: e.timeStamp })
  if (hand.trail.length > 12) hand.trail.shift()
  const c = state.chosen
  if (hand.moves && inHand()) return
  if (hand.moves) {
    canvas.classList.toggle('dragging', zooms() && zoom.toZ !== normalSize())
    return moveZoom((2 * dx) / canvas.clientWidth, (-2 * dy) / canvas.clientHeight)
  }
  if (hand.far < SLACK) return
  reachFor(-1)
  trayRises(false)
  // On a list that slides, up and down is the list's, as with a finger: what a drag begins as, it stays.
  if (hand.slides === null) {
    const [from] = hand.trail
    hand.slides = Math.abs(e.clientY - from.y) > Math.abs(e.clientX - from.x) && longList() !== null && listUnder(from.x, from.y) !== null
    if (hand.slides) dragged.start(from.x, from.y)
  }
  // Anywhere else an open case stays where it is.
  if (c !== null && !turns(c) && !hand.slides) return
  canvas.classList.add('dragging')
  if (hand.slides) return dragged.move(e.clientX, e.clientY)
  if (c || inHand()) turnCase(dx, dy, dt, canvas.clientHeight)
  else {
    goAlong(...byMouse(dx, dy))
  }
  wake()
})
canvas.addEventListener('pointerleave', () => trayRises(false))
canvas.addEventListener('pointerup', (e) => {
  if (!e.isPrimary || e.pointerType === 'touch') return
  const clicked = hand.down && !hand.moves && hand.far < SLACK
  hand.down = false
  canvas.classList.remove('dragging')
  // A hand that stopped before letting go does not throw the case.
  const stopped = performance.now() - hand.at > 90
  if (hand.slides) {
    hand.slides = null
    return dragged.end(stopped ? 0 : speedOf(hand.trail, e.timeStamp).vy * 1000)
  }
  if (state.chosen && stopped) stopTurn(state.chosen)
  if (inHand()) comics?.hold(false, stopped)
  if (!state.chosen && !hand.moves && !comics?.holds()) {
    const { vx, vy } = clicked || restful.matches ? { vx: 0, vy: 0 } : speedOf(hand.trail, e.timeStamp)
    if (!clicked || !Number.isInteger(state.goal)) letGo(...byMouse(vx * 1000, vy * 1000))
  }
  wake()
  if (!clicked || state.then || hand.caught) return
  const i = under(e.clientX, e.clientY)
  const plastic = plasticUnder(e.clientX, e.clientY)
  if (i < 0 && !plastic) {
    // Twice on nothing: back to normal size, or at it, to the disc that sounds.
    if (e.timeStamp - hand.missed >= 450) hud.come(LONGER)
    else if (inHand()) comics?.closer()
    else if (zoom.toZ !== normalSize()) zoomRest()
    else goToSounding()
    hand.missed = e.timeStamp
    return
  }
  const c = state.chosen
  const track = c?.list?.tracks[trackUnder(e.clientX, e.clientY)]
  if (c && track) playTrack(c.album.id, track.id)
  else if (plastic === 'tray') turnTray()
  else if (plastic === null && c?.opening && stage.onDisc(placed[0], e.clientX, e.clientY)) playDisc(c, stage.discUnder(placed[0], e.clientX, e.clientY))
  else if (c) toggleLid()
  else if (inHand()) comics?.open()
  else choose(slots[i])
})
canvas.addEventListener('pointercancel', (e) => {
  if (e.pointerType === 'touch') return
  if (hand.slides) dragged.end(0)
  hand.slides = null
  hand.down = false
  if (inHand()) comics?.hold(false)
  else if (!state.chosen) settleSoon()
})
// Ctrl and the wheel, or two fingers on the touchpad, which Chrome reports the same way. Anywhere on the page, or the browser would do its own.
addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return
  e.preventDefault()
  if (document.querySelector('dialog[open]') || state.then || (comics?.holds() && !inHand())) return
  const d = e.deltaY * (e.deltaMode ? 30 : 1)
  // Fingers send many small steps; a wheel, few and large.
  const times = Math.exp(-d * (Math.abs(d) < 40 ? 0.01 : 0.0024))
  if (inHand()) return void comics?.closer(times)
  zoomBy(times, (e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2)
}, { passive: false })
// With Ctrl the hand is for the picture, also before it moves.
for (const what of /** @type {const} */ (['keydown', 'keyup'])) {
  addEventListener(what, (e) => {
    if (e.key === 'Control') canvas.classList.remove('over')
  })
}
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 1) e.preventDefault() // the browser would start scrolling by itself
})

/** What a wheel takes along with each pixel, in places. */
const ROLL = 0.0085
/** Two fingers or a wheel? A wheel turns by whole notches, of 120; fingers start with less. What a movement began as, it stays. */
const roll = { at: -Infinity, fingers: false }
function byFingers(/** @type {WheelEvent} */ e) {
  if (e.timeStamp - roll.at > 250) roll.fingers = false
  roll.at = e.timeStamp
  const notches = /** @type {WheelEvent & { wheelDeltaY: number }} */ (e).wheelDeltaY / 120
  return (roll.fingers ||= e.deltaMode === 0 && ((e.deltaX !== 0 && !e.shiftKey) || !Number.isInteger(notches)))
}
canvas.addEventListener('wheel', (e) => {
  if (e.ctrlKey) return
  e.preventDefault()
  if (comics?.holds() && !inHand()) return
  // On the shelf they go along it, as a wheel does: many a mouse turns as finely as they do.
  const fine = byFingers(e)
  // On a list that is longer than the lid the wheel is the list's.
  const list = longList()
  if (list && listUnder(e.clientX, e.clientY)) {
    list.slid = performance.now()
    list.slide.by((Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode ? 30 : 1) * finely(e.clientX, e.clientY), restful.matches)
    return again()
  }
  if (fine && state.chosen && zoom.toZ > 1) return moveZoom((-2 * e.deltaX) / canvas.clientWidth, (2 * e.deltaY) / canvas.clientHeight)
  // With something in the hand it is for nothing else: whoever rolls by habit changes nothing. The volume has its own control (src/bar.js).
  if (state.chosen || inHand()) return
  hud.come() // whoever goes along the shelf sees where it is, and the name of the one in front
  const step = e.deltaMode ? 30 : 1
  const d = (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * step
  // Shift lays a wheel on its side: Chrome does it on some systems, and here it is done for the others.
  if (viewOf(state.view).rows) return e.shiftKey ? rollOver(d, 0, fine) : rollOver(e.deltaX * step, e.deltaY * step, fine)
  scrollBy(Math.max(-3, Math.min(3, d * ROLL)), fine && Math.abs(d) < 40 && !restful.matches)
}, { passive: false })

/** The next line of the open case's list, or the one before. @param {1 | -1} by */
function nextTrack(by) {
  const list = state.chosen?.list
  if (!list) return
  const n = list.tracks.length
  const sounds = list.lit[0].row
  // It begins at the song that sounds, or at an end of the CD in view when it is not there.
  const here = list.tracks.flatMap((_, i) => (pageOf(list, i) === list.page ? [i] : []))
  if (list.over >= 0) reachFor((list.over + by + n) % n)
  else reachFor(here.includes(sounds) ? sounds : here.at(by > 0 ? 0 : -1) ?? 0)
  list.slid = performance.now()
  const row = list.layout.rows[list.over]
  const cd = pageOf(list, list.over)
  if (state.chosen && cd !== list.page) faceDisc(state.chosen, cd, row)
  else list.slide.show(row, restful.matches)
}
/** One song up or down a list that slides, for the arrows. @param {1 | -1} by @returns {boolean} whether there is one */
function alongList(by) {
  if (!longList()) return false
  nextTrack(by)
  return true
}

/** Enter: closer, then open, then the track the keyboard is on. */
function enter() {
  const c = state.chosen
  if (inHand()) return comics?.open()
  if (!c) return comics?.holds() ? undefined : choose(Math.round(state.goal))
  const track = c.opening && keyboard.used ? c.list?.tracks[c.list.over] : undefined
  if (track) playTrack(c.album.id, track.id)
  else toggleLid()
}

/** About the middle of the case close up, or about the case in front, where no pointer says. @param {number} times */
function zoomFront(times) {
  const front = state.chosen ? undefined : placed[slots.indexOf(Math.round(state.goal))]
  const { x, y } = front ? stage.discAt(front) : { x: 0, y: 0 }
  zoomBy(times, Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y)))
}
/** The keys stop at normal. @param {number} times */
function zoomKey(times) {
  const normal = normalSize()
  if ((zoom.asked - normal) * (zoom.asked * times - normal) < 0) times = normal / zoom.asked
  zoomFront(times)
}

const browse = (/** @type {1 | -1} */ by) => {
  const c = state.chosen
  if (c?.opening) moveBy(by * 5)
  else if (c) {
    // Close up, only discs follow one another: a volume is taken out of the shelf.
    let slot = state.goal + by
    while (volumeOf(rows.album(slot))) slot += by
    choose(slot)
  }
  else {
    state.goal = Math.round(state.goal) + by
    checkBrowseTutorial()
  }
}
/** One step back: what is wrong and in sight is closed, then what the bar offers is put away, then out of the zoom, then the lid, then to the shelf, then the tutorial is skipped. @returns {boolean} whether there was one */
function stepBack() {
  if (stopPick() || comics?.back() || notices.close() || putAway()) return true
  if (zoom.toZ > normalSize() || (zooms() && !state.chosen && zoom.toZ !== normalSize())) zoomRest()
  else if (state.chosen?.opening) toggleLid()
  else if (state.chosen) leave()
  else return tutorial.skip()
  return true
}
const turn = (/** @type {number} */ yaw, /** @type {number} */ pitch) => {
  const c = state.chosen
  if (!c || !turns(c)) return
  pinHere()
  // With less motion there is no spin to die away: each press, or repeat of a held key, is one step.
  if (restful.matches) Object.assign(c, { yaw: c.yaw + yaw / 14, pitch: c.pitch + pitch / 14 })
  else Object.assign(c, yaw ? { dyaw: yaw } : { dpitch: pitch })
}

/**
 * The whole screen as each place gives it. Android and the program have their own way, and there Escape means nothing to it. A
 * browser leaves it with Escape: some let the page have that key while it is pressed, and only leave if it is held.
 */
const ownFull = /** @type {{ shelfworn?: { full?: { on?: boolean, turn: () => void, listen?: (hear: (on: boolean) => void) => void } | null } }} */ (globalThis).shelfworn?.full ?? null
let filled = false
ownFull?.listen?.((on) => {
  filled = on
  document.dispatchEvent(new Event('fullscreenchange'))
})
async function turnFull() {
  if (ownFull) return ownFull.turn()
  if (document.fullscreenElement) return document.exitFullscreen()
  await document.documentElement.requestFullscreen()
  // Only the page on top may ask, and on the website the shelf is inside one.
  await /** @type {any} */ (window.top ?? window).navigator.keyboard?.lock?.(['Escape'])
}

/**
 * The keys, by what they write and not by where they are, so they work on any keyboard.
 * `held`: goes on while the key is held down.
 * @type {Record<string, { act: () => void, held?: boolean }>}
 */
const KEY = {
  ArrowLeft: { act: () => browse(-1), held: true },
  ArrowRight: { act: () => browse(1), held: true },
  ArrowUp: { act: () => void (walk(-1) || alongList(-1) || setVolume(sound.level + 0.05)), held: true },
  ArrowDown: { act: () => void (walk(1) || alongList(1) || setVolume(sound.level - 0.05)), held: true },
  'Shift ArrowLeft': { act: () => turn(-2.2, 0), held: true },
  'Shift ArrowRight': { act: () => turn(2.2, 0), held: true },
  'Shift ArrowUp': { act: () => turn(0, -1.6), held: true },
  'Shift ArrowDown': { act: () => turn(0, 1.6), held: true },
  'Ctrl ArrowLeft': { act: () => moveZoom(0.3, 0, true), held: true },
  'Ctrl ArrowRight': { act: () => moveZoom(-0.3, 0, true), held: true },
  'Ctrl ArrowUp': { act: () => moveZoom(0, -0.3, true), held: true },
  'Ctrl ArrowDown': { act: () => moveZoom(0, 0.3, true), held: true },
  Enter: { act: enter },
  Escape: { act: () => void stepBack() },
  r: { act: () => void surprise() },
  x: { act: nextShuffle },
  '+': { act: () => zoomKey(1.25), held: true },
  '=': { act: () => zoomKey(1.25), held: true }, // where + needs Shift, the same key without it
  '-': { act: () => zoomKey(0.8), held: true },
  0: { act: () => zoomRest() },
  ' ': { act: playOrPause },
  MediaPlayPause: { act: playOrPause },
  '.': { act: () => skip(1) },
  MediaTrackNext: { act: () => skip(1) },
  ',': { act: () => skip(-1) },
  MediaTrackPrevious: { act: () => skip(-1) },
  m: { act: () => setVolume(sound.level, !sound.muted) },
  // An open case whose list slides has these: a lid less a song or two.
  Home: { act: () => void (slideTo(() => 0) || goTo(0)) },
  End: { act: () => void (slideTo(({ slide }) => slide.most) || goTo(rows.row().length - 1)) },
  PageUp: { act: () => void (readOn(-1) || slideTo(({ slide }) => slide.goal - PRINT.height + 2) || goToGroup(-1)), held: true },
  PageDown: { act: () => void (readOn(1) || slideTo(({ slide }) => slide.goal + PRINT.height - 2) || goToGroup(1)), held: true },
  n: { act: () => goToSounding() },
  l: { act: toggleLyrics },
  g: { act: () => void verses.focus(0) },
  o: {
    act() {
      document.body.classList.add('menu-instant')
      menu.open()
    }
  },
  s: { act: nextOrder },
  h: {
    act() {
      guides.on = !guides.on
      remember('guides', guides.on ? 'on' : 'off')
    }
  },
  f: { act: () => void turnFull().catch(() => {}) },
  '?': {
    act() {
      touches.did('button')
      settings.open('controls')
    }
  },
  ...Object.fromEntries(VIEWS.map(({ id }, i) => [String(i + 1), { act: () => void ((i < 2 && turnTray(i)) || show(id)) }]))
}

/** How a direction turns a volume in the hand, sideways and up, in radians a second. @type {Record<string, [number, number] | undefined>} */
const TURNS = { left: [-2.2, 0], right: [2.2, 0], up: [0, -1.6], down: [0, 1.6] }
/** The keys of a volume in the hand; the music's are the shelf's. @type {Record<string, () => void>} */
const IN_HAND = {
  ...Object.fromEntries(Object.entries(TURNS).map(([way, by]) => [`Arrow${way[0].toUpperCase()}${way.slice(1)}`, () => by && comics?.push(...by)])),
  Enter: () => comics?.open(),
  Escape() {
    stopPick()
    void comics?.back()
  },
  r: () => void surprise(),
  '+': () => void comics?.closer(1.25),
  '=': () => void comics?.closer(1.25),
  '-': () => void comics?.closer(0.8),
  0: () => void comics?.closer()
}

keepUnderBar()
/** What the menu can ask of the video settings. @type {import('./menu.js').Page['video']} */
const videoPage = {
  choose(preset) {
    video = chooseVideo(video, preset)
    applyVideo()
    if (preset === 'auto') void measure()
  },
  set(key, value) {
    video = change(video, values, key, /** @type {never} */ (value))
    applyVideo()
  }
}
/** Milliseconds without a key, a finger, the wheel or a controller before the person is taken to be at nothing. A mouse that only moves is not going anywhere. */
const BUSY_FOR = 7000
let lastDid = -BUSY_FOR
const did = () => { lastDid = performance.now() }
for (const what of ['keydown', 'pointerdown', 'pointerup', 'pointercancel', 'wheel']) addEventListener(what, did, { capture: true, passive: true })
/** What the menu and Settings show, and what they ask for. @type {Parameters<typeof createSettings>[1]} */
const panels = {
  changeView: (direction) => void ((!/** @type {HTMLDialogElement} */ ($('menu')).open && turnTray(direction < 0 ? 0 : 1)) || show(VIEWS[(VIEWS.findIndex(({ id }) => id === state.view) + direction + VIEWS.length) % VIEWS.length].id)),
  lyricsFocus: (direction) => verses.focus(direction),
  lyricsChoose: () => verses.activate(),
  reading: () => comics?.holds() === 'reading',
  barred: () => document.body.classList.contains('reader-bar-on'),
  idle: () => !state.then && !comics?.holds() && !hand.down && performance.now() - lastDid > BUSY_FOR,
  did() {
    did()
    if (place() !== 'read') hud.come(LONGER)
  },
  usage: usage.there ? usage : undefined,
  show: (what) => showCollection(/** @type {Collection} */ (what)),
  view: show,
  taste,
  text(change) {
    textTastes.change(change)
    comics?.text(change)
  },
  skin: setSkin,
  wear: keepWorn,
  shelfRows: askShelfRows,
  bind(cover) {
    const item = inHand()
    if (item) comics?.setCovers(item.volume.series, cover)
  },
  side: (to) => void comics?.setSide(to),
  gamepad(action) {
    const turns = inHand() ? TURNS[action] : undefined
    if (turns) return comics?.push(...turns)
    if (comics?.holds() && action !== 'back' && !(inHand() && action === 'choose') && action !== 'play') return
    keyboard.used = keyboard.here = true
    if (action === 'choose') enter()
    else if (action === 'back') {
      stepBack()
    }
    else if (action === 'left' || action === 'right') browse(action === 'left' ? -1 : 1)
    else if (action === 'up' || action === 'down') {
      if (readOn(action === 'up' ? -1 : 1)) { /* the words take the direction */ }
      else if (state.chosen?.opening) nextTrack(action === 'up' ? -1 : 1)
      // Where there are no rows to go over, they go into the lines of the lyrics that follow the song, if they are there.
      else if (!walk(action === 'up' ? -1 : 1)) verses.focus(0)
    } else if (action === 'play') playOrPause()
    wake()
  },
  inHand: () => state.chosen !== null || Boolean(comics?.holds()),
  zooms: () => zooms() && !state.chosen,
  /** The search, asked for with a controller. */
  search(controller) {
    if (!isOut() && !comics?.holds()) void searchPanel?.open(controller)
  },
  searchPad: (controller, hit, way) => searchPanel?.pad(controller, hit, way),
  camera(x, y, dt) {
    // Up looks from above: the top of the thing comes forward.
    const [yaw, pitch] = [x * dt * 2.2, -y * dt * 1.6]
    if (inHand()) return comics?.nudge(yaw, pitch)
    if (!state.chosen) return void zoomFront(Math.exp(x * dt * 1.5))
    if (!turns(state.chosen)) return
    pinHere()
    state.chosen.yaw += yaw
    state.chosen.pitch += pitch
    wake()
  },
  volumeBy: (by) => setVolume(sound.level + by * 0.05),
  changeMedium(by) {
    const there = mediaNow()
    if (there.length > 1) showCollection(there[(there.indexOf(going ?? collection) + by + there.length) % there.length])
  },
  act: {
    before: KEY[','].act, play: playOrPause, after: KEY['.'].act, locate: () => goToSounding(), mute: KEY.m.act,
    full: KEY.f.act,
    quit: () => /** @type {{ shelfworn?: { quit?: () => void } }} */ (window).shelfworn?.quit?.(),
    guides: KEY.h.act,
    lyrics() {
      toggleLyrics()
      // The sheet of a window held upright lies over them.
      if (reads && sheet.matches) menu.close()
    },
    chapters() {
      menu.close()
      comics?.reader()?.openChapters()
    },
    folders: () => collectionFolders(),
    touches: () => void turnTouches(),
    help() {
      menu.close()
      settings.open('controls')
    },
    look: () => panels.looks?.look_theme.set(isLight() ? 'dark' : 'light'),
    surprise() {
      menu.close()
      void surprise()
    },
    move() {
      menu.close()
      void moveVolume()
    },
    forgetUses: () => askForget(words, () => forgetting.all()),
    report: () => void report(),
    tutorial() {
      settings.close()
      tutorial.start({ manual: true, hasDiscs: hasGuide && things().length > 0, blocked: false })
      hud.come()
    }
  },
  /** Kept while it is there: where the system ends the page under it, the page that comes back opens it at the same place. */
  placed: config.returned === undefined ? undefined : (at) => void remember('settings-at', at ? JSON.stringify(at) : ''),
  onOpen: () => void tutorial.done('menu'),
  onSettings(open) {
    underSettings = open
    if (open) {
      readTastes()
      if (open === 'all') rest()
      else wake()
      return
    }
    if (unopened) remember('unopened-told', String(unopened))
    if (underReader) return
    render() // at once: it is seen again in this same moment
    wake()
  },
  onPadChange() {
    drawTutorial()
  },
  seek: (at) => void player.seek(at).then(wake),
  volume: setVolume,
  openingSound: away ? undefined : (on) => void remember('opening-sound', on ? 'on' : 'off'),
  awake: keepAwake && ((on) => {
    remember('awake', on ? 'on' : 'off')
    screenOn()
  }),
  zoomViews(on) {
    zoomsViews = on
    remember('zoom-views', on ? 'on' : 'off')
    if (!on) frameShelf()
  },
  left: () => leftFiles,
  vibration: vibration ? (level) => vibration.set(level) : undefined,
  touchVolume: (level) => void remember('touch-volume', String(Math.max(0, Math.min(1, level)))),
  order: (by) => orderBy(/** @type {import('./order.js').Order} */ (by)),
  shuffle: (to) => setShuffle(modeFrom(to)),
  speak(to) {
    if (to !== language) usage.note('changed', 'language')
    remember('language', to)
    speak(/** @type {import('./words.js').Language} */ (to))
    comics?.speak()
  },
  video: videoPage,
  looks: themed ? {
    look_theme: {
      now: themeChosen,
      set(theme) {
        usage.note('changed', 'theme')
        remember('theme', theme)
        setTheme(themeFrom(theme))
        tellWindow()
      }
    }
  } : undefined,
  now() {
    const album = albums.find((a) => a.id === now.albumId)
    return {
      light: themed ? isLight() : undefined,
      video: { preset: video.preset, values, picked: video.picked, shape: !away },
      chapters: Boolean(comics?.reader()?.chapters()), playing: plays(), sounds: album ? `${album.title} · ${album.artist}` : '', place: player.position(), seeks: output !== 'aimp', level: sound.level, muted: sound.muted,
      full: ownFull ? ownFull.on ?? filled : Boolean(document.fullscreenElement), canFill: Boolean(ownFull) || document.fullscreenEnabled, order: going ? orderNow(going) : rows.by(), view: state.view, medium: going ?? collection, tastes: tastes.now(), text: textTastes.now(), worn: wornSet, guides: guides.on, shelfRows: shelfRows.count(), zoomViews: zoomsViews, folders: Boolean(atFirst), comics: Boolean(config.comics), collection: mediaNow().length > 1 ? going ?? collection : null, media: mediaNow(), moves: moveTo(), covers: inHand() && comics?.covers(/** @type {import('./comics.js').Item} */ (inHand())), side: comics?.side() ?? 'auto', unopened: toTell(), touches: touching(), opening: remember('opening-sound') !== 'off', awake: remember('awake') === 'on', touchLevel: touchLevel(), vibration: restful.matches ? undefined : vibration?.level(), lyrics: lyrics.now() && showsWords(), reports: !away, guide: hasGuide, language, shuffle: player.shuffles ? player.shuffle() : null, picks: things().length > 0, remote: output === 'android' && keyboard.used
    }
  }
}
const settings = createSettings(/** @type {HTMLDialogElement} */ ($('settings')), panels)
const menu = createMenu($('more'), /** @type {HTMLDialogElement} */ ($('menu')), panels, settings)
/** The songs of the disc in the hand, for what the bar says of the one that sounds. @type {{ id: string, tracks: (import('./players/direct.js').Track & { bits?: number, hz?: number })[] }} */
let songsHeld = { id: '', tracks: [] }
/** @param {string} id */
function songsOf(id) {
  if (songsHeld.id === id) return songsHeld.tracks
  const mine = songsHeld = { id, tracks: [] }
  void answer(`/api/tracks/${id}`).then((tracks) => {
    mine.tracks = tracks
    if (mine === songsHeld) bar?.draw()
  }, () => { if (mine === songsHeld) songsHeld = { id: '', tracks: [] } })
  return mine.tracks
}
/** The volumes of its series, in their order, of those on the shelf or of those that are asked for. @param {import('./comics.js').Item} item @param {(other: import('./comics.js').Item) => boolean} [among] */
function seriesOf(item, among = (i) => rows.placeOf(i.id) >= 0) {
  const { series } = item.volume
  const order = (/** @type {import('./comics.js').Item} */ { volume: { number } }) => (number === null || Number.isNaN(Number(number)) ? Infinity : Number(number))
  return !series ? [item] : (comics?.items ?? []).filter((i) => i.volume.series === series && among(i)).sort((a, b) => (order(a) === order(b) ? 0 : order(a) - order(b)))
}
/** Those that come before and after it. @param {import('./comics.js').Item} item */
function besideOf(item) {
  const all = seriesOf(item)
  const at = all.findIndex((i) => i.id === item.id)
  return { before: all[at - 1] ?? null, after: (at < 0 ? null : all[at + 1]) ?? null }
}
/** The one in the hand, or the one that is read, goes back to its place, and another of its series comes: to the hand, or to its pages. @param {string} id @param {boolean} [reads] */
function goToVolume(id, reads = false) {
  if (!comics || rows.placeOf(id) < 0) return
  if (reads) comics.shutPages()
  comics.back()
  if (comics.holds()) return
  const slot = slotOf(rows.placeOf(id))
  goToSlot(slot)
  choose(slot)
  if (reads && inHand()?.id === id) comics.open()
}
/** The music that is on while something else is in the hand or read. @returns {import('./reader/reader.js').Music | null} */
function musicOn() {
  const its = () => albums.find((a) => a.id === (player.coming?.()?.albumId ?? now.albumId))
  return its() ? { playing: () => plays(), title: () => { const album = its(); return album ? `${album.title} · ${album.artist}` : '' }, toggle: playOrPause } : null
}
/** How far a volume is read, from 0 to 1, and in words. @param {{ at: number, of: number, text: boolean }} progress */
function readSaid({ at, of, text }) {
  const part = of > 1 ? Math.min(1, at / (of - 1)) : 0
  return { part, said: !of ? '' : text ? pct(part, language) : `${at + 1} / ${of}` }
}
/** @param {import('./comics.js').Item} item @returns {import('./bar.js').Held} */
function volumeSaid(item) {
  const { before, after } = besideOf(item)
  const music = musicOn()
  return { of: 'volume', music: music && { playing: music.playing(), title: music.title() }, title: item.title, ...readSaid(comics?.progress() ?? { at: 0, of: 0, text: false }), before: before !== null, after: after !== null }
}
bar = createBar($('close-up'), {
  now() {
    const album = state.chosen?.album
    const volume = inHand()
    if (volume) return volumeSaid(volume)
    if (!album) {
      const left = offered()
      if (!left) return null
      if ('album' in left) return { of: 'left', title: `${left.title} · ${left.album.artist}`, said: lasting(left.at), reads: false }
      const { title, volume: { pages, mode } } = left.item
      return { of: 'left', title, said: readSaid({ at: left.at, of: pages, text: mode === 'text' }).said, reads: true }
    }
    const mine = album.id === now.albumId
    const tracks = songsOf(album.id)
    const song = mine ? tracks.find((t) => t.id === now.trackId) : undefined
    const place = mine ? player.position() : null
    // Whoever looks at the other CD reads which one sounds.
    const away = song && openDouble() && state.chosen?.tray.cd !== playingDisc() ? `CD ${playingDisc() + 1} · ` : ''
    return {
      of: 'disc', title: `${away}${song?.title ?? album.title} · ${album.artist}`, quality: qualityOf(song ?? tracks[0]), playing: plays(album.id),
      place: place && { at: seeking ?? place.at, of: place.of }, seeks: output !== 'aimp', lyrics: mine && lyrics.now() ? showsWords() : null,
      loud: output === 'android' ? null : { level: sound.level, muted: sound.muted, language }
    }
  },
  before: () => skip(-1), after: () => skip(1), play: playOrPause, move: moveBy, mute: KEY.m.act, loud: setVolume,
  seek: (at) => void player.seek(at).then(wake),
  volume(by) {
    const item = inHand()
    const other = item && besideOf(item)[by < 0 ? 'before' : 'after']
    if (other) goToVolume(other.id)
  },
  lyrics() {
    const mine = state.chosen?.album.id === now.albumId
    if (mine && lyrics.now()) return toggleLyrics()
    say(() => words[mine ? 'no_lyrics' : 'lyrics_when_played'], 2400)
  }
})
/** What the bar offers over the views is no wider than they are, with the die beside them. */
const foot = document.getElementById('foot') ?? $('views')
const atFoot = new ResizeObserver(() => {
  if (foot.offsetWidth) $('close-up').style.setProperty('--foot-wide', `${foot.offsetWidth}px`)
  frontName.room.key = between.of = '' // what it stands over is of another height
  wake()
})
for (const e of [foot, $('close-up'), $('more'), document.getElementById('front-name')]) if (e) atFoot.observe(e)
const searchButton = /** @type {HTMLButtonElement | null} */ (document.getElementById('search-button'))
const searchDialog = /** @type {HTMLDialogElement | null} */ (document.getElementById('search-panel'))
const searchPanel = searchButton && searchDialog ? createSearch(searchButton, searchDialog, {
  words: () => words,
  async things() {
    let failed = false
    if (config.comics && !comics) {
      try { await takeComics(await comicsNow()) } catch { failed = true }
    }
    return { items: [...albums, ...comics?.items ?? []], failed }
  },
  tracks: (id) => answer(`/api/tracks/${encodeURIComponent(id)}`),
  used: (id, by) => by === 'most' ? uses.much(id) : uses.at(id),
  cover: async (volume) => (await comicsNow(), /** @type {NonNullable<typeof comics>} */ (comics).coverOf(volume)),
  disc: async (album) => {
    const { id } = album
    if (away) return read(`/api/cover/${id}?size=512`) // nothing is kept there
    const url = `/api/cover/${id}`
    const kept = await readSmall(url).catch(() => undefined)
    if (kept) return kept
    const whole = await read(url)
    return whole && makeSmall(url, whole)
  },
  choose(thing, medium, track) {
    const at = rows.placeOf(thing.id)
    if (at < 0) showCollection(medium, thing.id, true)
    else {
      const slot = slotOf(at)
      goToSlot(slot)
      choose(slot)
    }
    // A song that was looked for sounds, as when it is pressed in the case.
    if (track) playTrack(thing.id, track)
  }
}) : null
addEventListener('keydown', (event) => {
  if (!searchPanel || event.repeat || event.altKey || event.metaKey || event.shiftKey || document.querySelector('dialog[open]')) return
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return
  if (!(event.ctrlKey && event.key.toLowerCase() === 'f') && !(!event.ctrlKey && event.key === '/')) return
  if (isOut() || comics?.holds()) return
  event.preventDefault()
  event.stopImmediatePropagation()
  void searchPanel.open()
}, { capture: true })
const rowMenu = document.getElementById('row-menu')
if (rowMenu) {
  rowMenu.append(icon('menu'))
  rowMenu.addEventListener('click', () => menu.open())
}
$('menu').addEventListener('close', () => document.body.classList.remove('menu-instant'))

/** The website keeps its help beside the menu; the app has it in the menu. */
const helpButton = document.getElementById('help-button')
if (helpButton) {
  helpButton.append(icon('help'))
  helpButton.addEventListener('click', () => settings.open('controls'))
}
const surpriseButton = document.getElementById('surprise')
if (surpriseButton) {
  surpriseButton.append(icon('surprise'))
  surpriseButton.addEventListener('click', () => void surprise())
}

const tutorialEl = document.getElementById('tutorial')
let tutorialOrigin = 0
const tutorial = createTutorial({
  read: (key) => remember(key),
  write: (key, value) => void remember(key, value),
  existing: existingUser,
  changed(step) {
    if (step === 0) tutorialOrigin = state.goal
    if (step === 3) hud.come(FIRST)
    drawTutorial()
  }
})
function checkBrowseTutorial() {
  if (tutorial.step() === 0 && Math.abs(state.goal - tutorialOrigin) >= 0.8) tutorial.done('browse')
}
/** Renders the compact four-step tutorial pill when active. */
function drawTutorial() {
  if (!tutorialEl) return
  const step = tutorial.step()
  const pad = menu.padLabels()
  const mode = pad ? 'pad' : touched ? 'touch' : 'pointer'
  const said = (/** @type {string} */ what) => (step === null || !words ? '' : words[/** @type {keyof typeof words} */ (`tutorial_${TUTORIAL_STEPS[step]}_${mode}${what}`)])
  let text = (collection === 'music' ? '' : said(`_${collection}`)) || said('') || ''
  // The step that points to the menu's button in its corner waits while it is away. A controller and a remote have a button of their own to press.
  const active = step !== null && !($('more').hidden && text.includes('≡'))
  tutorialEl.hidden = !active
  tutorialEl.classList.toggle('step-menu', active && step === TUTORIAL_STEPS.length - 1)
  document.body.classList.toggle('tutorial-menu', active && step === TUTORIAL_STEPS.length - 1)
  if (!active || !words) return
  if (!tutorialEl.firstElementChild) {
    const dots = document.createElement('div')
    dots.className = 'tut-dots'
    for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
      const dash = document.createElement('span')
      dash.className = 'tut-dash'
      dots.append(dash)
    }
    const count = document.createElement('span')
    count.className = 'tut-count'
    dots.append(count)
    const skipBtn = document.createElement('button')
    skipBtn.type = 'button'
    skipBtn.className = 'tut-skip'
    skipBtn.addEventListener('click', () => tutorial.skip())
    const top = document.createElement('div')
    top.className = 'tut-top'
    top.append(dots, skipBtn)
    const msg = document.createElement('p')
    msg.className = 'tut-msg'
    tutorialEl.append(top, msg)
  }
  const dashes = tutorialEl.querySelectorAll('.tut-dash')
  dashes.forEach((d, i) => {
    d.classList.toggle('done', i < step)
    d.classList.toggle('now', i === step)
  })
  const count = tutorialEl.querySelector('.tut-count')
  if (count) count.textContent = `${step + 1} / ${TUTORIAL_STEPS.length}`
  const skipBtn = tutorialEl.querySelector('.tut-skip')
  if (skipBtn) skipBtn.textContent = step === TUTORIAL_STEPS.length - 1 ? words.tutorial_done : words.tutorial_skip
  const msg = tutorialEl.querySelector('.tut-msg')
  if (msg) {
    if (pad) sayButtons(msg, text, pad)
    else msg.textContent = text
  }
}

// Any touch calms Serpent, and does nothing else; so do Escape and Enter. The other keys do their own too, and
// those of the music leave it there: paused, it rests.
const MUSIC = [' ', 'm', 'x', ',', '.', 'ArrowUp', 'ArrowDown', 'MediaPlayPause', 'MediaTrackNext', 'MediaTrackPrevious']
let hushed = false
for (const what of /** @type {const} */ (['pointerdown', 'pointerup', 'click', 'wheel'])) {
  addEventListener(what, (e) => {
    if (what === 'pointerdown' || what === 'wheel') [hushed, snake.awaits] = [snake.on, null]
    if (!hushed) return
    e.stopPropagation()
    e.preventDefault()
    calmSnake()
    if (what === 'click') hushed = false
  }, { capture: true, passive: false })
}
addEventListener('keydown', (e) => {
  hushed = false
  if (!(snake.on || snake.awaits) || ['1', '2', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(e.key)) return
  if (!snake.on) return void (snake.awaits = null)
  if (!e.shiftKey && !e.ctrlKey && MUSIC.includes(e.key.length === 1 ? e.key.toLowerCase() : e.key)) return
  calmSnake()
  if (['Escape', 'Enter'].includes(e.key)) e.stopImmediatePropagation()
})

// With a volume out, only the music's keys and the way back are the shelf's; in the hand it has its own, and the reader has others.
const WITH_A_VOLUME = ['m', 'x', ',', '.', 'f', 'MediaPlayPause', 'MediaTrackNext', 'MediaTrackPrevious']
/** And in the hand these too: there Space plays the music, as beside a case. */
const AND_IN_HAND = [' ', 'o', '?', 'Tab']
/** Over its pages the menu is there too. */
const AND_READING = ['o']
addEventListener('keydown', (e) => {
  const held = comics?.holds()
  if (!held || held === 'asking' || document.querySelector('dialog[open]')) return
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (!e.ctrlKey && !e.altKey && !e.metaKey && [...WITH_A_VOLUME, ...held === 'hand' ? AND_IN_HAND : held === 'reading' ? AND_READING : []].includes(key)) return
  if (held === 'hand') {
    if (e.target instanceof HTMLButtonElement && e.key === 'Enter') return
    e.stopPropagation()
    if (e.altKey || e.metaKey || !IN_HAND[key]) return
    e.preventDefault()
    if (!e.repeat || (key !== 'Enter' && key !== 'Escape')) IN_HAND[key]()
    return
  }
  if (held === 'moving' && e.key === 'Escape') comics?.back()
  if (held === 'moving' || (e.ctrlKey && ['+', '-', '=', '0'].includes(e.key))) e.preventDefault()
  e.stopPropagation()
}, { capture: true })

addEventListener('keydown', (e) => {
  // With any dialog open the keys are for it. The list of keys is the only one that a key of the shelf closes.
  if (document.querySelector('dialog[open]')) {
    if (e.key !== '?' || settings.at() !== 'controls') return
    e.preventDefault()
    return settings.close()
  }
  // The browser's own zoom would make the page blurred, not closer.
  if (e.ctrlKey && !e.altKey && ['+', '=', '-', '0'].includes(e.key)) {
    e.preventDefault()
    KEY[e.key].act()
    return
  }
  if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.startsWith('Arrow')) {
    e.preventDefault()
    KEY[`Ctrl ${e.key}`].act()
    return
  }
  // AltGr says Ctrl and Alt too, and some keyboards need it to write these signs.
  if ((e.ctrlKey || e.altKey || e.metaKey) && !e.getModifierState('AltGraph')) return
  // A line of the lyrics holds the arrows, Enter and Escape for as long as it is the one that is chosen.
  if (e.target instanceof HTMLElement && e.target.classList.contains('seek-line') && !e.shiftKey && ['ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'g', 'G'].includes(e.key)) {
    e.preventDefault()
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') void verses.focus(e.key === 'ArrowUp' ? -1 : 1)
    else if (e.key === 'Enter') void verses.activate()
    else e.target.blur()
    wake()
    return
  }
  const onButton = e.target instanceof HTMLButtonElement
  if (onButton && (e.key === 'Enter' || e.key === ' ')) return
  const arrow = e.key.startsWith('Arrow')
  const key = KEY[e.shiftKey && arrow ? `Shift ${e.key}` : e.key.length === 1 ? e.key.toLowerCase() : e.key]
  const tab = e.key === 'Tab' && state.chosen?.opening
  if (!key && !tab) return
  e.preventDefault()
  keyboard.repeats = e.repeat
  if (e.repeat && !key?.held && !tab) return
  const rowKeys = viewOf(state.view).rows && !state.chosen ? ['ArrowUp', 'ArrowDown'] : []
  if ([...rowKeys, 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key) && !e.shiftKey || tab) keyboard.used = keyboard.here = true
  else if (e.key === ' ' || (e.shiftKey && arrow)) keyboard.here = true
  if (tab) nextTrack(e.shiftKey ? -1 : 1)
  else key.act()
  if (!e.repeat && wakes(e.key, e.timeStamp / 1000)) callSnake()
  wake()
})

// A button that was clicked does not keep the keyboard: the next Space is for the disc.
addEventListener('click', (e) => {
  if (e.detail && e.target instanceof Element) /** @type {HTMLElement | null} */ (e.target.closest('body > :not(dialog) button'))?.blur()
})

$('views').addEventListener('click', (e) => {
  const view = e.target instanceof HTMLElement ? e.target.dataset.view : undefined
  if (view === state.view) nextOrder()
  else if (view) show(view)
})
$('guides').addEventListener('click', (e) => {
  for (const guide of guides.shown.values()) if (guide.e === e.target) goToSlot(guide.slot)
})
$('back').addEventListener('click', () => {
  if (inHand()) return void comics?.back()
  if (!offered()) return leave()
  // Where back is, what the bar offers has a cross: it forgets it.
  resume.forget()
  withdrawOffer()
})
$('read').addEventListener('click', () => comics?.open())

let still = 0
/** The window changed its size, or its screen. Its shape is followed at once; the buffers wait until it is still. */
function reshape() {
  if (spared) free = spared = freeNow()
  stage.reshape()
  // Another window is framed anew. What is looked at closer is left as it is.
  rowsTaken = null
  frameShelf()
  clearTimeout(still)
  still = window.setTimeout(async () => {
    const now = still
    await askRoom()
    if (now !== still) return // it changed again
    fit()
    wake()
    void askPace()
  }, 180)
  wake()
}
addEventListener('resize', reshape)
let ratio = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
function otherScreen() {
  ratio.removeEventListener('change', otherScreen)
  ratio = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
  ratio.addEventListener('change', otherScreen)
  reshape()
}
ratio.addEventListener('change', otherScreen)

/** How long a picture of this screen takes, milliseconds. */
let screenMs = 1000 / 60
function stopPace() {
  if (!paceRaf) return
  cancelAnimationFrame(paceRaf)
  paceRaf = 0
  paceTurn++
}
function runPace() {
  if (!paceWanted || paceRaf || running || frozen || document.hidden) return
  const turn = ++paceTurn
  /** @type {number[]} */
  const times = []
  const step = (/** @type {number} */ t) => {
    paceRaf = 0
    if (turn !== paceTurn || running || frozen || document.hidden) return
    times.push(t)
    if (times.length < 13) return void (paceRaf = requestAnimationFrame(step))
    paceWanted = false
    screenMs = times.slice(1).map((at, i) => at - times[i]).sort((a, b) => a - b)[6]
    quality.screen(Math.max(screenMs, gap))
  }
  paceRaf = requestAnimationFrame(step)
}
/** How long a frame of this screen takes, with nothing being drawn. */
function askPace() {
  paceWanted = true
  runPace()
}
/** Another program can come and take what was free: checked every 15 s only while visible and moving. */
function syncRoom() {
  const active = !fixed && !light && !document.hidden && running && calm <= 2
  if (!active) {
    clearTimeout(roomTimer)
    roomTimer = 0
    return
  }
  if (roomTimer) return
  const wait = Math.max(500, 15000 - (performance.now() - lastRoom))
  roomTimer = window.setTimeout(async () => {
    roomTimer = 0
    if (!document.hidden && running && calm <= 2 && await askRoom()) {
      owed ||= performance.now()
      wake()
    }
    syncRoom()
  }, wait)
}
const SHED_AFTER = 60000
/** Keeps what is in sight, the covers next to it on both sides, the sounding disc, and any open or serpent case. */
function keepWhileHidden() {
  const keep = new Set(wanted.map((a) => a.id))
  if (now.albumId) keep.add(now.albumId)
  if (state.chosen) keep.add(state.chosen.album.id)
  if (snake.on || serpent.here()) for (const a of inSnake()) keep.add(a.id)
  const margin = handheld ? 3 : 4
  const seenSlots = placed.flatMap((p, i) => (p.seen ? [slots[i]] : []))
  const low = seenSlots.length ? Math.min(...seenSlots) : Math.round(state.goal)
  const high = seenSlots.length ? Math.max(...seenSlots) : Math.round(state.goal)
  for (let slot = low - margin; slot <= high + margin; slot++) {
    const album = rows.album(slot)
    if (album) keep.add(album.id)
  }
  return keep
}
/** Lets go of far covers, zoom/close-up caches and the waking buffer once the page has been hidden a minute. */
function shedHidden() {
  shedTimer = 0
  if (!document.hidden) return
  const keep = keepWhileHidden()
  for (const [id, entry] of skins) {
    if (!entry.skin || entry.busy || keep.has(id)) continue
    freeSkin(entry.skin)
    skins.delete(id)
  }
  dropNear(() => false)
  dropReady()
  comics?.shed(keep)
  glimpses?.drop()
  stage.shed?.()
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopPace()
    rest()
    clearTimeout(looking)
    clearTimeout(shedTimer)
    shedTimer = window.setTimeout(shedHidden, SHED_AFTER)
    return
  }
  clearTimeout(shedTimer)
  shedTimer = 0
  wake()
  lookBack()
  runPace()
  syncRoom()
  if (zoom.toZ >= 1.15) void lookNear()
  void lyrics.follow(now.trackId)
})
let looking = 0
/** A little after the page comes into view, or has started: if the card refuses its picture, the shelf would stay black, and what it is drawn on is made again. Once for each time. */
function lookBack() {
  clearTimeout(looking)
  looking = window.setTimeout(() => {
    if (document.hidden || frozen || !warmed) return
    // This look draws a picture, and under the signature none is drawn: it is made once the signature is gone.
    if (covered) return void signature?.over.then(lookBack)
    fit()
    if (!stage.refuses(render)) return
    stage.renew()
    fit()
    wake()
  }, 2000)
}
/** The sounds of the hand, once nothing moves, or soon if something does not stop: a disc that sounds turns all the time. */
async function bringTouches() {
  const end = performance.now() + 4000
  do await new Promise((resolve) => setTimeout(resolve, 400))
  while (running && performance.now() < end)
  touches.prepare()
}

/** Covers and names were found, or the disk with them is back: what was drawn without them is drawn again. */
async function drawAgain() {
  const c = state.chosen
  if (c?.list) {
    const tracks = await answer(`/api/tracks/${c.album.id}`).catch(() => [])
    if (c.list && tracks.length === c.list.tracks.length) {
      Object.assign(c.list, { tracks, wide: 0 })
      void fineList()
    }
  }
  const currentSkin = getSkin()
  const known = new Map(albums.map((a) => [a.id, a]))
  for (const fresh of /** @type {Album[]} */ (await answer('/api/albums').catch(() => []))) {
    const album = known.get(fresh.id)
    if (!album) continue
    const redraw = needsRedraw(album, fresh, currentSkin)
    album.hasCover = fresh.hasCover
    album.hasDiscArt = fresh.hasDiscArt
    if (!redraw) continue
    if (c?.list && c.album === album) {
      c.list.wide = 0
      void fineList()
    }
    const skin = skins.get(fresh.id)?.skin
    if (skin) skin.blind = true
    dropNear((other) => other !== fresh.id)
    if (ready?.album.id === fresh.id) dropReady()
    if (c && c === state.chosen && c.album.id === fresh.id) void printClose(c)
  }
  glimpses?.again()
  searchPanel?.dress()
  if (folders.away.size) return
  for (const [id, entry] of skins) {
    const [old, album] = [entry.skin, known.get(id)]
    if (!old?.blind || entry.busy || !album) continue
    const skin = await makeSkin(album, LIST_PRINT, 128)
    const leaves = skins.get(id) === entry ? old : skin
    if (leaves === old) Object.assign(entry, { skin, bare: false })
    freeSkin(leaves)
    wake()
  }
}

/** Choosing a folder again puts it right, where that is what gives the permission: on a telephone. @param {string} path @returns {import('./notices.js').Remedy | null} */
const remedyFor = (path) => (output === 'android' ? { says: () => words.choose_again, act: () => void chooseAgain(path) } : null)
/** @param {string} path */
async function chooseAgain(path) {
  const got = await findAgain(words.where_collection, path).catch(() => null)
  if (!got || got.picker === false) return notices.wrong('picker', () => (got && 'no_picker' in words ? String(words.no_picker) : words.failed_picker))
  notices.gone('picker')
}
/** Says which folders went and which are back. @param {{ path: string, trouble: string | null }[]} all @param {'music' | 'comics'} [of] */
function tellFolders(all, of = 'music') {
  // Of a folder with comics alone, only that Android does not let it be read is said: one that is not connected takes them off the shelf.
  folders[of] = new Map(all.flatMap(({ path, trouble }) => (trouble === 'closed' || (trouble === 'away' && of === 'music') ? [[path, trouble]] : [])))
  const gone = new Map([...folders.comics, ...folders.music])
  const left = [...gone].filter(([path, why]) => folders.away.get(path) !== why)
  const back = [...folders.away.keys()].filter((path) => !gone.has(path))
  if (!left.length && !back.length) return
  folders.away = gone
  for (const [path, why] of left) notices.wrong(`folder ${path}`, () => fill(why === 'closed' ? words.folder_shut : words.folder_gone, { path }), { remedy: remedyFor(path) })
  for (const path of back) {
    notices.gone(`folder ${path}`)
    say(() => fill(words.folder_back, { path }))
  }
  void drawAgain()
}

/** Waits while the page is visible; if hidden, stops the timer and wakes as soon as it returns. @param {number} ms */
function waitVisible(ms) {
  return new Promise((resolve) => {
    let timer = 0
    const done = () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
      resolve(undefined)
    }
    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer)
        timer = 0
      } else done()
    }
    document.addEventListener('visibilitychange', onVisibility)
    if (!document.hidden) timer = window.setTimeout(done, ms)
  })
}

/** The music's folders may have changed since the last time, and an external disk comes and goes: they are looked at for as long as the page is there. */
async function watchLibrary() {
  if (!atFirst) return
  forVersion(atFirst.version)
  const fresh = /** @type {HTMLButtonElement} */ ($('fresh'))
  let { art, songs } = atFirst
  let bare = !albums.length // no disc is here to be pictured again
  let discsSaid = JSON.stringify([atFirst.version, atFirst.folders])
  addEventListener('online', connected)
  /** What sounds, what is in the hand and what is on the shelf, in that order. */
  const seen = () => [...new Set([now.albumId, state.chosen?.album.id, ...wanted.map((a) => a.id)].filter((id) => typeof id === 'string'))]
  for (let status = atFirst; ; status = await libraryNow(undefined, seen()).catch(() => status)) {
    const changed = status.version !== atFirst.version
    const reading = status.phase === 'reading' && status.total > 60
    if (status.phase === 'ready') tellFolders(status.folders)
    if (bare && noMusic(status)) {
      bare = false
      painters.keepOnly([])
      void painters.glimpsesOf([])
    }
    const says = JSON.stringify([status.version, status.folders])
    if (says !== discsSaid) player.forget()
    // The search keeps each disc's songs: they are asked for again, as a disc may have others now, or better named.
    if (says !== discsSaid || status.art !== art) searchPanel?.forget()
    discsSaid = says
    if (status.art !== art) void drawAgain()
    if (status.songs !== songs) lyrics.again()
    ;({ art, songs } = status)
    const hide = !(changed || reading) || (reading && state.chosen !== null)
    if (fresh.hidden !== hide) {
      fresh.hidden = hide
      if (!hide) hud.come(FIRST)
    }
    if (fresh.disabled !== reading) fresh.disabled = reading
    const text = reading ? fill(words.still_reading, { percent: Math.floor((status.read / status.total) * 100) }) : words.new_discs
    if (fresh.textContent !== text) fresh.textContent = text
    await waitVisible(status.phase === 'ready' ? 3000 : 1500)
  }
}

// --- The comics -----------------------------------------------------------------------------------------

const hasComics = () => Boolean(comics?.items.length)
/** @param {import('./comics.js').Item['volume'][]} shelf */
async function bringComics(shelf) {
  if (!comics) {
    // The next part of the volumes can be told of meanwhile, and waits for this same one. With one each, the last to be ready stayed, with only its part.
    comicsMade ??= import('./comics.js').then(({ createComics }) => createComics({
      stage: () => stage, send, handheld, wake, words: () => words, language: () => language, still: () => restful.matches, bends: query.get('covers') !== 'stiff',
      titled({ id }) {
        const one = titles.of(id)
        return one?.there ? one.texture : null
      },
      music: musicOn,
      menu: () => menu.open(),
      known: () => bar?.draw(),
      leftAt(id) {
        resume.read(id)
        withdrawOffer()
      },
      beside(item) {
        const { before, after } = besideOf(item)
        return { before: before && (() => goToVolume(before.id, true)), after: after && (() => goToVolume(after.id, true)) }
      },
      moved() {
        controls()
        reopen?.reads(document.body.classList.contains('reading') ? rows.album(comics?.outAt()[0] ?? -1)?.id ?? null : null)
        if (!inHand()) return
        hud.come(LONGER) // the next step is there to be seen
        tutorial.done('open')
      },
      turned: () => wake(),
      kept: () => volumesKept({ handheld, modest: light, free: roomLeft, memory: /** @type {any} */ (navigator).deviceMemory }),
      covered(on) {
        underReader = on
        screenOn()
        tally()
        if (on) {
          rest()
          stage.unseen()
          if (!discsShown()) tutorial.done('play')
        }
        else {
          fit()
          render() // at once: the reader goes in this same moment
          wake()
        }
      },
      heard: () => (touching() && !sound.muted ? touchLevel() : 0),
      failed(text) {
        usage.note('error', 'unopened')
        notices.wrong('comic', text)
      }
    })).catch((error) => {
      comicsMade = null // the next that come try again
      throw error
    })
    comics = await comicsMade
  }
  comics.set(shelf)
  for (const item of comics.items) wear.use(item.id, uses.of(item.id))
}
/** The book the system ended the page under is open again, as the person left it, unless they do something else first. @param {string} id */
async function goBackTo(id) {
  while (document.body.classList.contains('bare') || document.hidden) await waitVisible(200)
  const at = rows.placeOf(id)
  if (at < 0 || state.chosen || state.then || comics?.holds() || Math.round(state.goal) !== at) return
  choose(at)
  while (comics?.holds() === 'moving') await waitVisible(60)
  if (inHand()?.id === id) comics?.open()
}
/** What the shelf is about to show, while its picture goes dark: the menu says it at once. @type {Collection | null} */
let going = null
/** What was in front where each medium was left. @type {Map<Collection, string>} */
const lefts = new Map()
/** The shelf's row anew, for the collection of now. */
function fillRow() {
  rows = rowsNow()
  for (const o of outNow()) o.slot = placeFor(o.album)
  giveChances()
  first.clear()
  held.clear()
  trail = []
  guides.by = null
  glimpses?.again()
}
/**
 * Changes what the shelf shows, in half light. @param {Collection} to @param {string | null} [albumId] the disc to be in front @param {boolean} [close] and to be taken out
 */
function showCollection(to, albumId = null, close = false) {
  if ((state.then && !going) || comics?.holds() || !mediaNow().includes(to)) return
  awaited = null
  if (!albumId) remember('collection', to)
  if (to === (going ?? collection)) return
  touches.did('view', rows.album(Math.round(state.goal)))
  calmSnake()
  going = to
  drawMedia()
  menu.draw()
  settings.draw()
  // Another one asked for while it goes dark takes its place.
  cut(() => {
    going = null
    if (to === collection) return
    putBack()
    const front = rows.album(Math.round(state.goal))?.id
    if (front) lefts.set(collection, front)
    collection = to
    if (to === 'music') comics?.leave()
    if (!discsShown()) {
      dropReady()
      dropNear(() => false)
    }
    fillRow()
    settleView()
    const back = albumId ?? lefts.get(to)
    const at = back ? rows.placeOf(back) : -1
    state.goal = state.scroll = at < 0 ? 0 : at
    state.side = 0
    zoomRest(true)
    controls()
    drawTutorial()
    // The fade's callback is still in state.then until it returns; choose once it has cleared.
    if (close) queueMicrotask(() => choose(state.goal))
  })
}
/** The medium chosen the last time, while nothing of it has been read yet. @type {Collection | null} */
let awaited = wished() === collection ? null : wished()
/** A volume on its way to the other shelf, which the page goes with. @type {{ id: string, to: 'comics' | 'books' } | null} */
let moved = null
/** Files of comics and books that could not be opened: how many there are, and how many the person has been told of. */
let unopened = 0
/** And which they are, by why. @type {ReturnType<typeof leftOut>} */
let leftFiles = []
const toTell = () => (unopened > Number(remember('unopened-told') ?? 0) ? unopened : 0)
let comicsRecoveryTold = false
/** The last volumes that were told of, on their way to the shelf: the first time their code has to come too. */
let onTheWay = Promise.resolve()
/** What the server says of the comics is taken to the shelf. @param {import('./comics-folders.js').Told} told */
async function takeComics(told) {
  if (!comicsRecoveryTold && (told.recovering || told.settingsUnavailable)) {
    comicsRecoveryTold = true
    notices.wrong('comics-settings', () => told.settingsUnavailable ? words.comics_unavailable : words.comics_recovered)
  }
  if (told.phase === 'ready') {
    tellFolders(told.folders, 'comics')
    leftFiles = leftOut(told.folders)
    unopened = leftFiles.reduce((n, { names, more }) => n + names.length + more, 0)
    // Fewer than were told: the ones that fail from now on are news.
    if (unopened < Number(remember('unopened-told') ?? 0)) remember('unopened-told', String(unopened))
  }
  if (told.shelf) {
    if (comics?.holds()) return
    comicsVersion = told.version
    comicsShelf = told.shelf
  }
  tidyComics(told)
  if (told.shelf) {
    if (!told.shelf.length && !comics) return
    const front = collection === 'music' ? null : rows.album(Math.round(state.goal))?.id ?? null
    onTheWay = bringComics(told.shelf)
    await onTheWay
    const follow = moved
    moved = null
    const there = mediaNow()
    // The page goes with a volume that changed shelf, unless both are in sight; and leaves a medium with nothing left.
    if ((follow && collection !== 'all') || !there.includes(collection)) {
      if (!there.length) return location.reload()
      const to = mediumFor(follow?.to ?? wished(), there)
      if (follow) remember('collection', to)
      return showCollection(to, follow?.id)
    }
    if (collection !== 'music') {
      fillRow()
      const at = rows.placeOf(follow?.id ?? front)
      state.goal = state.scroll = at < 0 ? 0 : at
    }
  }
  if (awaited && mediaNow().includes(awaited) && !state.chosen) showCollection(awaited)
  drawMedia()
  menu.draw()
  settings.draw()
  wake()
}
/** The volumes that are on the shelf now. */
let comicsVersion = toldComics?.volumes ? toldComics.version : -1
/** All of them as the server last listed them, and the list that the kept pictures were last tidied for. */
let comicsShelf = toldComics?.shelf
let tidied = -1
/** Once every folder was looked through, what is kept of volumes that are gone, or were replaced, is dropped. @param {import('./comics-folders.js').Told} told */
function tidyComics(told) {
  if (!comicsShelf || told.version !== comicsVersion || told.version === tidied || !wholeShelf(told)) return
  tidied = told.version
  void readerKeep.sweep(comicsShelf).catch(() => {})
}
function collectionFolders() {
  const had = comics?.items.length ?? 0
  void openCollection(words, atFirst?.version ?? 0, {
    put: (panel) => settings.hold('folders', panel),
    async shown() {
      settings.close() // they are seen where they are
      // Somebody else may have been told of them before, and be still bringing them.
      await saysWhile(words.comics_opening, comicsNow(comicsVersion).then(takeComics).catch(() => {}).then(() => onTheWay).catch(() => {}))
      if (collection === 'music' && (comics?.items.length ?? 0) > had) showCollection(mediaNow().includes('comics') ? 'comics' : 'books')
    }
  })
}
/** Says that the volume in the hand is a book and not a comic, or the other way. Its file is not touched. */
async function moveVolume() {
  const item = inHand()
  if (!item || moved) return
  const to = shelfOf(item.volume) === 'books' ? 'comics' : 'books'
  const done = await fetch('/api/comics/kind', { method: 'POST', body: JSON.stringify({ id: item.volume.id, kind: to === 'books' ? 'book' : 'comic' }) }).then((r) => r.ok, () => false)
  if (!done) return notices.wrong('move', () => words.move_failed)
  moved = { id: item.id, to }
  void comics?.back()
  // The shelf changes once the volume is back on it.
  while (comics?.holds()) await new Promise((resolve) => setTimeout(resolve, 100))
  await comicsNow(comicsVersion).then(takeComics).catch(() => {})
}
/** Their folders are looked at for as long as the page is there, as the music's are. */
async function watchComics() {
  if (!config.comics) return
  for (;;) {
    const told = await comicsNow(comicsVersion).catch(() => null)
    if (told) await takeComics(told).catch(console.error)
    await waitVisible(!told || told.phase === 'ready' || told.phase === 'new' ? 8000 : 1500)
  }
}
// --- The media: the one on the shelf, chosen over the views too; what is used of them, and how a page looks -----
$('media').append(...(/** @type {const} */ (['all', 'music', 'comics', 'books'])).map((medium) => {
  const b = document.createElement('button')
  Object.assign(b.dataset, { medium, word: `show_${medium}` })
  b.addEventListener('click', () => showCollection(medium))
  return b
}))
/** With large letters a bar slides to the side: the one that is chosen is brought into sight. @param {HTMLElement} button @param {boolean} on */
function press(button, on) {
  if (button.getAttribute('aria-pressed') === String(on)) return
  button.setAttribute('aria-pressed', String(on))
  if (on) button.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function drawMedia() {
  const there = mediaNow()
  $('media').hidden = there.length < 2
  for (const b of $('media').querySelectorAll('button')) {
    b.hidden = !there.includes(/** @type {Collection} */ (b.dataset.medium))
    press(b, b.dataset.medium === (going ?? collection))
  }
}

/** How a page is lit and how its paper sounds, and how the letters of a book are: the reader's own settings, read and kept where it keeps them. */
const [tastes, textTastes] = [createTaste(readerKeep, 'tastes', TASTES, () => settings.draw()), createTaste(readerKeep, 'text-tastes', DEFAULT_TEXT, () => settings.draw())]
function readTastes() {
  if (!config.comics) return
  tastes.read()
  textTastes.read()
}
/** @param {'light' | 'sound'} which @param {number} level */
function taste(which, level) {
  comics?.taste(which, level)
  tastes.change({ [which]: level })
}
/** Whether the shelf shows its use, and how much: it is kept, for whatever draws it. */
let wornSet = wornFrom(remember('worn'))
/** @param {import('./uses.js').Worn} to */
function keepWorn(to) {
  wornSet = wornFrom(JSON.stringify(to))
  remember('worn', JSON.stringify(wornSet))
  wear.level(wornSet.on ? wornSet.level : 0)
  redrawWear()
}

wear.level(wornSet.on ? wornSet.level : 0)
for (const item of [...albums, ...things()]) wear.use(item.id, uses.of(item.id))
redrawWear()

const listening = createListening(uses)
const pagesRead = createReading(uses)
/** Forgets what was used, and the shelf shows it at once. */
function forgetUses(/** @type {number | undefined} */ until = undefined) {
  listening.forget()
  pagesRead.forget()
  withdrawOffer() // what is offered is of what is deleted
  const gone = uses.forget(until)
  if (gone) wake()
  return gone + resume.forget(until)
}
const forgetting = createForget({ keep: readerKeep, forget: forgetUses, empty: () => (remember('uses') ?? '[]') === '[]' && !resume.left() })
const forgotten = forgetting.start()
// Another tab of the same shelf forgot it: this one would write its own back.
addEventListener('storage', ({ key, newValue }) => { if (key === null || (key === 'uses' && (newValue ?? '[]') === '[]')) forgetUses() })
let tallying = 0
let tallied = 0
/** Tells what sounds and what is read, to be written down; and goes on asking while either does. */
function tally(leaving = false) {
  listening.hear(now.playing ? now.albumId : null, leaving)
  const open = comics?.holds() === 'reading'
  const seen = open && !document.hidden ? comics?.state() : null
  if (seen?.reader && seen.out) {
    pagesRead.see(seen.out.id, seen.reader.seen.filter((n) => typeof n === 'number'))
    const { id } = seen.out
    const volume = comics?.items.find((item) => item.id === id)?.volume
    if (volume && seen.reader.ready) {
      const shelf = shelfOf(volume)
      const one = shelf === 'books' ? 'book' : 'comic'
      usage.note('opened', shelf)
      usage.note('first', one)
      if (seen.reader.end) usage.note('finished', one)
    }
  }
  else if (open) pagesRead.away()
  else pagesRead.close()
  // Pages turn quickly; the music only has to be asked now and then, and a change of it is told as it comes.
  const every = open && !document.hidden ? 1000 : now.playing ? 15000 : 0
  if (every === tallied) return
  clearInterval(tallying)
  tallied = every
  if (every) tallying = window.setInterval(tally, every)
}
let noting = 0
/** Tells where the music is, to be kept, and goes on telling while it sounds. */
function noteLeft(atOnce = false) {
  // A player that cannot say a disc's songs cannot go on with one either: AIMP, and the website's samples.
  if (!player.songs) return
  const { albumId: album, trackId: track, playing } = now
  const place = album && track ? player.position() : null
  const line = player.line?.()
  // Heard to the end of its last song. With the whole collection shuffled a disc has no end.
  const ends = place && place.of > 0 && place.of - place.at < 3
  if (playing && ends && line && player.shuffle() !== 'all' && !line.songs.slice(line.index + 1).some((song) => song.albumId === album)) usage.note('finished', 'disc')
  // The song the disc began with has none of its disc before it in the line.
  resume.hear(album && track && place ? { album, track, at: place.at, of: place.of, playing, behind: comics?.holds() === 'reading', first: !line?.songs.slice(0, line.index).some((song) => song.albumId === album) } : null, atOnce)
  if (playing) noting ||= window.setInterval(noteLeft, 1000)
  else {
    clearInterval(noting)
    noting = 0
  }
}
/** What was used last, offered in the bar: only if it is known to be there, and nothing is loaded. */
async function offerResume() {
  await forgotten // what was deleted just before the app was closed may still be there until this
  const left = resume.left()
  const found = left && await ('volume' in left ? volumeLeft(left.volume) : discLeft(left)).finally(() => {
    mayOffer = false
    wake()
  })
  // Meanwhile something was asked for, or the record was deleted.
  if (!found || now.albumId || player.coming?.() || resume.left()?.when !== left.when) return
  offer = found
  controls()
}
/** @param {import('./resume.js').LeftDisc} left */
async function discLeft(left) {
  const album = albums.find((a) => a.id === left.album)
  if (!album || !player.songs) return
  const song = (await player.songs(left.album).catch(() => null))?.find((s) => s.id === left.track)
  if (!song || song.trouble) return
  // A telephone's list has looked at each file. A server's says what was read of them: the first byte says whether this one is still there.
  if (output !== 'android' && !(await fetch(`/api/audio/${left.track}`, { headers: { range: 'bytes=0-0' } }).then((res) => res.ok, () => false))) return
  return { album, track: song.id, title: song.title, at: left.at }
}
/** The comic or the book, or the next of its series once it was finished. @param {string} id */
async function volumeLeft(id) {
  const find = () => comics?.items.find(({ volume }) => volume.id === id)
  // A shelf of discs starts without them, and their folders may still be being looked at.
  while (config.comics && !find()) {
    const told = await comicsNow(comicsVersion).catch(() => null)
    if (told) await takeComics(told).catch(() => {})
    await onTheWay.catch(() => {})
    if (!told || told.phase === 'ready' || told.phase === 'new') break
    await waitVisible(1500)
  }
  const item = find()
  const found = item && await volumeToGoOn(seriesOf(item, (i) => shelfOf(i.volume) === shelfOf(item.volume)), id, (each) => readerKeep.get(`place:${each}`)).catch(() => null)
  // The list is of what was read of the files: the first byte says whether this one is still there.
  return found && await fetch(`/api/comic-range/${found.item.volume.id}?from=0&length=1`).then((res) => res.ok, () => false) ? found : null
}
/** What the bar offers now: it is of the shelf, with nothing in the hand. */
function offered() {
  return offer && !isOut() ? offer : null
}
function withdrawOffer() {
  mayOffer = false
  if (!offer) return
  offer = null
  controls()
}
function goOn() {
  const left = offered()
  if (!left) return
  withdrawOffer()
  if ('item' in left) return void openLeft(left.item)
  touches.did('play')
  void player.play(left.album.id, left.track, undefined, left.at)
}
/** It is opened where it was left, on its own shelf if it is not on this one. @param {import('./comics.js').Item} item */
async function openLeft({ id, volume }) {
  while (state.then) await waitVisible(60)
  if (rows.placeOf(id) < 0) showCollection(shelfOf(volume), id)
  while (state.then) await waitVisible(60)
  goToVolume(id, true)
}
/** Stepping back takes it out of sight, and the record is kept. @returns {boolean} whether it was in sight */
function putAway() {
  if (!offered() || !hud.shown()) return false
  withdrawOffer()
  return true
}
/** By use, the row is put in order again as the person comes back to it, and never while a hand is on it. */
function reorder() {
  if (!byUse(rows.by())) { comicsDirty = false; return }
  if (state.near || state.then || comics?.holds() || comics?.state().going || hand.down) return
  comicsDirty = false
  if (!rows.outdated()) return
  const moved = rows.change(rows.by(), Math.round(state.goal))
  state.scroll += moved
  state.goal += moved
  glimpses?.again()
  wake()
}
document.addEventListener('visibilitychange', () => {
  tally(document.hidden)
  noteLeft(document.hidden)
  if (!document.hidden) reorder()
})
addEventListener('pagehide', () => {
  tally(true)
  noteLeft(true)
})
tally() // the page can start with the music on

$('fresh').addEventListener('click', () => location.reload())

/** Stamps per-case wear onto `placed` before `stage.draw`: O(1) no-op when wear is off. @param {(Placed & { album: string })[]} list */
function applyWear(list) {
  if (!wear.active()) return
  for (const item of list) {
    const w = wear.of(item.album)
    if (w > 0) {
      item.wear = w
      item.wearSeed = wear.seed(item.album)
    }
  }
}
function redrawWear() {
  if ((wornSet.on && wornSet.level > 0) || wear.active()) void stage.prepareWear()
  if (frozen) render()
  else wake()
}

/** The first picture is on its way. */
let begun = false
// For tools/: put the page in a state, stop the clock, draw one picture.
Object.assign(window, {
  cds: {
    state, albums, frames, stage, glass, report, skins, show, choose, leave, toggleLid, wake, bringClose,
    /** Whether a close-up disc print is kept for the next case. */
    closeReady: () => Boolean(ready),
    showCollection, surprise, setShuffle, get picking() { return taking?.thing.id ?? null },
    /** Brings made-up volumes onto the shelf alongside the discs only while idle, never jumping under a hand. @param {import('./comics.js').Item['volume'][]} shelf @param {() => boolean} [quiet] @returns {Promise<boolean>} */
    async joinComics(shelf, quiet = () => true) {
      await bringComics(shelf)
      if (!hasComics() || collection !== 'music') return true
      if (!quiet() || hand.down || state.chosen || state.then || comics?.holds() || snake.on || snake.awaits || Math.abs(state.goal - state.scroll) > 0.01 || Math.abs(state.goal - Math.round(state.goal)) > 0.01 || Math.abs(zoom.toZ - zoom.z) > 0.01) return false
      const front = rows.album(Math.round(state.goal))?.id ?? null
      collection = 'all'
      fillRow()
      const at = rows.placeOf(front)
      state.goal = state.scroll = at < 0 ? 0 : at
      drawMedia()
      menu.draw()
      settings.draw()
      wake()
      return true
    },
    uses, get collection() { return collection }, get comics() { return comics }, turnTouches, toggleLyrics, lyrics, stepBack, tutorial, menu, settings,
    /** Before this there is nothing to stop. */
    get begun() { return begun },
    freeze(/** @type {boolean} */ on) {
      frozen = on
      if (!on) wake()
    },
    still(/** @type {Partial<typeof state>} */ change) {
      if (change.view) putBack()
      Object.assign(state, change)
      if (change.view) settleView()
      controls()
      render()
    },
    /** Moves the stopped clock by hand. */
    advance(/** @type {number} */ dt) {
      step(dt)
      turnDiscs(dt)
      render()
    },
    placed: () => placed, slots: () => slots, hud, arrange, lens: () => lensAt(mix), get rows() { return rows }, nextOrder, guides, snake, serpent, wakeSnake, calmSnake, mixAt: (/** @type {number} */ slot) => pastFor(slot - state.scroll).mix, sound, buttons, keyboard, zoom, near, get quality() { return quality }, get video() { return values }, get videoGap() { return gap }, get measured() { return lastMeasure }, videoPage, /** For the tools: draws at one level of the ladder, and stays there. */ hold(/** @type {number} */ level) { quality = createQuality(levels.length, level); fit() }, levels: () => levels, applyVideo, measure, fit, speak, render, step, turn: turnDiscs, discOf, now, player,
    /** Every case in reach has its picture. */
    shown: isDressed,
    /** How many of the cases in the picture have their own print. */
    inSight: () => {
      const cases = placed.filter((p) => p.seen)
      return { cases: cases.length, own: cases.filter((p) => skins.get(p.album)?.skin).length }
    },
    /** The shelf's rows, what is seen under them, and how many of what is on them have not their own look yet. */
    /** What the bar offers, for the tools. */
    offers: (/** @type {typeof offer} */ what) => { mayOffer = false; offer = what; controls(); wake() },
    askShelfRows, shelfRoom: () => shelfRows.room(), shelfRows, footing, lettered: (/** @type {string} */ id) => Boolean(titles.of(id)?.there),
    missing: () => wanted.filter((a) => !skins.get(a.id)?.skin).length + (comics && collection !== 'music' && !comics.state().ready ? 1 : 0),
    /** The small ones: how many there are, and whether there is nothing left to do. */
    glimpses: () => glimpses?.state(state.goal) ?? null,
    /** And so does every other there is room for. */
    ready: allMade,
    /** What is behind the shelf, for the tools. */
    theme: { get: themeChosen, set: (/** @type {string} */ name) => setTheme(themeFrom(name)) },
    backdrop: { get: () => backdrop?.id ?? 'plain', set: (/** @type {string} */ name) => { setBackground(backgroundFrom(name)); wake() }, lamps: () => backdrop?.lamps() ?? [], adding: () => backdrop?.adding(), settled: () => !backdrop || backdrop.settled(), look: lookBehind, scene: () => backdrop?.scene ?? null },
    /** The skin of the cases, and a way to change it, for the tools. */
    skin: { get: getSkin, set: setSkin },
    /** Debug and settings hook for case wear (`0..1`): `set`, `setFor`, `get`, `level`, `use`, `clear`. */
    wear: {
      set: (/** @type {number | null} */ v) => { const out = wear.set(v); redrawWear(); return out },
      setFor: (/** @type {string} */ id, /** @type {number | null} */ v) => { const out = wear.setFor(id, v); redrawWear(); return out },
      get: (/** @type {string | undefined} */ id) => wear.get(id),
      level: (/** @type {number | undefined} */ v) => { const out = wear.level(v); if (v !== undefined) redrawWear(); return out },
      use: (/** @type {string} */ id, /** @type {import('./worn.js').Use | null} */ u) => { const out = wear.use(id, u); redrawWear(); return out },
      clear: () => { wear.clear(); redrawWear() },
      active: () => wear.active()
    }
  }
})

/** Takes what the video settings say now: written down, and drawn from the next picture. */
function applyVideo() {
  remember('video', writeVideo(video))
  values = valuesOf(video, stage.card, weak)
  stage.look(values)
  document.body.classList.toggle('simple-glass', values.glass === 'simple')
  glass.setClear(values.glass === 'simple')
  // As it would be drawn after starting again: the buffers of the other kind, and the prints of their size.
  if (!away && stage.setLight(lightWith(values))) {
    light = stage.modest
    ;[LIST_PRINT, CLOSE_PRINT] = printsFor(light)
    paintAgain()
  }
  gap = every(values.cap)
  capped = cadence(values.cap)
  quality.screen(Math.max(screenMs, gap))
  if (!away) {
    levels = ladder(values).map((level) => video.preset === 'auto' ? level : { ...level, fullSize: true })
    remember(LEAST, '')
    quality = newQuality()
    quality.screen(Math.max(screenMs, gap))
    void askRoom()
  }
  fit()
  wake()
}

/**
 * The first time on this card: draws what is there as High does and times it until the card has done, then
 * keeps the finest preset that would be in time. Nobody sees it: it is under the signature.
 */
async function measure() {
  if (away || fixed || query.has('light') || query.has('full') || video.preset !== 'auto' || (video.picked && video.card === stage.card)) return
  if (weak(stage.card)) return void Object.assign(video, { picked: 'low', card: stage.card }), applyVideo()
  const from = performance.now()
  while (!(wanted.length && wanted.every((a) => skins.get(a.id)?.skin)) && performance.now() - from < 8000) await new Promise((resolve) => setTimeout(resolve, 60))
  frozen = true
  rest()
  const gl = /** @type {WebGL2RenderingContext} */ (stage.renderer.getContext())
  const paper = new Uint8Array(4)
  levels = ladder(PRESETS.high)
  quality = createQuality(levels.length, 0)
  stage.look(PRESETS.high)
  fit()
  /** @type {number[]} */
  const took = []
  try {
    for (let i = 0; i < 16; i++) {
      await new Promise(requestAnimationFrame)
      const began = performance.now()
      render()
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, paper) // waits until the card is done
      if (i >= 4) took.push(performance.now() - began)
    }
  } finally {
    frozen = false
  }
  const ms = took.sort((a, b) => a - b)[took.length >> 1]
  video = { ...video, picked: pick({ ms, screen: Math.min(screenMs, 1000 / 30), modest: false }), card: stage.card }
  lastMeasure = { ms, picked: video.picked }
  applyVideo()
}
/** Every case in reach has its picture. */
function isDressed() {
  return (wanted.length > 0 || collection !== 'music') && wanted.every((a) => skins.get(a.id)?.skin) && (collection === 'music' || Boolean(comics?.state().ready))
}
/** Waits for that, for as long as the signature could be over it. */
async function dressed() {
  for (const from = performance.now(); things().length && !isDressed() && performance.now() - from < 8000;) await new Promise((resolve) => setTimeout(resolve, 30))
}
/** For the tools. @type {{ ms: number, picked: string | null } | null} */
let lastMeasure = null

speak(language)
await Promise.all([askRoom(), stage.compile(), stage.prepareWear(), Promise.race([readBefore, new Promise((resolve) => setTimeout(resolve, 1500))])])
fit()
await stage.warm()
warmed = true
void askPace()
const measuring = measure()
// Before the first picture, which keeps the page busy for a while: the painters work meanwhile.
const worn = wearKept()
// Under the signature they are in their places, with nothing to draw; they come in as it leaves.
state.since = 60
zoomRest(true)
menu.draw()
wake()
// And Settings where it was, if the system ended the page under it.
const settingsWere = config.returned ? placeIn(remember('settings-at')) : null
remember('settings-at', '')
const left = reopen?.start() ?? null
if (left && rows.placeOf(left) >= 0) {
  state.goal = state.scroll = rows.placeOf(left)
  void goBackTo(left)
}
if (settingsWere) settings.open(settingsWere.id ?? undefined, settingsWere.top)
begun = true
signature?.seen()
/** The shelf is before the eyes: how long it took is only told if somebody was waiting for it. */
const shelfSeen = () => {
  usage.shelf(document.hidden ? null : performance.now())
  usage.note('view', state.view)
  const quality = video.preset === 'auto' ? video.picked : video.preset
  if (quality) usage.note('quality', quality)
}
if (!signature) shelfSeen()
void signature?.over.then(() => {
  reached('signature left')
  shelfSeen()
  state.since = restful.matches ? 60 : 0
  wake()
  tutorial.start({ manual: false, hasDiscs: hasGuide && things().length > 0, blocked: Boolean(document.querySelector('dialog[open]')) })
  void bringTouches()
})
reached('can be seen')
void lifted().then(offerResume)
await Promise.race([worn, new Promise((resolve) => setTimeout(resolve, 1500))])
signature?.ready(Promise.all([measuring, dressed()]))
lookBack()
// With nothing to show, what is over the shelf comes all the same.
void waitVisible(8000).then(dress)
void watchLibrary()
void watchComics()
