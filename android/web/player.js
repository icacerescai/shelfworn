// Android makes the sound, in a service that goes on when nobody sees the page: here is what is known about it.
import { fetch } from './fetch.js'
import { listen, tell } from './native.js'
import { hello } from './hello.js'
import { createScratch } from './scratch.js'

/** @typedef {import('../../src/players/direct.js').Track & { path: string }} Track */
const ARTWORK = 512 // pixels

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
  /** The songs of the disc that was put on last, by their ids. @type {Map<string, Track>} */
  let songs = new Map()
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
      changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
    } else if (told.event === 'scratch') {
      if (!told.on || told.trackId !== now.trackId) {
        // The hand goes from song to song, and Android may say so a little later.
        const other = told.trackId !== now.trackId
        now = { ...now, at: told.at, trackId: told.trackId, of: other ? songs.get(told.trackId)?.seconds ?? now.of : now.of }
        since = performance.now()
        if (other) changed({ playing: now.playing, albumId: now.albumId, trackId: now.trackId })
      }
    } else if (told.event === 'volume') heard?.(told.level)
    else if (told.event === 'trouble') {
      const song = songs.get(told.trackId)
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
    async play(albumId, trackId) {
      const mine = ++turn
      const wanted = { albumId, held: false }
      asking = wanted
      const answered = () => {
        if (asking === wanted) asking = null
      }
      const [res, albums] = await Promise.all([fetch(`/api/songs/${albumId}`), fetch('/api/albums').then((r) => r.json())])
      /** @type {Track[]} */
      const all = res.ok ? await res.json() : []
      if (mine !== turn) return
      const tracks = all.filter((t) => !t.trouble)
      const asked = all.find((t) => t.id === trackId)
      const not = asked?.trouble ? asked : tracks.length ? null : all[0]
      if (not?.trouble || !all.length) answered()
      if (not?.trouble) return trouble(not.trouble, not.title, not.codec)
      if (!all.length) return trouble('no_tracks')
      songs = new Map(tracks.map((t) => [t.id, t]))
      const { title, artist } = albums.find((/** @type {{ id: string }} */ a) => a.id === albumId) ?? { title: '', artist: '' }
      const index = Math.max(0, tracks.findIndex((t) => t.id === trackId))
      try {
        const paused = wanted.held
        await tell('play', {
          album: { id: albumId, title, artist }, index, at: 0, paused,
          tracks: tracks.map(({ id, title, path, seconds, from, to }) => ({ id, title, path, seconds, ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) }))
        })
        // A press while Android was getting the songs ready reached what was there before them.
        if (mine === turn && wanted.held !== paused) await tell(wanted.held ? 'pause' : 'resume')
        answered()
      } catch {
        answered()
        return fails()
      }
      const jpeg = await jpegOf(albumId).catch(() => null)
      if (mine === turn) await tell('artwork', { albumId, jpeg }).catch(() => {})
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
