// CUE sheets: where each track begins when a whole disc is one file. Pure: node --test checks it.
import { clip } from './tags.mjs'

const MOST = 999 // files, and tracks of all of them

/**
 * @typedef {{ number: number, title: string, performer: string, start: number }} CueTrack `start` in seconds
 * @typedef {{ title: string, performer: string, year: number | null, files: { name: string, tracks: CueTrack[] }[] }} Sheet
 */

/** @param {string} text @returns {Sheet} */
export function parseCue(text) {
  /** @type {Sheet} */
  const sheet = { title: '', performer: '', year: null, files: [] }
  /** @type {CueTrack | null} */
  let track = null
  let tracks = 0
  for (const line of text.split(/\r\n|\r|\n/)) {
    // Without its spaces first: looking for them at the end as well takes for ever in a line full of them.
    const [, word = '', rest = ''] = /^(\w+)\s+(.*)$/.exec(line.trim()) ?? []
    const value = clip(/^"(.*)"/.exec(rest)?.[1] ?? rest)
    const on = track ?? sheet
    if (word === 'TITLE') on.title = value
    else if (word === 'PERFORMER') on.performer = value
    else if (word === 'REM' && !track) sheet.year ??= Number(/^DATE\D*(\d{4})/.exec(rest)?.[1]) || null
    else if (word === 'FILE') {
      if (sheet.files.length === MOST) break
      sheet.files.push({ name: clip(/^"(.*)"/.exec(rest)?.[1] ?? rest.replace(/\s\w+$/, '')), tracks: [] })
      track = null
    } else if (word === 'TRACK') track = /AUDIO/i.test(rest) ? { number: parseInt(rest, 10) || 0, title: '', performer: '', start: 0 } : null
    else if (word === 'INDEX' && track) {
      const [, which, m, s, f] = /^(\d+)\s+(\d+):(\d+):(\d+)/.exec(rest) ?? []
      if (Number(which) !== 1) continue
      if (++tracks > MOST) break
      track.start = Number(m) * 60 + Number(s) + Number(f) / 75
      sheet.files.at(-1)?.tracks.push(track)
    }
  }
  return sheet
}
