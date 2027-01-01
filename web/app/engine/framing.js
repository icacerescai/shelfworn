// How the page frames what is its own of what the app draws: where the picture is moved to leave room for words. The
// collection is the app's to frame.

/**
 * Asked with each picture. `moved`: how far, in half pictures, and how many times nearer; `before` is told what is
 * about to be drawn; `after` runs once the camera projection for this picture is in place.
 * @typedef {{ x: number, y: number, z: number }} Moved
 * @typedef {{ moved: () => Moved, before: (cases: any[]) => void, after: (cases: any[]) => void }} Framing
 */
/** @type {Framing} */
export const framing = { moved: () => ({ x: 0, y: 0, z: 1 }), before: () => {}, after: () => {} }
