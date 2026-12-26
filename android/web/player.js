// Android makes the sound, in a service that goes on when nobody sees the page: here is what is known about it.
import { fetch } from './fetch.js'
import { listen, tell } from './native.js'
import { hello } from './hello.js'
import { createScratch } from './scratch.js'

/** @typedef {import('../../src/players/direct.js').Song & { path: string, album: string, artist: string }} Track */
const ARTWORK = 512 // pixels
/** Of a line, the songs Android holds: a long one does not fit, and each takes a look for its file. It is given more well before it ends. */
const [BEHIND, AHEAD, LOW] = [20, 40, 10]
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
export function createPlayer(_kind, { changed, heard, trouble }) {
  let now = hello.now
  let since = performance.now()
  /** What Android goes along, the whole of it, where in it the music is, and the part Android holds. @type {{ songs: Track[], index: number, from: number, end: number } | null} */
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
  const around = (/** @type {Track[]} */ songs, /** @type {number} */ index) => ({ songs, index, from: Math.max(0, index - BEHIND), end: Math.min(songs.length, index + 1 + AHEAD) })
  /** Android is given its part again, around where the music is, which goes on. */
  async function hold() {
    if (!line) return
    const mine = line = around(line.songs, line.index)
    covered.clear()
    await tell('line', { tracks: mine.songs.slice(mine.from, mine.end).map(wire), index: mine.index - mine.from }).catch((e) => {
      // Refused: it had gone on to another song. What it holds is not this, so the next song asks again.
      mine.end = mine.index
      throw e
    })
    if (line === mine) cover(now.albumId)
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
    const moved = i !== line.index
    line.index = i
    cover(now.albumId)
    if (moved && ((line.end - i <= LOW && line.end < line.songs.length) || (i - line.from < 3 && line.from > 0))) void hold().catch(() => {})
  }
  /** A disc's songs, or null when they cannot be asked for. @param {string} albumId @returns {Promise<Track[] | null>} */
  async function songs(albumId) {
    const [res, albums] = await Promise.all([fetch(`/api/songs/${albumId}`), fetch('/api/albums').then((r) => r.json())])
    if (!res.ok) return null
    const { title, artist } = albums.find((/** @type {{ id: string }} */ a) => a.id === albumId) ?? { title: '', artist: '' }
    return (await res.json()).map((/** @type {Track} */ t) => ({ ...t, albumId, album: title, artist }))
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
  const fails = () => trouble('failed')
  const at = () => Math.min(now.of, now.at + (now.playing ? (performance.now() - since) / 1000 : 0))
  const { place, ...scratch } = createScratch(() => now.playing, at)

  listen((told) => {
    if (told.event === 'now') {
      now = told
      since = performance.now()
      follows()
      changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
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
    coming: () => asking ?? (now.loading && now.albumId ? { albumId: now.albumId, held: false } : null),
    songs,
    async play(albumId, trackId, order) {
      const mine = ++turn
      const wanted = { albumId, held: false }
      asking = wanted
      const answered = () => {
        if (asking === wanted) asking = null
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
          album: { id: first.albumId, title: first.album, artist: first.artist }, index: next.index - next.from, at: 0, paused,
          tracks: next.songs.slice(next.from, next.end).map(wire)
        })
        line = next
        covered.clear()
        // Android may have said this song sounds before there was a line to find it in.
        if (now.trackId === first.id) changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
        // A press while Android was getting the songs ready reached what was there before them.
        if (mine === turn && wanted.held !== paused) await tell(wanted.held ? 'pause' : 'resume')
        answered()
        if (mine === turn) cover(first.albumId)
      } catch {
        answered()
        return fails()
      }
    },
    line: () => {
      const i = find(now.trackId)
      return line && i >= 0 ? { songs: line.songs, index: i } : null
    },
    follow(songs, index) {
      line = around(/** @type {Track[]} */ (songs), index)
      void hold().catch(() => {})
    },
    pause: () => {
      if (asking) asking.held = true
      return tell('pause').then(() => {}, fails)
    },
    resume: () => {
      if (asking) asking.held = false
      return tell('resume').then(() => {}, fails)
    },
    skip: (by) => tell('skip', { by }).then(() => {}, fails),
    volume: (level) => void tell('volume', { level }).catch(() => {}),
    seek: (at) => tell('seek', { at }).then(() => {}, fails),
    position: () => (now.trackId ? { at: at(), rate: now.playing ? 1 : 0, scratching: false, ...place(), of: now.of } : null)
  }
}
