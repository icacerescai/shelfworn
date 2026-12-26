// Shelf sounds made from the CC0 book recordings prepared for the reader.
import { piecesOf } from './reader/paper.js'
import { soundOf } from './reader/book.js'
import { ACTIONS } from './feedback.js'

/** @param {{ volume?: { pages?: number | null, text?: boolean } } | null | undefined} thing @param {import('./feedback.js').Name} name @param {number} take */
export function browseAction(thing, name, take) {
  if (!thing?.volume || !['next', 'view', 'order'].includes(name)) return ACTIONS[name]
  const size = soundOf(thing.volume)
  return { ...ACTIONS[name], sound: `shelf-${size}-${name === 'next' ? 'next' : 'view'}-${take % 4}`, rate: 1, from: 0, first: name === 'next' ? 0.20 : 0.34 }
}

/** Decode both sets before the first gesture, in the same context and sample rate as the disc sounds. @param {AudioContext} context */
export async function browseSounds(context) {
  const sets = await Promise.all(['crisp', 'soft'].map(async (size) => {
    const response = await fetch(`/paper/${size}.mp3`)
    if (!response.ok) throw new Error(`shelf sounds: ${response.status}`)
    const audio = await context.decodeAudioData(await response.arrayBuffer())
    const pieces = piecesOf(audio.getChannelData(0), audio.sampleRate, /** @type {'crisp' | 'soft'} */ (size))
    const takes = size === 'soft' ? [...pieces.out, ...pieces.back] : [...pieces.out, ...pieces.back, ...pieces.open, ...pieces.close]
    // Matched to the 400 ms weighted loudness of the disc gesture after its envelope.
    const db = size === 'soft' ? { next: [3.3, 3.3, 3.5, 3.0], view: [4.8, 6.0, 6.6, 5.5] } : { next: [2.1, 5.4, -3.6, 4.3], view: [5.3, 7.8, -0.5, 7.5] }
    return Object.fromEntries(Object.entries(db).flatMap(([kind, gains]) => takes.map(({ data, loudest }, i) => {
      const start = Math.max(0, Math.round((loudest - 0.06) * audio.sampleRate))
      const clip = data.slice(start, start + Math.round(0.4 * audio.sampleRate))
      const fade = Math.round(0.01 * audio.sampleRate)
      const factor = 10 ** (gains[i] / 20)
      for (let n = 0; n < clip.length; n++) clip[n] *= factor * Math.min(1, n / fade)
      return [`shelf-${size}-${kind}-${i}`, { data: clip, gain: 1 }]
    })))
  }))
  return Object.assign({}, ...sets)
}
