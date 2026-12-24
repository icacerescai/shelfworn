// AIMP makes the sound, asked through B-Side. Its state is read, so a pause made there counts too.

/** @param {import('./player.js').Listener} listener @param {import('./player.js').Where & { doc?: { hidden?: boolean, addEventListener?: EventTarget['addEventListener'], removeEventListener?: EventTarget['removeEventListener'] } | null, every?: number }} [how] @returns {import('./player.js').Player} */
export function aimpPlayer({ changed, heard, trouble }, { doc = typeof document === 'undefined' ? null : document, every = 1000 } = {}) {
  const ask = async (/** @type {string} */ name, body = {}) => {
    const res = await fetch(`/api/dj/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const out = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(out?.error?.code ?? 'bside_failed')
    return out
  }
  let asking = false
  /** @type {{ at: number, of: number, asked: number, playing: boolean } | null} */
  let place = null
  let turning = 0 // when the volume was last asked for here: an older answer does not undo it
  async function look() {
    if (asking || doc?.hidden) return
    asking = true
    const data = await ask('now').then((r) => r.data, () => null)
    asking = false
    const playing = data?.state === 'playing'
    place = data?.durationSec ? { at: data.positionSec ?? 0, of: data.durationSec, asked: performance.now(), playing } : null
    if (typeof data?.volume === 'number' && performance.now() - turning > 1500) heard?.(data.muted ? 0 : data.volume / 100)
    changed({ playing, albumId: data?.albumId ?? null, trackId: data?.trackId ?? null })
  }
  const tell = (/** @type {string} */ name, body = {}) => ask(name, body).catch((error) => trouble(error.message)).then(look)
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null
  const stop = () => {
    if (timer === null) return
    clearInterval(timer)
    timer = null
  }
  const sync = () => {
    if (doc?.hidden) stop()
    else {
      if (timer === null) timer = setInterval(look, every)
      void look()
    }
  }
  doc?.addEventListener?.('visibilitychange', sync)
  sync()
  let wait = 0
  return {
    ownsVolume: true,
    play: (albumId, trackId) => tell('play', { albumId, trackId }),
    pause: () => tell('control', { action: 'pause' }),
    resume: () => tell('control', { action: 'play' }),
    skip: (by) => tell('control', { action: by > 0 ? 'next' : 'previous' }),
    volume(level) {
      turning = performance.now()
      clearTimeout(wait)
      wait = window.setTimeout(() => void ask('volume', { level: Math.round(level * 100) }).catch((error) => trouble(error.message)), 60)
    },
    position: () => place && { at: Math.min(place.of, place.at + (place.playing ? (performance.now() - place.asked) / 1000 : 0)), of: place.of },
    // B-Side's DJ has no way to move inside a track.
    async seek() {
      trouble('no_seek')
    }
  }
}
