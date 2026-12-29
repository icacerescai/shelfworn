/** A booklet covers the disc until its lid has opened far enough to see it. @param {boolean} booklet @param {number} open */
export const showDiscGauge = (booklet, open) => !booklet || open > 0.55
/** Classic cases, of one disc or of two, show the label once, on the face nearer the viewer: both would print it twice at an angle. @param {boolean} booklet @param {boolean} sideFacing */
export const showSideSpineLabel = (booklet, sideFacing) => !booklet || sideFacing
/** @param {boolean} booklet @param {boolean} sideFacing */
export const showFrontSpineLabel = (booklet, sideFacing) => !booklet || !sideFacing
/** How deep the case of two discs is, for one of a single disc: the paper of its spine is as much wider. */
export const DOUBLE_SPINE = (0.89 + 0.92) / 0.89
/** A spine's paper is this many times as tall as one of a single disc is wide. */
export const SPINE_TALL = 10.5
