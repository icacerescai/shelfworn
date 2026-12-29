// The app's own sounds: its opening, and those of what the hand does. One switch and one volume for all of them, as the
// person left them.

/** @typedef {(key: string) => string | null | undefined} Read what was kept */

/** @param {Read} read */
export const effectsOn = (read) => read('touches') !== 'off'
/** How loud, from 0 to 1, whether they are on or not. @param {Read} read */
export const effectsLevel = (read) => Math.max(0, Math.min(1, Number(read('touch-volume') ?? 1) || 0))
