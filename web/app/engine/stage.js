// The app's stage, framed by the page.
import { createStage as createAppStage, maskTexture, skinTexture } from '../../../src/stage.js'
import { isLidPage } from '../frame.js'
import { framing } from './framing.js'
import { phone } from './phone.js'
import { making } from './quality.js'

export { maskTexture, skinTexture }

/** Told when there is no stage: the app then stays on its own page and says so, and this one goes on flat. @type {{ lost: (error: unknown) => void }} */
export const without = { lost() {} }
/** Told when the canvas has new buffers. They are empty, and the app may be about to rest: it changes the quality once all is still, without another picture. */
export const renewed = { draw() {} }

/** @type {typeof createAppStage} */
export async function createStage(canvas, how) {
  const stage = await createAppStage(canvas, { ...how, night: '#000000', light: () => phone }).catch((error) => {
    without.lost(error)
    throw error
  })
  const { draw, resize } = stage
  let ready = false

  return Object.assign(stage, {
    /** @type {typeof resize} */
    resize(level) {
      ready = true
      making.level = level
      const done = resize(level)
      setTimeout(() => renewed.draw())
      return done
    },
    /** @type {typeof draw} */
    draw(cases, view, turned) {
      if (!ready) return // asked for before there is anything to draw on
      framing.before(cases)
      // On the lid of a page's case are the page's own words.
      for (const c of /** @type {((typeof cases)[number] & { album?: string })[]} */ (cases)) if (isLidPage(c.album)) c.list = null
      const wide = framing.needs() ?? view.wide
      const { x, y, z } = framing.moved()
      const { zoom } = view
      draw(cases, { ...view, wide, zoom: { z: zoom.z * z, x: zoom.x + x * zoom.z, y: zoom.y + y * zoom.z } }, turned)
      framing.after(cases)
    }
  })
}
