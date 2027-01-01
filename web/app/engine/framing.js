// How the page frames what is its own of what the app draws: how wide a window the entrance's pile needs, and where
// the picture is moved to leave room for words. The collection is the app's to frame.

/** The narrowest window the pile fits in, its width over its height. */
export const PILE_NEEDS = 0.62

/**
 * Asked with each picture. `needs`: the narrowest window it fits in, told the app's own, or null for that; `moved`: how far,
 * in half pictures, and how many times nearer; `before` is told what is about to be drawn; `after` runs once the
 * camera projection for this picture is in place.
 * @typedef {{ x: number, y: number, z: number }} Moved
 * @typedef {{ needs: (own: number) => number | null, moved: () => Moved, before: (cases: any[]) => void, after: (cases: any[]) => void }} Framing
 */
/** @type {Framing} */
export const framing = { needs: () => 0, moved: () => ({ x: 0, y: 0, z: 1 }), before: () => {}, after: () => {} }
