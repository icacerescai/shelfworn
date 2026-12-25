// node web/tools/launch.mjs: draws docs/launch-screenshots/, the page and its 404 as a browser without 3D shows them, on a
// computer and on a telephone. Build web/dist before. It does not touch the graphics card.
import { visit } from './visit.mjs'

const v = await visit({ webgl: false, reduced: true, screen: 'desk' })
try {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    await v.page.setViewport({ width, height, deviceScaleFactor: 1 })
    for (const [path, name] of [['/', ''], ['/nowhere', '-404']]) {
      await v.page.goto(new URL(path, v.page.url()).href, { waitUntil: 'networkidle0' })
      await v.page.evaluate(() => document.fonts.ready)
      await v.page.screenshot({ path: `docs/launch-screenshots/${width}${name}.png` })
    }
  }
} finally {
  await v.close()
}
process.exit()
