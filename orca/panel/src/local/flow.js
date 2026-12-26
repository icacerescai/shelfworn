// SPDX-License-Identifier: GPL-3.0-or-later
// Pure browse/switch/sort/open/select/disc/play/seek state for Shelfworn Local.
// Imports discsOf(), discOfTrack(), firstOfDisc(), albumAt(), ordered(),
// ORDERS, listLayout(), rowAt() and rowAtTouch() directly from src/.

import { discOfTrack, discsOf, firstOfDisc } from '../../../../src/discs.js'
import { albumAt } from '../../../../src/layouts.js'
import { orderFor, ordered, ORDERS } from '../../../../src/order.js'
import { listLayout, rowAt, rowAtTouch } from '../../../../src/tracklist.js'

const DEFAULT_CONFIG = Object.freeze({
  mode: 'unconfigured',
  status: 'unconfigured',
  folderPath: null,
  folderLabel: null,
  albumCount: 0,
  truncated: false,
  error: null
})

/** @param {any} config @param {boolean} configured @param {number} albumCount */
function noticeForLibrary(config, configured, albumCount) {
  if (config?.mode === 'folder') {
    if (config.status === 'missing') {
      return 'Configured library folder is missing. Choose another folder or reset to the bundled sample.'
    }
    if (config.status === 'not_directory') {
      return 'Configured path is not a folder. Choose a folder or reset to the bundled sample.'
    }
    if (config.status === 'unreadable') {
      return 'Configured library folder cannot be read. Choose another folder or reset to the bundled sample.'
    }
    if (config.status === 'empty' || albumCount === 0) {
      return 'No playable albums found in this folder. Choose another folder or reset to the bundled sample.'
    }
    if (config.truncated) {
      return `Showing first ${albumCount} of ${config.albumCount} albums.`
    }
    return ''
  }
  if (!configured) return 'Choose a local music folder to browse your collection.'
  if (albumCount === 0) return 'No playable albums found.'
  return ''
}

/** @param {any[]} discs @param {number} trackCount */
function discCountsOf(discs, trackCount) {
  return discs.length > 1 ? discs.map((d) => d.count) : [trackCount]
}

/**
 * @param {{
 *   bridge: {
 *     library: Function,
 *     tracks: Function,
 *     config?: Function,
 *     setFolder?: Function,
 *     pickFolder?: Function,
 *     resetFolder?: Function
 *   },
 *   player: { play: Function, pause: Function, resume: Function, skip: Function, stop?: Function, seek?: Function, position?: Function },
 *   onChange?: (snapshot: any) => void
 * }} options
 */
