// What the system needs to show the song and to send here the keys for music and the buttons of a
// headset, and a telephone to go on with its screen off. It goes by whatever page plays a media
// element, and the sound here comes from somewhere else: so a silent one, made here, plays along, and
// only once something has sounded. Android stops it for a call or an unplugged headset, and that
// stops the music too.

/** Ten seconds of nothing: under five, Chrome does not count it as music. */
function silence() {
  const rate = 8000
  const n = rate * 10
  const bytes = new Uint8Array(44 + n).fill(128, 44)
  const view = new DataView(bytes.buffer)
  const word = (/** @type {number} */ at, /** @type {string} */ text) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)))
  word(0, 'RIFF')
  view.setUint32(4, 36 + n, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  for (const [at, value] of [[20, 1], [22, 1], [32, 1], [34, 8]]) view.setUint16(at, value, true)
  for (const [at, value] of [[24, rate], [28, rate]]) view.setUint32(at, value, true)
  word(36, 'data')
  view.setUint32(40, n, true)
  return new Blob([bytes], { type: 'audio/wav' })
}

/**
 * @param {Pick<import('./player.js').Player, 'pause' | 'resume' | 'skip'>} player
 * @param {(albumId: string) => { title: string, artist: string, cover: string | null } | undefined} albumOf
 */
export function headset(player, albumOf) {
  const nothing = URL.createObjectURL(silence())
  const along = new Audio()
  along.loop = true
  /** Whether the music should sound, as far as this page knows. */
  let wanted = false
  along.addEventListener('pause', () => {
    if (wanted) void player.pause()
  })
  const { mediaSession } = navigator
  const on = {
    play: () => void player.resume(),
    pause: () => void player.pause(),
    nexttrack: () => void player.skip(1),
    previoustrack: () => void player.skip(-1)
  }
  for (const [what, then] of Object.entries(on)) mediaSession.setActionHandler(/** @type {MediaSessionAction} */ (what), then)

  /** @type {{ albumId: string, titles: Promise<Map<string, string>> } | null} */
  let known = null
  const titlesOf = (/** @type {string} */ albumId) => {
    if (known?.albumId !== albumId) {
      known = { albumId, titles: fetch(`/api/tracks/${albumId}`).then((res) => res.json()).then((all) => new Map(all.map((/** @type {{ id: string, title: string }} */ t) => [t.id, t.title])), () => new Map()) }
    }
    return known.titles
  }
  /** A title that is slow to come must not be written over what has come since. */
  let told = 0
  return {
    on,
    /** Whether the system has a player of this page, and so sends the keys for music to `on`. */
    holds: () => Boolean(along.src),
    /** @param {import('./player.js').Now} now */
    async tell({ playing, albumId, trackId }) {
      const mine = ++told
      wanted = playing
      mediaSession.playbackState = playing ? 'playing' : albumId ? 'paused' : 'none'
      if (playing) {
        if (!along.src) along.src = nothing
        void along.play().catch(() => {})
      } else along.pause()
      // With no disc on there is nothing to go on with: the system is left with no player, and no buttons that do nothing.
      if (!albumId) {
        along.removeAttribute('src')
        along.load()
      }
      const album = albumId && albumOf(albumId)
      if (!album || !trackId) return void (mediaSession.metadata = null)
      const title = (await titlesOf(albumId)).get(trackId) ?? album.title
      if (mine !== told) return
      mediaSession.metadata = new MediaMetadata({ title, artist: album.artist, album: album.title, artwork: album.cover ? [{ src: album.cover }] : [] })
    }
  }
}
