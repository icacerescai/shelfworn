// The scenes the tools draw to see how it moves, as a person would see them: what is on the screen, and for how long each picture
// stays. The same for every tool that measures.

/** The names of the views of a page. @param {import('puppeteer-core').Page} page */
export const viewsOf = (page) => page.$$eval('#views button', (all) => all.map((b) => /** @type {HTMLElement} */ (b).dataset.view ?? ''))

/** The scenes: each view, and these. */
export const MORE = ['open', 'changing', 'across', 'serpent']
/** And, in a collection that has a case of two discs, the lid of that one opened. */
export const DOUBLE = 'open-double'

/**
 * Plays a scene for two and a half seconds. @param {import('puppeteer-core').Page} page @param {string} scene @param {string[]} views
 * @returns {Promise<{ all: number[], level: number, arrived: number, took: number }>} `all`: the milliseconds between the pictures
 */
export function playScene(page, scene, views) {
  return page.evaluate(async (scene, views) => {
    const { cds } = /** @type {any} */ (window)
    const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const from = performance.now()
    const opens = scene === 'open' || scene === 'open-double'
    if (opens) {
      await cds.bringClose(cds.albums[scene === 'open' ? 0 : Math.max(0, cds.albums.findIndex((/** @type {{ discs?: number }} */ a) => a.discs === 2))], { open: 1, opening: true })
      cds.wake()
      await wait(900)
    } else if (scene !== 'changing') {
      cds.still({ view: ['across', 'serpent'].includes(scene) ? 'skewed' : scene, since: 99, scroll: 0, goal: 0 })
      cds.wake()
      await wait(400)
    }
    if (scene === 'serpent') {
      // As if a drum sounded, without any sound.
      Object.assign(cds.now, { playing: true, albumId: cds.rows.album(0).id })
      cds.player.ear = (/** @type {number} */ n) => ({ n, hear: () => Float32Array.from({ length: n }, (_, i) => -8 - i - 30 * ((performance.now() / 500 + i * 0.13) % 1)), over: () => false, stop() {} })
      cds.wakeSnake()
      while (cds.serpent.settled() < 1) await wait(50)
    }
    cds.frames.length = 0
    const end = performance.now() + 2500
    for (let i = 0; performance.now() < end; i++) {
      if (opens) cds.state.chosen.dyaw = 0.8
      else if (scene === 'across') {
        // From one end to the farthest: how long until what is there can be seen.
        if (i === 0) {
          const start = performance.now()
          cds.state.goal += Math.floor(cds.albums.length / 2)
          cds.across = 0
          const look = () => (Math.abs(cds.state.scroll - cds.state.goal) < 0.5 && cds.shown() ? (cds.across = performance.now() - start) : setTimeout(look, 10))
          look()
        }
      } else if (scene === 'changing') cds.show(views[(i >> 2) % views.length])
      else if (scene !== 'serpent') cds.state.goal += 0.12
      cds.wake()
      await wait(80)
    }
    const all = [...cds.frames]
    const arrived = scene === 'across' ? cds.across : 0
    if (opens) cds.leave()
    if (scene === 'serpent') cds.calmSnake()
    await wait(500)
    return { all, level: cds.quality.level(), arrived, took: performance.now() - from }
  }, scene, views)
}
