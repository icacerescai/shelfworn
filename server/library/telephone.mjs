// What a telephone sets apart in folders of its own and is neither music nor a comic: its sounds and its photos.
import { basename, dirname } from 'node:path'
import { isIn, pathKey } from './model.mjs'

/** Where a telephone keeps sounds that are not music: Android's ringtones, WhatsApp's voice notes, and what the recorders of Samsung, Xiaomi, Realme and OnePlus make. */
const SOUNDS = /^(ringtones|whatsapp.* voice notes|voice recorder|sound_recorder|(call|standard|interview|meeting) recordings)$/i
/** Android's own too, but a disc can be called so: only right in Music, or beside a folder that no disc has. */
const ALERTS = /^(notifications|alarms)$/i
/** And this one only beside it: people keep music of their own in one. */
const RECORDINGS = /^recordings$/i
const TELEPHONE = /^(ringtones|dcim)$/i
const MUSIC = /^music$/i

/**
 * What a folder has, without the sounds of a telephone that are not music. In doubt they stay, and how long one lasts is never
 * asked: a short song is a song. Whoever chose one of those folders, or one inside it, asked for what it has.
 * @template {{ name: string }} T @param {T[]} inside @param {string} dir @param {string} root the folder chosen @returns {T[]}
 */
export function withoutSounds(inside, dir, root) {
  if (root.split(/[\\/]/).some((name) => [SOUNDS, ALERTS, RECORDINGS].some((which) => which.test(name)))) return inside
  const inMusic = MUSIC.test(basename(dir))
  // With this file an app hides a folder, and all in it, from what plays music. Android does not heed one in Music, and on a PC it means nothing.
  if (process.platform === 'android' && dir !== root && !inMusic && inside.some(({ name }) => name === '.nomedia')) return []
  const telephone = inside.some(({ name }) => TELEPHONE.test(name))
  return inside.filter(({ name }) => !(SOUNDS.test(name) || ((inMusic || telephone) && ALERTS.test(name)) || (telephone && RECORDINGS.test(name))))
}

/** Where a telephone keeps photos, in a path as `pathKey` gives it: Android's camera and screenshots, and what Instagram, Telegram and WhatsApp save, with all that is inside. */
const PHOTOS = /\\(dcim|screenshots|pictures\\(instagram|telegram)|telegram (images|documents|files|stories)|whatsapp[^\\]*\\media|whatsapp [^\\]*(images|stickers|animated gifs))\\/

/**
 * Says which pictures are a telephone's own photos, and so no pages of a comic. In doubt they are pages: a folder that somebody
 * made in Pictures is theirs, and .nomedia says nothing, since many keep comics in a folder with one.
 * @param {{ path: string }[]} files all that was found @param {string[]} chosen the folders asked for: one of those of photos, or one inside it, has what it has
 */
export function photosIn(files, chosen) {
  const keys = chosen.map(pathKey)
  const asked = keys.filter((key) => PHOTOS.test(`${key}\\`))
  // What is loose in Pictures, where DCIM beside it says that it is a telephone's.
  const loose = new Set(files.flatMap(({ path }) => {
    const beside = /^(.*\\)dcim\\/.exec(pathKey(path))
    return beside ? [`${beside[1]}pictures`] : []
  }))
  return (/** @type {{ path: string }} */ { path }) => {
    const dir = pathKey(dirname(path))
    return (PHOTOS.test(`${dir}\\`) && !asked.some((key) => isIn(dir, key))) || (loose.has(dir) && !keys.includes(dir))
  }
}
