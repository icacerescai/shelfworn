import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { openApp, settled, wait } from './app.mjs'
const tag = process.argv[2] ?? 'after'
await mkdir('shots/covers', { recursive: true })
for (const [place, width, height, mobile] of /** @type {[string,number,number,boolean][]} */ ([['phone', 360, 780, true], ['desktop', 1280, 800, false]])) {
  const app = await openApp({ discs: 4, width, height, mobile, gpu: 'integrated' })
  const { page } = app
  const until = async (/** @type {(s: any) => boolean} */ fn) => {
    for (const end = Date.now() + 30000; Date.now() < end; await wait(80)) { const s = await page.evaluate(() => /** @type {any} */ (window).cds.comics.state()); if (fn(s)) return }
    throw new Error('volume did not settle')
  }
  const shot = (/** @type {string} */ kind) => page.screenshot({ path: /** @type {`${string}.png`} */ (`shots/covers/${tag}-${place}-${kind}.png`) })
  const cover = async (/** @type {'white' | 'dark' | 'real'} */ colour) => page.evaluate(async (colour) => {
    const { CanvasTexture } = await import(/** @type {string} */ ('three'))
    const c = /** @type {any} */ (window).cds
    const makeFront = () => {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 768
      const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'))
      g.fillStyle = colour === 'white' ? '#faf8f2' : '#151d30'; g.fillRect(0, 0, 512, 768)
      g.fillStyle = colour === 'white' ? '#334c67' : '#f5e4ba'; g.font = 'bold 58px sans-serif'; g.textAlign = 'center'; g.fillText('SHELF STUDY', 256, 112)
      g.fillStyle = colour === 'white' ? '#b0cad1' : '#cf866f'; g.fillRect(75, 220, 362, 300)
      g.fillStyle = colour === 'white' ? '#274251' : '#8ea4c0'; g.font = 'bold 34px sans-serif'; g.fillText('A MADE-UP VOLUME', 256, 630)
      return canvas
    }
    const makeSpine = () => {
      const canvas = document.createElement('canvas'); canvas.width = 128; canvas.height = 768
      const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'))
      g.fillStyle = colour === 'white' ? '#faf8f2' : '#151d30'; g.fillRect(0, 0, 128, 768)
      g.fillStyle = colour === 'white' ? '#334c67' : '#f5e4ba'; g.textAlign = 'center'; g.textBaseline = 'middle'
      g.font = 'bold 46px sans-serif'; g.fillText('1', 64, 72)
      g.save(); g.translate(64, 420); g.rotate(Math.PI / 2); g.font = 'bold 40px sans-serif'; g.fillText('SHELF STUDY', 0, 0); g.restore()
      return canvas
    }
    const front = colour === 'real' ? null : makeFront()
    const spine = colour === 'real' ? null : makeSpine()
    for (const p of c.placed()) if (p.book) p.book.group.traverse((/** @type {any} */ o) => {
      const m = o.material
      if (!m?.uniforms?.uVolumeWearMap || !m.uniforms.uMap?.value) return
      const old = m.uniforms.uMap.value
      if (!m.userData.origMap) m.userData.origMap = old
      if (colour === 'real') {
        m.uniforms.uMap.value = m.userData.origMap
        if (old !== m.userData.origMap && old.userData.study) old.dispose()
        return
      }
      const tex = new CanvasTexture(/** @type {HTMLCanvasElement} */ (m.defines?.ROUNDED ? spine : front))
      tex.colorSpace = m.userData.origMap.colorSpace
      tex.anisotropy = m.userData.origMap.anisotropy
      tex.userData.study = true
      m.uniforms.uMap.value = tex
      if (old !== m.userData.origMap && old.userData.study) old.dispose()
    })
    c.wake(); c.render()
  }, colour)
  try {
    await page.waitForFunction(() => /** @type {any} */ (window).cds?.begun && /** @type {any} */ (window).cds.comics?.items.length, { timeout: 60000 })
    await page.evaluate(() => { const c = /** @type {any} */ (window).cds; c.tutorial.skip(); c.showCollection('comics') })
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'comics', { timeout: 20000 })
    await settled(app, 60000); await wait(1200)
    const info = await page.evaluate((mobile) => { const c = /** @type {any} */ (window).cds; c.hold(mobile ? c.levels().length - 1 : 0); c.wear.set(0); c.render(); return c.stage.videoState() }, mobile)
    if (mobile) assert.equal(info.least, true)
    await shot('real-shelf')
    for (const colour of /** @type {const} */ (['white', 'dark'])) { await cover(colour); await wait(300); await shot(`${colour}-shelf`) }
    await cover('real')
    const slot = await page.evaluate(() => { const c = /** @type {any} */ (window).cds; const i = c.rows.row().findIndex((/** @type {any} */ item) => c.comics.rtl(item)); c.state.goal = i; c.wake(); return i })
    assert.ok(slot >= 0); await wait(1500); await settled(app, 60000)
    await page.evaluate((n) => /** @type {any} */ (window).cds.choose(n), slot)
    await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
    const handInfo = await page.evaluate((mobile) => { const c = /** @type {any} */ (window).cds; c.hold(mobile ? c.levels().length - 1 : 0); c.render(); return c.stage.videoState() }, mobile)
    if (mobile) { assert.equal(handInfo.least, true); assert.equal(handInfo.solo, true) }
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.hand({ yaw: -0.45, pitch: 0.08 }))
    await wait(350); await shot('real-turned')
    for (const colour of /** @type {const} */ (['white', 'dark'])) {
      for (const [angle, yaw, pitch] of /** @type {[string,number,number][]} */ ([['front', 0, 0.06], ['turned', -0.55, 0.1], ['spine', -1.2, 0.1], ['pages', 0.72, 0.22]])) {
        await page.evaluate(([yaw, pitch]) => /** @type {any} */ (window).cds.comics.hand({ yaw, pitch }), [yaw, pitch])
        await cover(colour); await wait(400); await shot(`${colour}-${angle}`)
      }
    }
    await cover('real')
    await page.evaluate(() => /** @type {any} */ (window).cds.comics.back()); await until((s) => !s.holds && !s.going)
    // Thin stapled comic study: real thinness with light-catching edge.
    const comicSlot = await page.evaluate(() => { const c = /** @type {any} */ (window).cds; const i = c.rows.row().findIndex((/** @type {any} */ item) => !c.comics.rtl(item)); c.state.goal = i; c.wake(); return i })
    if (comicSlot >= 0) {
      await wait(1200); await settled(app, 60000)
      await page.evaluate((n) => /** @type {any} */ (window).cds.choose(n), comicSlot)
      await until((s) => s.holds === 'hand' && s.out.phase === 'held' && s.out.wears)
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.hand({ yaw: 0.48, pitch: 0.1 }))
      await wait(400); await shot('comic-turned')
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.hand({ yaw: -0.62, pitch: 0.14 }))
      await wait(400); await shot('comic-edge')
      await page.evaluate(() => /** @type {any} */ (window).cds.comics.back()); await until((s) => !s.holds && !s.going)
    }
    await page.evaluate(() => /** @type {any} */ (window).cds.showCollection('music'))
    await page.waitForFunction(() => /** @type {any} */ (window).cds.collection === 'music', { timeout: 15000 }); await wait(1200)
    await page.evaluate(() => /** @type {any} */ (window).cds.choose(0)); await wait(2000); await shot('cd-front')
    console.log(`${tag} ${place}: shelf=${JSON.stringify(info)} hand=${JSON.stringify(handInfo)}`)
  } finally { await app.close() }
}
