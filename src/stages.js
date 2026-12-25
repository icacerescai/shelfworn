// How long each stage of a start takes, said in the log. Only a build made to be measured has it: `STAGES=1 node
// android/web/build.mjs`, or `-Pstages` for the APK. In any other, and on the PC, it is taken out or does nothing.

export const measured = typeof SHELFWORN_STAGES !== 'undefined' && SHELFWORN_STAGES

/** Milliseconds since the page started, to the whole one. */
const now = () => Math.round(performance.now())
/** @type {{ at: Record<string, number>, prints: Record<string, unknown>[] }} */
const told = { at: {}, prints: [] }
if (measured) Object.assign(globalThis, { stages: told })

/** The first time something is so. @param {string} what */
export function stage(what) {
  if (!measured || told.at[what] !== undefined) return
  told.at[what] = now()
  console.info(`stages ${what} ${told.at[what]}`)
}
/** What one print took, from being asked for to being on the card. @param {Record<string, unknown>} took */
export function printed(took) {
  if (!measured) return
  told.prints.push(took)
  console.info(`stages print ${JSON.stringify(took)}`)
}
/** Times the parts of a work, one after another. */
export function laps() {
  let last = performance.now()
  /** @type {Record<string, number>} */
  const took = {}
  return {
    took,
    /** What went by since the last one was for this. @param {string} what */
    lap(what) {
      if (!measured) return
      took[what] = Math.round((took[what] ?? 0) + performance.now() - last)
      last = performance.now()
    }
  }
}
export { now as sinceStart }
