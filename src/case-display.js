/** A booklet covers the disc until its lid has opened far enough to see it. @param {boolean} booklet @param {number} open */
export const showDiscGauge = (booklet, open) => !booklet || open > 0.55
/** Classic cases, of one disc or of two, show the label once, on the face nearer the viewer: both would print it twice at an angle. @param {boolean} booklet @param {boolean} sideFacing */
export const showSideSpineLabel = (booklet, sideFacing) => !booklet || sideFacing
/** @param {boolean} booklet @param {boolean} sideFacing */
export const showFrontSpineLabel = (booklet, sideFacing) => !booklet || !sideFacing
/** The strip of paper of a spine, in centimetres of the models: how wide it is on the front, on the side of a case of one disc and of two, and how tall. */
const STRIP = { front: 1.08, side: 0.89, double: 0.89 + 0.92, tall: 11.84 }
/** What is printed is as wide as the front, and as the side of a case of two: where the strip is narrower its middle is seen. All in widths of the front. */
export const SIDE_SPINE = STRIP.side / STRIP.front
export const DOUBLE_SPINE = STRIP.double / STRIP.front
export const SPINE_TALL = STRIP.tall / STRIP.front