export function createLocalFlow({ bridge, player, onChange = () => {} }) {
  /** @type {any} */
  let config = { ...DEFAULT_CONFIG }
  /** @type {any[]} */
  let rawAlbums = []
  /** @type {any[]} */
  let albums = []
  let order = ORDERS[0]
  let albumIndex = -1
  /** @type {any} */
  let album = null
  /** @type {any[]} */
  let tracks = []
  /** @type {any[]} */
  let discs = []
  let activeDiscIndex = 0
  let layout = listLayout(0, [0])
  let opened = false
  let selectedIndex = -1
  let notice = ''
  let loaded = false
  /** @type {number[] | null} */
  let lengths = null
  let selectionToken = 0
  /** @type {{ playing: boolean, albumId: string | null, trackId: string | null }} */
  let nowState = { playing: false, albumId: null, trackId: null }

  function snapshot() {
    return {
      loaded,
      config,
      order,
      albums,
      albumIndex,
      album,
      tracks,
      discs,
      activeDiscIndex,
      activeDisc: discs[activeDiscIndex] ?? null,
      layout,
      opened,
      selectedIndex,
      notice,
      playing: Boolean(nowState.playing),
      playingAlbumId: nowState.albumId,
      playingTrackId: nowState.trackId
    }
  }

  const changed = () => onChange(snapshot())

  /** @param {number} index */
  function syncDiscToIndex(index) {
    if (!tracks.length || index < 0 || index >= tracks.length) {
      activeDiscIndex = 0
      return
    }
    const found = discOfTrack(tracks, tracks[index].id)
    if (found >= 0) activeDiscIndex = found
  }

  async function stopPlayback() {
    if (!nowState.playing && nowState.albumId === null) return
    if (typeof player.stop === 'function') {
      await player.stop()
    } else if (nowState.playing) {
      await player.pause()
    }
    nowState = { playing: false, albumId: null, trackId: null }
  }

  /** @param {{ preferredAlbumId?: string | null }} [options] */
  async function browse({ preferredAlbumId = null } = {}) {
    const token = ++selectionToken
    const [cfg, library] = await Promise.all([
      typeof bridge.config === 'function' ? bridge.config().catch(() => null) : Promise.resolve(null),
      bridge.library()
    ])
    if (token !== selectionToken) return snapshot()

    config = cfg ?? {
      mode: library.configured ? 'sample' : 'unconfigured',
      status: library.configured ? (library.albums.length ? 'ready' : 'empty') : 'unconfigured',
      folderPath: null,
      folderLabel: library.configured ? 'Bundled sample' : null,
      albumCount: library.albums.length,
      truncated: false,
      error: null
    }

    rawAlbums = library.albums
    albums = ordered(rawAlbums, order)
    const preferred = preferredAlbumId ? albums.findIndex((entry) => entry.id === preferredAlbumId) : -1
    albumIndex = preferred >= 0 ? preferred : (albums.length ? 0 : -1)
    album = albumIndex >= 0 ? albums[albumIndex] : null

    if (album) {
      const nextTracks = await bridge.tracks(album.id)
      if (token !== selectionToken) return snapshot()
      tracks = nextTracks
      discs = discsOf(tracks)
      activeDiscIndex = 0
      layout = listLayout(tracks.length, discCountsOf(discs, tracks.length))
      lengths = null
      selectedIndex = tracks.length ? 0 : -1
    } else {
      tracks = []
      discs = []
      activeDiscIndex = 0
      layout = listLayout(0, [0])
      lengths = null
      selectedIndex = -1
    }

    loaded = true
    opened = false
    notice = noticeForLibrary(config, library.configured, albums.length)
    changed()
    return snapshot()
  }

  /** @param {string} nextOrder */
  function setOrder(nextOrder) {
    const resolved = orderFor(nextOrder)
    if (resolved === order) return order
    const keepId = album?.id ?? null
    order = resolved
    albums = ordered(rawAlbums, order)
    if (keepId) {
      const idx = albums.findIndex((entry) => entry.id === keepId)
      if (idx >= 0) {
        albumIndex = idx
        album = albums[idx]
      }
    }
    changed()
    return order
  }

  function cycleOrder() {
    const idx = ORDERS.indexOf(order)
    return setOrder(ORDERS[(idx + 1) % ORDERS.length])
  }

  /** @param {string} albumId @param {{ open?: boolean }} [options] */
  async function selectAlbum(albumId, { open = false } = {}) {
    const nextIndex = albums.findIndex((entry) => entry.id === albumId)
    if (nextIndex < 0) return null
    const nextAlbum = albums[nextIndex]

    if (album?.id === nextAlbum.id) {
      if (open && !opened) openCase()
      return snapshot()
    }

    const token = ++selectionToken
    await stopPlayback()
    if (token !== selectionToken) return snapshot()

    const nextTracks = await bridge.tracks(nextAlbum.id)
    if (token !== selectionToken) return snapshot()

    albumIndex = nextIndex
    album = nextAlbum
    tracks = nextTracks
    discs = discsOf(tracks)
    activeDiscIndex = 0
    layout = listLayout(tracks.length, discCountsOf(discs, tracks.length))
    lengths = null
    selectedIndex = tracks.length ? 0 : -1
    opened = Boolean(open && tracks.length > 0)
    notice = ''
    changed()
    return snapshot()
  }

  /** @param {number} delta @param {{ open?: boolean }} [options] */
  async function stepAlbum(delta, { open = opened } = {}) {
    if (albums.length <= 1) return null
    const from = albumIndex >= 0 ? albumIndex : 0
    const nextIndex = albumAt(from + delta, albums.length)
    return selectAlbum(albums[nextIndex].id, { open })
  }

  /** @param {number} index @param {{ open?: boolean }} [options] */
  async function jumpAlbum(index, { open = opened } = {}) {
    if (!albums.length) return null
    const clamped = Math.max(0, Math.min(albums.length - 1, index))
    return selectAlbum(albums[clamped].id, { open })
  }

  /** @param {number} discIndex */
  function selectDisc(discIndex) {
    if (!Number.isSafeInteger(discIndex) || discIndex < 0 || discIndex >= discs.length) return activeDiscIndex
    activeDiscIndex = discIndex
    selectedIndex = discs[discIndex].from
    notice = ''
    changed()
    return activeDiscIndex
  }

  /** @param {string} path */
  async function setFolder(path) {
    if (typeof bridge.setFolder !== 'function') throw Object.assign(new Error('storage_unavailable'), { code: 'unavailable' })
    await bridge.setFolder(path)
    await stopPlayback()
    return browse()
  }

  async function pickFolder() {
    if (typeof bridge.pickFolder !== 'function') throw Object.assign(new Error('storage_unavailable'), { code: 'unavailable' })
    const result = await bridge.pickFolder()
    if (result.cancelled) return { cancelled: true, snapshot: snapshot() }
    await stopPlayback()
    return { cancelled: false, snapshot: await browse() }
  }

  async function resetFolder() {
    if (typeof bridge.resetFolder !== 'function') throw Object.assign(new Error('storage_unavailable'), { code: 'unavailable' })
    await bridge.resetFolder()
    await stopPlayback()
    return browse()
  }

  function openCase() {
    if (!album || !tracks.length) return
    opened = true
    if (selectedIndex < 0) selectedIndex = 0
    syncDiscToIndex(selectedIndex)
    notice = ''
    changed()
  }

  function closeCase() {
    opened = false
    changed()
  }

  function toggleCase() {
    if (opened) closeCase()
    else openCase()
  }

  /** @param {{ x: number, y: number } | null | undefined} at @param {boolean} [touch] */
  function rowAtPoint(at, touch = false) {
    if (!at || !tracks.length) return -1
    if (touch) return rowAtTouch(layout, at)
    const reach = lengths ?? layout.rows.map((row) => row.width)
    return rowAt(layout, reach, at)
  }

  /** @param {{ x: number, y: number } | null | undefined} at @param {boolean} [touch] */
  function selectRow(at, touch = false) {
    if (!opened || !tracks.length || !at) return -1
    const index = rowAtPoint(at, touch)
    if (index >= 0 && index < tracks.length) {
      selectedIndex = index
      syncDiscToIndex(index)
      notice = ''
      changed()
    }
    return index
  }

  /** @param {number[] | null | undefined} next */
  function setListLengths(next) {
    lengths = Array.isArray(next) ? next : null
  }

  /** @param {string | null | undefined} trackId */
  const rowOfTrack = (trackId) => tracks.findIndex((track) => track.id === trackId)

  /** @param {number} delta */
  function stepSelection(delta) {
    if (!tracks.length) return selectedIndex
    const next = Math.max(0, Math.min(tracks.length - 1, selectedIndex + delta))
    if (next !== selectedIndex) {
      selectedIndex = next
      syncDiscToIndex(next)
      notice = ''
      changed()
    }
    return selectedIndex
  }

  async function playSelected() {
    if (!album || !opened || selectedIndex < 0) return false
    const track = tracks[selectedIndex]
    if (!track) return false
    if (track.trouble) {
      notice = `${track.title} cannot sound (${track.trouble}).`
      changed()
      return false
    }
    syncDiscToIndex(selectedIndex)
    notice = ''
    await player.play(album.id, track.id)
    return true
  }

  /** @param {number} index */
  async function playIndex(index) {
    if (!opened || index < 0 || index >= tracks.length) return false
    selectedIndex = index
    syncDiscToIndex(index)
    changed()
    return playSelected()
  }

  /** Play or resume a clicked disc face when stopped or paused (matching OG Shelfworn). @param {number} [discIndex] */
  async function playDisc(discIndex = activeDiscIndex) {
    if (!album || !opened || !tracks.length) return false
    const safeDisc = Math.max(0, Math.min(Math.max(0, discs.length - 1), discIndex))
    if (nowState.albumId === album.id && !nowState.playing && nowState.trackId) {
      const pausedDisc = discOfTrack(tracks, nowState.trackId)
      if (pausedDisc === safeDisc) {
        await player.resume()
        return true
      }
    }
    const first = firstOfDisc(tracks, safeDisc)
    if (!first) return false
    const idx = rowOfTrack(first.id)
    return playIndex(idx >= 0 ? idx : 0)
  }

  async function playOrPause() {
    if (!album || !opened || selectedIndex < 0) return
    const track = tracks[selectedIndex]
    if (nowState.playing) {
      await player.pause()
    } else if (nowState.albumId === album.id && nowState.trackId === track?.id) {
      await player.resume()
    } else {
      await playSelected()
    }
  }

  /** @param {number} seconds */
  async function seekTo(seconds) {
    if (typeof player.seek !== 'function') return false
    const pos = typeof player.position === 'function' ? player.position() : null
    if (!pos || !(pos.of > 0)) return false
    const clamped = Math.max(0, Math.min(pos.of, seconds))
    await player.seek(clamped)
    return true
  }

  /** @param {number} deltaSeconds */
  async function seekBy(deltaSeconds) {
    const pos = typeof player.position === 'function' ? player.position() : null
    if (!pos || !(pos.of > 0)) return false
    return seekTo(pos.at + deltaSeconds)
  }

  const pause = () => player.pause()
  const resume = () => player.resume()
  /** @param {number} by */
  const skip = (by) => player.skip(by)

  /** @param {{ playing?: boolean, albumId?: string | null, trackId?: string | null } | null | undefined} now */
  function onPlayerChanged(now) {
    nowState = {
      playing: Boolean(now?.playing),
      albumId: now?.albumId ?? null,
      trackId: now?.trackId ?? null
    }
    if (nowState.albumId && album && nowState.albumId === album.id && nowState.trackId) {
      const playingDisc = discOfTrack(tracks, nowState.trackId)
      if (playingDisc >= 0) activeDiscIndex = playingDisc
    }
    changed()
  }

  /** @param {unknown} text */
  function setNotice(text) {
    notice = String(text ?? '')
    changed()
  }

  const listTitles = () => tracks.map((track) => track.title)
  const quietIndexes = () => tracks.flatMap((track, index) => (track.trouble ? [index] : []))
  const discCounts = () => discCountsOf(discs, tracks.length)
  const activeDiscPart = () => (
    discs.length > 1 && discs[activeDiscIndex]
      ? { number: discs[activeDiscIndex].number, tracks: discs[activeDiscIndex].count }
      : undefined
  )
  const artAlbum = () => album && ({
    id: album.id,
    title: album.title,
    artist: album.artist,
    year: album.year,
    tracks: tracks.length,
    discs: Math.max(1, discs.length),
    ...(discs.length > 1 ? { discTracks: discs.map((d) => d.count) } : {}),
    hasCover: album.hasCover
  })

  return {
    browse, setOrder, cycleOrder, selectAlbum, stepAlbum, jumpAlbum, selectDisc,
    setFolder, pickFolder, resetFolder,
    openCase, closeCase, toggleCase, rowAtPoint, selectRow, setListLengths, rowOfTrack, stepSelection,
    playSelected, playIndex, playDisc, playOrPause, pause, resume, skip, seekTo, seekBy,
    onPlayerChanged, setNotice, snapshot, listTitles, quietIndexes, discCounts, activeDiscPart, artAlbum
  }
}
