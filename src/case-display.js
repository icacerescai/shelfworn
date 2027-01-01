/** Where the paper of a spine's side lies across the case, in centimetres of the models (blender/case.py). It is printed on the face that looks out. */
const SIDE_AT = -6.9
/** How far past it the eye has to be, for each centimetre in front: some 9 degrees. Seen more nearly along it, its letters are a line of marks under the front's. */
const GRAZING = 0.15
/**
 * The side is lettered only for an eye that sees it: from behind there is nothing of it, and at a graze it showed as a second lettering. Classic cases,
 * of one disc or of two, show the label once, on the face nearer the viewer: both would print it twice at an angle.
 * @param {boolean} booklet @param {{ x: number, z: number }} eye where the eye is, as the case sees it
 */
export const showSideSpineLabel = (booklet, eye) => SIDE_AT - eye.x > GRAZING * Math.abs(eye.z) && (!booklet || -eye.x > Math.abs(eye.z))
/** @param {boolean} booklet @param {boolean} sideFacing */
export const showFrontSpineLabel = (booklet, sideFacing) => !booklet || !sideFacing
/** The strip of paper of a spine, in centimetres of the models: how wide it is on the front, on the side of a case of one disc and of two, and how tall. */
const STRIP = { front: 1.08, side: 0.89, double: 0.89 + 0.92, tall: 11.84 }
/** What is printed is as wide as the front, and as the side of a case of two: where the strip is narrower its middle is seen. All in widths of the front. */
export const SIDE_SPINE = STRIP.side / STRIP.front
export const DOUBLE_SPINE = STRIP.double / STRIP.front
export const SPINE_TALL = STRIP.tall / STRIP.front
