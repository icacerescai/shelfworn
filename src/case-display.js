/** A booklet covers the disc until its lid has opened far enough to see it. @param {boolean} booklet @param {number} open */
export const showDiscGauge = (booklet, open) => !booklet || open > 0.55
/** One-disc classic cases show the label once, on the face nearer the viewer. @param {boolean} booklet @param {boolean} double @param {boolean} sideFacing */
export const showSideSpineLabel = (booklet, double, sideFacing) => !booklet || double || sideFacing
/** @param {boolean} booklet @param {boolean} double @param {boolean} sideFacing */
export const showFrontSpineLabel = (booklet, double, sideFacing) => !booklet || double || !sideFacing
