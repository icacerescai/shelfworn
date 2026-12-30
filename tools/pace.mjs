// Records the pace of real frames while a person browses, and where the slow ones fall.
//
//   node tools/pace.mjs [--size 1536x864] [--scale 1.25] [--n 20]
import { parseArgs } from 'node:util'
import { openPage } from './browser.mjs'

const { values } = parseArgs({ options: { size: { type: 'string', default: '1536x864' }, scale: { type: 'string', default: '1.25' }, n: { type: 'string', default: '20' } } })
const [width, height] = values.size.split('x').map(Number)
const { page, close } = await openPage({ width, height, gpu: true, scale: Number(values.scale), query: `n=${values.n}` })
try {
  const rows = await page.evaluate(async () => {
    const { cds } = /** @type {any} */ (window)
    const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))
    cds.freeze(false)
    while (!cds.ready()) await wait(30)
    await wait(1800)
    /** @type {string[]} */
    const rows = []
    const watch = async (/** @type {string} */ name, /** @type {() => void} */ act, /** @type {number} */ ms) => {
      cds.frames.length = 0
      act()
      await wait(ms)
      const f = [...cds.frames]
      const sorted = [...f].sort((a, b) => a - b)
      const slow = f.flatMap((v, i) => (v > 25 ? [`#${i}:${v.toFixed(0)}`] : []))
      rows.push(`${name.padEnd(14)} ${String(f.length).padStart(4)} frames, median ${sorted[f.length >> 1]?.toFixed(1)} ms, over 25 ms: ${slow.join(' ') || 'none'}`)
    }
    for (const v of ['wave', 'shelf', 'skewed', 'shelf', 'wave']) await watch(`to ${v}`, () => cds.show(v), 1400)
    await watch('scroll 12', () => ((cds.state.goal += 12), cds.wake()), 1800)
    await watch('choose', () => cds.choose(cds.state.goal), 1600)
    await watch('open the lid', () => cds.toggleLid(), 1200)
    await watch('back', () => cds.leave(), 1600)
    return rows
  })
  console.log(rows.join('\n'))
} finally {
  await close()
}
process.exit()
