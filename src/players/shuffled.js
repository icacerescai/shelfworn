// A player that can shuffle and repeat. Shuffled, the songs are of the disc that is put on, or of the whole collection. The
// order is a line the player under it goes along, so back, on, the end of a song and Android's notification follow it
// without knowing. What repeats is the disc or the song: the disc is then the whole line, and the player under goes round it.
import { firstOf, lineUp } from '../shuffle.js'

/** @typedef {import('./direct.js').Song} Song */
/** @typedef {import('./player.js').Player} Player */

const AT_ONCE = 6 // discs whose songs are asked for together
const KEPT = 500 // songs that back goes through

/**
 * @param {(listener: import('./player.js').Listener) => Player} create
 * @param {import('./player.js').Listener} listener
 * @param {{ mode?: import('../shuffle.js').Mode, repeat?: import('../shuffle.js').Repeat, albums: () => string[], random?: () => number }} how `albums`: the ids of the whole collection
 */
export function shuffledPlayer(create, listener, { mode: first = 'off', repeat: kept = 'off', albums, random = Math.random }) {
  let mode = first
  let repeat = kept
  /** What played, the last one last. @type {Song[]} */
  const heard = []
  /** What the round of now has had. @type {Set<string>} */
  const done = new Set()
  /** Every song of the collection that can sound, once it was asked for. @type {Promise<Song[]> | null} */
  let pool = null
  /** The same, once they have all come. @type {Song[] | null} */
  let gathered = null
  /** Whether what is gone along is one disc, until the rest of the collection comes. */
  let short = false
  /** Each order to play, or to shuffle, leaves the ones before behind. */
  let turn = 0
  /** @type {Promise<void> | null} */
  let pending = null

  const player = create({
    ...listener,
    changed(now) {
      const line = player.line?.()
      const song = line?.songs[line.index]
      if (song && song.id === now.trackId) note(song)
      listener.changed(now)
      if (short && !pending) void widen()
    }
  })
  /** Whether this one can: AIMP keeps its own order. */
  const shuffles = Boolean(player.line && player.follow && player.songs)
  const repeats = shuffles && Boolean(player.loop)
  if (repeats && repeat !== 'off') player.loop?.(repeat)

  /** @param {Song} song */
  function note(song) {
    if (mode !== 'off') done.add(song.id)
    if (heard.at(-1)?.id === song.id) return
    if (heard.at(-2)?.id === song.id) return void heard.pop() // back along the way
    heard.push(song)
    if (heard.length > KEPT) heard.shift()
  }

  const asks = (/** @type {string} */ albumId) => player.songs?.(albumId).catch(() => null)
  /** Asked for once more when it fails: a connection that is lost for a moment would leave the disc out of the whole round. @param {string} albumId */
  const playable = async (albumId) => (await asks(albumId) ?? await asks(albumId))?.filter((s) => !s.trouble) ?? []

  async function gather() {
    const ids = albums()
    /** @type {Song[][]} */
    const got = []
    let next = 0
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, ids.length) }, async () => {
      while (next < ids.length) {
        const i = next++
        got[i] = await playable(ids[i])
      }
    }))
    return got.flat()
  }

  function collection() {
    if (pool) return pool
    const mine = pool = gather().then((all) => {
      if (pool !== mine) return all // the collection is another by now
      if (all.length) gathered = all
      else pool = null // nothing came: it is asked for again the next time
      return all
    })
    return mine
  }

  /** The rest of the collection comes after the song that sounds, which began without waiting for it. */
  async function widen() {
    const mine = turn
    const songs = await collection()
    const line = player.line?.()
    const now = line?.songs[line.index]
    if (mine !== turn || !short || !now || !songs.length) return
    short = false
    if (songs.every((s) => done.has(s.id))) done.clear()
    done.add(now.id)
    const next = lineUp(songs, heard, now, done, random)
    player.follow?.(next.songs, next.index)
  }

  /** A disc that repeats is gone round by itself: nothing heard before it, and none of its songs left out. @param {Song[]} songs @param {Song} next */
  const lay = (songs, next) => (repeat === 'disc' ? lineUp(songs, [], next, new Set(), random) : lineUp(songs, heard, next, done, random))

  /** The line for the disc that is put on. @type {import('./player.js').Order} */
  function order(disc, asked) {
    // On a telephone each file is looked at, and in a large collection that takes longer than anyone waits for a song.
    short = mode === 'all' && !gathered
    const songs = (mode === 'all' && gathered) || disc
    // A song that was not named is one the round has not had. Among the whole collection, a disc's round is not over with it.
    const next = asked ?? /** @type {Song} */ (firstOf(disc, mode === 'all' ? new Set(done) : done, random))
    if (!short && songs.every((s) => done.has(s.id))) done.clear()
    return lay(songs, next)
  }

  /** The line for what sounds, laid again for the choice of now. */
  async function relay() {
    const to = mode
    player.cancelFill?.()
    player.queueAll?.(to === 'all')
    done.clear()
    short = false
    const mine = ++turn
    if (pending) await pending.catch(() => {})
    if (mine !== turn) return
    const before = player.line?.()
    const was = before?.songs[before.index]
    if (!was) return void (to === 'all' && shuffles && collection())
    const base = to === 'all' ? await collection() : await playable(was.albumId)
    // What was heard already waits for the rest, unless there is nothing else.
    if (mine === turn && to !== 'off') {
      for (const song of heard) done.add(song.id)
      if (base.every((s) => done.has(s.id))) done.clear()
      done.add(was.id)
    }
    const line = player.line?.()
    const now = line?.songs[line.index]
    if (mine !== turn || !now) return
    if (to === 'off') {
      const disc = now.albumId === was.albumId ? base : await playable(now.albumId)
      const index = disc.findIndex((s) => s.id === now.id)
      if (mine === turn && index >= 0) player.follow?.(disc, index)
      return
    }
    const next = lay(to === 'disc' && now.albumId !== was.albumId ? await playable(now.albumId) : base, now)
    if (mine === turn) player.follow?.(next.songs, next.index)
  }

  /** The choice. What sounds goes on, and what comes after it follows the new one. @param {import('../shuffle.js').Mode} to */
  async function setShuffle(to) {
    if (to === mode) return
    // The whole collection has no disc to come round.
    if (to === 'all' && repeat === 'disc') player.loop?.((repeat = 'off'))
    mode = to
    await relay()
  }

  /** @param {import('../shuffle.js').Repeat} to */
  async function setRepeat(to) {
    if (!repeats || to === repeat) return
    repeat = to
    player.loop?.(to)
    if (to !== 'disc' || mode === 'off') return
    if (mode === 'all') return setShuffle('disc')
    const line = player.line?.()
    const now = line?.songs[line.index]
    if (!line || !now) return
    const disc = await playable(now.albumId)
    // Shuffled from the start of the disc, the line is that disc and no more: it goes round as it is, without a break.
    const alone = line.songs.length === disc.length && disc.every((s) => line.songs.some((o) => o.id === s.id))
    if (!alone && repeat === 'disc') await relay()
  }

  return {
    ...player,
    shuffles,
    shuffle: () => (shuffles ? mode : 'off'),
    /** @type {Player['play']} */
    play(albumId, trackId, _order, at) {
      const mine = ++turn
      short = false
      player.queueAll?.(mode === 'all')
      const inOrder = !shuffles || mode === 'off'
      const playing = Promise.resolve(inOrder && at === undefined ? player.play(albumId, trackId) : player.play(albumId, trackId, inOrder ? undefined : order, at))
      pending = playing
      const over = () => {
        if (pending === playing) pending = null
        if (short && mine === turn) void widen()
      }
      void playing.then(over, over)
      return playing
    },
    setShuffle,
    repeats,
    repeat: () => (repeats ? repeat : 'off'),
    setRepeat,
    /** The collection is not what it was. */
    forget: () => { pool = gathered = null }
  }
}
