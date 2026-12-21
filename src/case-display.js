/** A booklet covers the disc until its lid has opened far enough to see it. @param {boolean} booklet @param {number} open */
export const showDiscGauge = (booklet, open) => !booklet || open > 0.55
/** Classic cases, of one disc or of two, show the label once, on the face nearer the viewer: both would print it twice at an angle. @param {boolean} booklet @param {boolean} sideFacing */
export const showSideSpineLabel = (booklet, sideFacing) => !booklet || sideFacing
/** @param {boolean} booklet @param {boolean} sideFacing */
export const showFrontSpineLabel = (booklet, sideFacing) => !booklet || !sideFacing
