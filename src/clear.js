// A case that is turned by hand must not go down behind the buttons under it. Pure: node --test checks it.

/** Pixels of air a case keeps above the buttons. */
export const AIR = 6

/**
 * Whether a pose may stay: its lowest point is above the buttons, or at least no lower than it was, so that a case which
 * is already down there (a small window) can still be turned back up and is never held in place.
 * @param {{ low: number, was: number | null, top: number }} pose `low`: where its lowest point is now, in pixels from the top; `was`: where it was in the pose before, null if none; `top`: where the buttons begin
 */
export const mayStay = ({ low, was, top }) => low <= top - AIR || (was !== null && low <= was + 0.5)
