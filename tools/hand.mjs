// A hand for the tools that turn the disc: where to put it, on the disc and beside it, as the page itself sees them.
/** @typedef {{ x: number, y: number }} Point */

/**
 * Points round the disc in front, one full turn clockwise from the top and back to it, and one on its case where there is no disc.
 * @param {{ evaluate: (what: any, ...args: any[]) => Promise<any> }} page @param {number} [steps]
 * @returns {Promise<{ round: Point[], beside: Point }>}
 */
export async function aroundDisc(page, steps = 24) {
  const found = await page.evaluate((/** @type {number} */ steps) => {
    const { cds } = /** @type {any} */ (window)
    const placed = cds.placed()
    /** @type {{ x: number, y: number, off: number }[]} */
    const round = Array.from({ length: steps }, () => ({ x: 0, y: 0, off: Infinity }))
    let beside = null
    for (let y = 2; y < innerHeight; y += 3) for (let x = 2; x < innerWidth; x += 3) {
      const at = cds.stage.roundDisc(placed[0], x, y, 0)
      if (at && at.radius < 1) {
        const k = Math.round(at.turn * steps) % steps
        const apart = Math.abs(at.turn * steps - k)
        const off = Math.min(apart, steps - apart) + Math.abs(at.radius - 0.7) * 6
        if (off < round[k].off) round[k] = { x, y, off }
        // Not by the edges: from there Android takes the finger for its own Back.
      } else if (at && at.radius > 1.12 && !beside && x > 56 && x < innerWidth - 56 && cds.stage.pick(placed, x, y) >= 0 && !cds.stage.onList(placed[0], x, y)) beside = { x, y }
    }
    return { round, beside }
  }, steps)
  if (!found.beside || found.round.some((/** @type {{ off: number }} */ p) => p.off > 0.6)) throw new Error(`there is no disc to turn: ${JSON.stringify(found)}`)
  return { round: [...found.round, found.round[0]], beside: found.beside }
}
/** How the music and the case are at this moment. @param {{ evaluate: (what: any) => Promise<any> }} page @returns {Promise<{ at: number, tapeAt?: number, rate: number, scratching: boolean, spin: number, yaw: number, zoom: number }>} */
export const discNow = (page) => page.evaluate(() => {
  const { cds } = /** @type {any} */ (window)
  const { at, tapeAt, rate, scratching } = cds.player.position()
  return { at, tapeAt, rate, scratching, spin: cds.discOf(cds.now.albumId).spin, yaw: cds.state.chosen.yaw, zoom: cds.zoom.toZ }
})
