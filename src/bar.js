// The bar under what is in the hand: back at its left, what is its own in the middle, the menu at its right. It is one piece on
// every screen, and only its middle changes: of a disc, what sounds and what is done with it; of a volume, how far it is read, and those beside it.
// With nothing in the hand it can offer to go on with what was left: play, and a cross where back is, to forget it.
import { clock, filled, icon, mark, pct, say, setDisabled, turnedOver, underFinger } from './parts.js'

/**
 * What the bar says. `playing`: the disc in the hand is the one that is heard; `place`: seconds of its song, null while it is not
 * the one that sounds; `seeks`: whether it can be taken elsewhere; `quality`: what kind of file it is; `lyrics`: null where there are none to show;
 * `loud`: how loud all of it is, and null where that is for the buttons of the telephone.
 * @typedef {{ of: 'disc', title: string, quality: string, playing: boolean, place: { at: number, of: number } | null, seeks: boolean, lyrics: boolean | null, loud: { level: number, muted: boolean, language: string } | null }} Heard
 * `part`: how much of it is read, from 0 to 1, and `said`, in words; `before` and `after`: whether its series has another at that side;
 * `music`: what is on meanwhile, null when nothing is.
 * @typedef {{ of: 'volume', title: string, said: string, part: number, before: boolean, after: boolean, music: { playing: boolean, title: string } | null }} Held
 * `left`: a song that was left halfway, and `at`, the second it was left at.
 * @typedef {{ of: 'left', title: string, at: number }} Left
 * @typedef {{ now: () => Heard | Held | Left | null, before: () => void, after: () => void, lyrics: () => void, play: () => void, seek: (at: number) => void, move: (seconds: number) => void, volume: (by: -1 | 1) => void, mute: () => void, loud: (level: number) => void }} Page `now`: null where there is nothing to say
 */

const EVERY = 250 // milliseconds from one look at the time to the next
const STEP = 5 // seconds an arrow of the keyboard goes
const LOUDER = 0.05 // and how much louder it makes it

/** What is said of a file: its kind, and its bits and kilohertz where they are more than those of a CD. @param {{ codec?: string, bits?: number, hz?: number } | undefined} track */
export const qualityOf = (track) => (!track?.codec ? '' : track.bits && track.hz ? `${track.codec} ${track.bits}/${Number((track.hz / 1000).toFixed(1))}` : track.codec)

/** @param {HTMLElement} root @param {Page} page */
export function createBar(root, page) {
  const part = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id))
  const [name, quality, time, before, play, after, lyrics] = ['bar-name', 'bar-quality', 'bar-time', 'before', 'play', 'after', 'words'].map(part)
  const place = underFinger(/** @type {HTMLInputElement} */ (part('place')))
  const [loud, mute] = ['loud', 'mute'].map(part)
  const level = underFinger(/** @type {HTMLInputElement} */ (part('level')))
  /** @type {import('./menu.js').Words} */
  let words
  let shape = ''
  let sign = ''
  let timer = 0
  /** The place is being chosen: it does not follow the music until it is let go. */
  let seeking = false

  const [volumeBefore, volumeAfter] = ['volume-before', 'volume-after'].map(part)
  // Where the bar of what is read has it.
  const volumePlay = part('volume-play')
  let volumeShape = ''
  play.addEventListener('click', page.play)
  volumePlay.addEventListener('click', page.play)
  volumeBefore.append(icon('volumeBefore'))
  volumeAfter.append(icon('volumeAfter'))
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
  mute.addEventListener('click', page.mute)
  level.addEventListener('input', () => page.loud(Number(level.value)))
  // Moved with a mouse it lets go: the arrows are for the disc again.
  level.addEventListener('change', () => { if (!level.matches(':focus-visible')) level.blur() })
  /** @param {number} by */
  const louder = (by) => {
    const now = page.now()
    if (now?.of === 'disc' && now.loud) page.loud(now.loud.level + by)
  }
  level.addEventListener('keydown', (event) => {
    const by = { ArrowLeft: -LOUDER, ArrowDown: -LOUDER, ArrowRight: LOUDER, ArrowUp: LOUDER }[event.key]
    if (!by || !level.matches(':focus-visible')) return
    event.preventDefault()
    event.stopPropagation()
    louder(by)
  })
  turnedOver(loud, louder)
  document.addEventListener('visibilitychange', () => draw())
  /** A controller keeps it in sight, also when a mouse would have it away: style.css. */
  const seen = () => !root.hidden && !document.hidden && !root.classList.contains('aside') && (!document.body.classList.contains('quiet') || document.body.classList.contains('controller-connected'))

  /** @param {Held} now */
  function drawVolume(now) {
    if (now.music) {
      const to = now.music.playing ? 'pause' : 'play'
      if (volumeShape !== to) volumePlay.replaceChildren(icon(volumeShape = to))
      mark(volumePlay, 'aria-label', `${words[to]}. ${now.music.title}`)
    }
    quality.hidden = true
    say(time, now.said)
    setDisabled(place, true)
    place.value = String(now.part)
    place.style.setProperty('--part', `${now.part * 100}%`)
    mark(place, 'aria-valuetext', now.said)
    mark(place, 'aria-label', words.bar_read)
  }

  /** @param {Heard['loud']} now */
  function drawLoud(now) {
    loud.hidden = !now
    if (!now) return
    const heard = now.muted ? 0 : now.level
    const to = heard ? 'loud' : 'mute'
    if (sign !== to) mute.replaceChildren(icon(sign = to))
    mark(mute, 'aria-label', now.muted ? words.menu_unmute : words.menu_mute)
    if (!level.matches(':active')) level.value = String(heard)
    filled(level)
    mark(level, 'aria-label', words.menu_volume)
    mark(level, 'aria-valuetext', pct(heard, now.language))
  }

  /** @param {'play' | 'pause'} to @param {string} label */
  function drawPlay(to, label) {
    if (shape !== to) play.replaceChildren(icon(shape = to))
    mark(play, 'aria-label', label)
  }

  /** @param {Left} now */
  function drawLeft({ at }) {
    quality.hidden = true
    drawPlay('play', words.resume)
    say(time, clock(at))
  }

  function draw() {
    clearTimeout(timer)
    const now = page.now()
    // As it goes it keeps what it had, and its place.
    if (!now) return
    for (const what of ['disc', 'volume', 'left']) root.classList.toggle(`of-${what}`, now.of === what)
    volumeBefore.hidden = !(now.of === 'volume' && now.before)
    volumeAfter.hidden = !(now.of === 'volume' && now.after)
    volumePlay.hidden = !(now.of === 'volume' && now.music)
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
    drawLoud(now.loud)
    if (now.playing && seen()) timer = window.setTimeout(draw, EVERY)
  }
  return {
    draw,
    /** Whether how loud it is can be read in it now. */
    tells: () => seen() && loud.getClientRects().length > 0 && !document.querySelector('dialog[open]'),
    /** @param {import('./menu.js').Words} to */
    speak(to) {
      words = to
      mark(root, 'aria-label', words.bar)
      draw()
    }
  }
}
