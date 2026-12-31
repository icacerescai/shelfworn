// Android makes the sound, in a service that goes on when nobody sees the page: here is what is known about it.
import { fetch } from './fetch.js'
import { listen, tell } from './native.js'
import { hello } from './hello.js'
import { createScratch } from './scratch.js'
import { levelsOf } from '../../src/players/even.js'

/** @typedef {import('../../src/players/direct.js').Song & { path: string, album: string, artist: string }} Track */
const ARTWORK = 512 // pixels
const [BEHIND, AHEAD, PIECE, ALL_AHEAD] = [20, 40, 40, 500]
const DOES = 2000 // milliseconds that Android has to do what was pressed
/** What Android is told of one. */
const wire = (/** @type {Track} */ { id, title, path, seconds, from, to, albumId, album, artist }) => ({ id, title, path, seconds, albumId, album, artist, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) })

/** An album's cover, small, for the notification. @param {string} albumId @returns {Promise<string | null>} */
async function jpegOf(albumId) {
  const res = await fetch(`/api/cover/${albumId}`)
  if (!res.ok) return null
  const image = await createImageBitmap(await res.blob())
  const k = Math.min(1, ARTWORK / Math.max(image.width, image.height))
  const small = new OffscreenCanvas(Math.round(image.width * k), Math.round(image.height * k))
  const paper = /** @type {OffscreenCanvasRenderingContext2D} */ (small.getContext('2d'))
  paper.imageSmoothingQuality = 'high'
  paper.drawImage(image, 0, 0, small.width, small.height)
  image.close()
  const bytes = new Uint8Array(await (await small.convertToBlob({ type: 'image/jpeg', quality: 0.86 })).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

/** @param {string} _kind @param {import('../../src/players/player.js').Listener} listener @returns {import('../../src/players/player.js').Player} */
export function createPlayer(_kind, { changed, waits, heard, trouble }) {
  let now = hello.now
  let since = performance.now()
  /** What Android goes along, the whole of it, where in it the music is, the part Android holds, and what it is told of a song. @type {{ songs: Track[], index: number, from: number, end: number, wire: (song: Track) => import('./bridge.js').Song } | null} */
  let line = null
  /** The discs whose cover Android was given for what it holds. @type {Set<string>} */
  const covered = new Set()
  /** A song of the line, the nearest to where the music is. @param {string | null} trackId @returns {number} -1: it is not in it */
  const find = (trackId) => {
    if (!line) return -1
    for (let d = 0; d < line.songs.length; d++) {
      if (line.songs[line.index + d]?.id === trackId) return line.index + d
      if (line.songs[line.index - d]?.id === trackId) return line.index - d
    }
    return -1
  }
  let all = false
  let generation = 0
  let suspended = false
  let needsHold = false
  /** @type {Promise<void> | null} */
  let filling = null
  const around = (/** @type {Track[]} */ songs, /** @type {number} */ index) => {
    // How loud each is to be goes with it. Android's player only makes quieter.
    const level = levelsOf(songs, index)
    return { songs, index, from: Math.max(0, index - BEHIND), end: Math.min(songs.length, index + 1 + AHEAD), wire: (/** @type {Track} */ song) => ({ ...wire(song), level: level(song) }) }
  }
  function cancelFill() {
    generation++
    suspended = true
    needsHold = false
    filling = null
    void tell('cancelLine').catch(() => {})
  }
  function fill() {
    const mine = line
    if (!mine || filling || asking || suspended || !now.playing) return
    const version = generation
    const work = (async () => {
      let added = false
      while (line === mine && version === generation) {
        const limit = all ? Math.min(mine.songs.length, mine.index + 1 + ALL_AHEAD) : mine.songs.length
        const before = !all && mine.from > 0 && mine.end >= limit
        if (mine.end >= limit && !before) break
        const start = before ? Math.max(0, mine.from - PIECE) : mine.end
        const end = before ? mine.from : Math.min(limit, mine.end + PIECE)
        const edge = mine.songs[before ? mine.from : mine.end - 1].id
        await tell('extend', { before, edge, tracks: mine.songs.slice(start, end).map(mine.wire) })
        if (line !== mine || version !== generation) return
        if (before) mine.from = start
        else mine.end = end
        added = true
      }
      if (added && line === mine && version === generation && now.albumId) {
        covered.delete(now.albumId)
        cover(now.albumId)
      }
    })()
    filling = work
    void work.catch(() => {}).finally(() => { if (filling === work) filling = null })
  }
  /** Android is given the new line around the song that goes on. */
  async function hold() {
    if (!line) return
    const mine = line = around(line.songs, line.index)
    const version = generation
    covered.clear()
    await tell('line', { tracks: mine.songs.slice(mine.from, mine.end).map(mine.wire), index: mine.index - mine.from }).catch((e) => {
      // Another song may have started while Android was resolving the line.
      if (line === mine && version === generation) needsHold = true
      throw e
    })
    if (line === mine && version === generation) { suspended = false; cover(now.albumId); fill() }
  }
  /** The cover goes to the songs of its disc that Android holds, once. @param {string | null} albumId */
  function cover(albumId) {
    if (!albumId || covered.has(albumId)) return
    covered.add(albumId)
    void jpegOf(albumId).catch(() => null).then((jpeg) => tell('artwork', { albumId, jpeg })).catch(() => {})
  }
  /** After each change: where the music is in the line, and whether Android is near an end of its part. */
  function follows() {
    const i = find(now.trackId)
    if (!line || i < 0) return
    line.index = i
    cover(now.albumId)
    if (!asking && (needsHold || (all && i - line.from > BEHIND * 2))) {
      cancelFill()
      void hold().catch(() => {})
    } else fill()
  }
  /** A disc's songs, or null when they cannot be asked for. @param {string} albumId @returns {Promise<Track[] | null>} */
  async function songs(albumId) {
    const res = await fetch(`/api/songs/${albumId}`)
    if (!res.ok) return null
    return res.json()
  }
  /** Each order to play leaves the ones before behind. */
  let turn = 0
  /**
   * The order to play that Android has not answered yet: its disc, and whether it was told meanwhile to stay quiet.
   * Android gets the songs ready first, and a `pause` that comes then reaches what was there before them. Once it has
   * answered, `now` says itself whether the sound is on its way, and nothing is remembered here: a song that cannot be
   * read, a start that is refused and a stop all end it there.
   * @type {{ albumId: string, held: boolean } | null}
   */
  let asking = null
  /**
   * The last press on play or pause that Android has not done yet. Its word on what sounds comes after the press, and one from
   * before it can come first: until what was asked for is so, or Android has had time and it is not, the press is what is shown.
   * @type {{ albumId: string, held: boolean, heard: boolean } | null}
   */
  let pressed = null
  const isDone = () => pressed !== null && pressed.heard && (pressed.held ? !now.playing && !now.loading : now.playing || now.loading)
  const coming = () => asking ?? pressed ?? (now.loading && now.albumId ? { albumId: now.albumId, held: false } : null)
  let said = ''
  /** After each change of what is on its way: whoever shows it is told, once. */
  function tellComing() {
    const it = coming()
    const says = it ? `${it.albumId} ${it.held}` : ''
    if (says === said) return
    said = says
    waits?.()
  }
  const fails = () => trouble('failed')
  /** @param {boolean} held whether it is to be quiet @returns {Promise<void>} */
  function press(held) {
    if (asking) asking.held = held
    else if (now.albumId) pressed = { albumId: now.albumId, held, heard: false }
    const mine = pressed
    const over = () => {
      if (!mine || pressed !== mine) return
      pressed = null
      tellComing()
    }
    tellComing()
    return tell(held ? 'pause' : 'resume').then(() => {
      if (!mine) return
      mine.heard = true
      setTimeout(over, DOES)
    }, () => {
      over()
      fails()
    })
  }
  const at = () => Math.min(now.of, now.at + (now.playing ? (performance.now() - since) / 1000 : 0))
  const { place, ...scratch } = createScratch(() => now.playing, at)

  listen((told) => {
    if (told.event === 'now') {
      now = told
      since = performance.now()
      if (isDone()) pressed = null
      follows()
      changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
      tellComing()
    } else if (told.event === 'scratch') {
      if (!told.on || told.trackId !== now.trackId) {
        // The hand goes from song to song, and Android may say so a little later.
        const other = told.trackId !== now.trackId
        const song = other ? line?.songs[find(told.trackId)] : undefined
        now = { ...now, at: told.at, trackId: told.trackId, albumId: song?.albumId ?? now.albumId, of: song?.seconds ?? now.of }
        since = performance.now()
        if (other) {
          follows()
          changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
        }
      }
    } else if (told.event === 'volume') heard?.(told.level)
    else if (told.event === 'trouble') {
      const song = line?.songs[find(told.trackId)]
      trouble(told.what, song?.title, song?.codec)
    }
  })
  // The page can have started again with the music on. Not at once: whoever listens is still being made.
  setTimeout(() => {
    heard?.(hello.volume)
    if (now.albumId) changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
  })

  return {
    ...scratch,
    ownsVolume: true,
    coming,
    songs,
    cancelFill,
    queueAll: (/** @type {boolean} */ value) => { all = value },
    async play(albumId, trackId, order, start = 0) {
      const mine = ++turn
      cancelFill()
      const wanted = { albumId, held: false }
      asking = wanted
      pressed = null
      tellComing()
      const answered = () => {
        if (asking === wanted) asking = null
        tellComing()
      }
      const all = await songs(albumId) ?? []
      if (mine !== turn) return
      const tracks = all.filter((t) => !t.trouble)
      const asked = all.find((t) => t.id === trackId)
      const not = asked?.trouble ? asked : tracks.length ? null : all[0]
      if (not?.trouble || !all.length) answered()
      if (not?.trouble) return trouble(not.trouble, not.title, not.codec)
      if (!all.length) return trouble('no_tracks')
      const at = tracks.findIndex((t) => t.id === trackId)
      const made = order ? await order(tracks, tracks[at] ?? null) : { songs: tracks, index: Math.max(0, at) }
      if (mine !== turn) return
      const next = around(/** @type {Track[]} */ (made.songs), made.index)
      try {
        const paused = wanted.held
        const first = next.songs[next.index]
        await tell('play', {
          album: { id: first.albumId, title: first.album, artist: first.artist }, index: next.index - next.from, at: first.id === trackId ? start : 0, paused,
          tracks: next.songs.slice(next.from, next.end).map(next.wire)
        })
        if (mine !== turn) { answered(); return }
        line = next
        suspended = false
        covered.clear()
        // Android may have said this song sounds before there was a line to find it in.
        if (now.trackId === first.id) changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
        // A press while Android was getting the songs ready reached what was there before them.
        if (mine === turn && wanted.held !== paused) await tell(wanted.held ? 'pause' : 'resume')
        answered()
        if (mine === turn) { cover(first.albumId); fill() }
      } catch {
        answered()
        if (mine === turn) return fails()
      }
    },
    line: () => {
      const i = find(now.trackId)
      return line && i >= 0 ? { songs: line.songs, index: i } : null
    },
    follow(songs, index) {
      cancelFill()
      line = around(/** @type {Track[]} */ (songs), index)
      void hold().catch(() => {})
    },
    pause: () => press(true),
    resume: () => press(false),
    skip: (by) => tell('skip', { by }).then(() => {}, fails),
    volume: (level) => void tell('volume', { level }).catch(() => {}),
    even: (on) => void tell('even', { on }).catch(() => {}),
    seek: (at) => tell('seek', { at }).then(() => {}, fails),
    position: () => (now.trackId ? { at: at(), rate: now.playing ? 1 : 0, scratching: false, ...place(), of: now.of } : null)
  }
}
