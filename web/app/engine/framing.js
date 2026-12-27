// How the page frames what the app draws: how wide a window each thing needs, and where the picture is moved to
// leave room for words.

/** The narrowest window each way of laying them out fits in, its width over its height. @type {Record<string, number>} */
export const NEEDS = { crate: 0.6, shelf: 0.62, floor: 0.72, skewed: 0.8, wave: 0.9, arc: 0.62, pile: 0.62 }

/**
 * Asked with each picture. `needs`: the narrowest window it fits in, or null for the app's own; `moved`: how far,
 * in half pictures, and how many times nearer; `before` is told what is about to be drawn; `after` runs once the
 * camera projection for this picture is in place.
 * @typedef {{ x: number, y: number, z: number }} Moved
 * @typedef {{ needs: () => number | null, moved: () => Moved, before: (cases: any[]) => void, after: (cases: any[]) => void }} Framing
 */
/** @type {Framing} */
export const framing = { needs: () => 0, moved: () => ({ x: 0, y: 0, z: 1 }), before: () => {}, after: () => {} }
