// The bar under what is in the hand: back at its left, what is its own in the middle, the menu at its right. It is one piece on
// every screen, and only its middle changes: of a disc, what sounds and what is done with it; of a volume, how far it is read, and those beside it.
// With nothing in the hand it can offer to go on with what was left: play, and a cross where back is, to forget it.
import { clock, icon, mark, say, setDisabled, underFinger } from './parts.js'

/**
 * What the bar says. `playing`: the disc in the hand is the one that is heard; `place`: seconds of its song, null while it is not
 * the one that sounds; `seeks`: whether it can be taken elsewhere; `quality`: what kind of file it is; `lyrics`: null where there are none to show.
 * @typedef {{ of: 'disc', title: string, quality: string, playing: boolean, place: { at: number, of: number } | null, seeks: boolean, lyrics: boolean | null }} Heard
 * `part`: how much of it is read, from 0 to 1, and `said`, in words; `before` and `after`: whether its series has another at that side.
 * @typedef {{ of: 'volume', title: string, said: string, part: number, before: boolean, after: boolean }} Held
 * `left`: a song that was left halfway: `place`, the second it was left at and how long it is, 0 if that is not known.
 * @typedef {{ of: 'left', title: string, place: { at: number, of: number } }} Left
 * @typedef {{ now: () => Heard | Held | Left | null, before: () => void, after: () => void, lyrics: () => void, seek: (at: number) => void, move: (seconds: number) => void, volume: (by: -1 | 1) => void }} Page `now`: null where there is nothing to say
 */

const EVERY = 250 // milliseconds from one look at the time to the next
const STEP = 5 // seconds an arrow of the keyboard goes

/** What is said of a file: its kind, and its bits and kilohertz where they are more than those of a CD. @param {{ codec?: string, bits?: number, hz?: number } | undefined} track */
export const qualityOf = (track) => (!track?.codec ? '' : track.bits && track.hz ? `${track.codec} ${track.bits}/${Number((track.hz / 1000).toFixed(1))}` : track.codec)

/** @param {HTMLElement} root @param {Page} page */
export function createBar(root, page) {
  const part = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
  const [name, quality, time, before, play, after, lyrics] = ['bar-name', 'bar-quality', 'bar-time', 'before', 'play', 'after', 'words'].map(part)
  const place = underFinger(/** @type {HTMLInputElement} */ (part('place')))
  /** @type {import('./menu.js').Words} */
  let words
  let shape = ''
  let timer = 0
  /** The place is being chosen: it does not follow the music until it is let go. */
  let seeking = false

  const [volumeBefore, volumeAfter] = ['volume-before', 'volume-after'].map(part)
  volumeBefore.append(icon('before'))
  volumeAfter.append(icon('after'))
  volumeBefore.addEventListener('click', () => page.volume(-1))
  volumeAfter.addEventListener('click', () => page.volume(1))
  root.classList.add('bar')
  root.setAttribute('role', 'group')
  const back = part('back')
  const [arrow, cross] = [icon('back'), icon('close')]
  back.prepend(arrow)
  before.append(icon('before'))
  after.append(icon('after'))
  before.addEventListener('click', page.before)
  after.addEventListener('click', page.after)
  lyrics.addEventListener('click', page.lyrics)
  place.addEventListener('input', () => {
    seeking = true
    draw()
  })
  place.addEventListener('change', () => {
    seeking = false
    const now = page.now()
    const of = now?.of === 'disc' && now.place?.of
    if (of) page.seek(Number(place.value) * of)
    if (!place.matches(':focus-visible')) place.blur()
  })
  place.addEventListener('keydown', (event) => {
    const by = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP }[event.key]
    if (!by || !place.matches(':focus-visible')) return
    event.preventDefault()
    event.stopPropagation()
    page.move(by)
    draw()
  })
  document.addEventListener('visibilitychange', () => draw())

  /** @param {Held} now */
  function drawVolume(now) {
    quality.hidden = true
    say(time, now.said)
    setDisabled(place, true)
    place.value = String(now.part)
    place.style.setProperty('--part', `${now.part * 100}%`)
    mark(place, 'aria-valuetext', now.said)
    mark(place, 'aria-label', words.bar_read)
  }

  /** @param {'play' | 'pause'} to @param {string} label */
  function drawPlay(to, label) {
    if (shape !== to) play.replaceChildren(icon(shape = to))
    mark(play, 'aria-label', label)
  }

  /** @param {Left} now */
  function drawLeft({ place: { at, of } }) {
    const said = of ? `${clock(at)} / ${clock(of)}` : clock(at)
    const part = of ? Math.min(1, at / of) : 0
    quality.hidden = true
    drawPlay('play', words.resume)
    say(time, said)
    setDisabled(place, true)
    place.value = String(part)
    place.style.setProperty('--part', `${part * 100}%`)
    mark(place, 'aria-valuetext', said)
    mark(place, 'aria-label', words.bar_place)
  }

  function draw() {
    clearTimeout(timer)
    const now = page.now()
    // As it goes it keeps what it had, and its place.
    if (!now) return
    for (const what of ['disc', 'volume', 'left']) root.classList.toggle(`of-${what}`, now.of === what)
    volumeBefore.hidden = !(now.of === 'volume' && now.before)
    volumeAfter.hidden = !(now.of === 'volume' && now.after)
    const sign = now.of === 'left' ? cross : arrow
    if (!sign.isConnected) (sign === cross ? arrow : cross).replaceWith(sign)
    if (!words) return
    mark(back, 'aria-label', now.of === 'left' ? words.resume_forget : words.back)
    say(name, now.title)
    if (now.of === 'volume') return drawVolume(now)
    if (now.of === 'left') return drawLeft(now)
    say(quality, now.quality)
    quality.hidden = !now.quality
    const to = now.playing ? 'pause' : 'play'
    drawPlay(to, words[to])
    const still = !now.place
    setDisabled(/** @type {HTMLButtonElement} */ (before), still)
    setDisabled(/** @type {HTMLButtonElement} */ (after), still)
    setDisabled(place, still || !now.seeks || !now.place?.of)
    const of = now.place?.of ?? 0
    if (!seeking) place.value = String(of ? (now.place?.at ?? 0) / of : 0)
    const at = Number(place.value) * of
    place.style.setProperty('--part', `${Number(place.value) * 100}%`)
    mark(place, 'aria-label', words.bar_place)
    mark(place, 'aria-valuetext', `${clock(at)} / ${clock(of)}`)
    say(time, of ? `${clock(at)} / ${clock(of)}` : '')
    mark(lyrics, 'aria-pressed', String(Boolean(now.lyrics)))
    mark(lyrics, 'aria-disabled', String(now.lyrics === null))
    if (now.playing && !root.hidden && !document.hidden && !document.body.classList.contains('quiet')) timer = window.setTimeout(draw, EVERY)
  }
  return {
    draw,
    /** @param {import('./menu.js').Words} to */
    speak(to) {
      words = to
      mark(root, 'aria-label', words.bar)
      draw()
    }
  }
}
