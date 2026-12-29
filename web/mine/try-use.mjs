// What a person does once on the shelf: a disc is taken out and played, and one volume of each kind is taken out and read.
/** @param {any} how */
export async function use({ page, app, wait, until, shot, name }) {
  const ev = (/** @type {string} */ what) => app.evaluate(`(async () => { const cds = window.cds; ${what} })()`)
  const click = (/** @type {number} */ x, /** @type {number} */ y) => page.mouse.click(x, y)
  const front = (/** @type {string} */ find) => ev(`cds.tutorial.skip(); cds.state.goal = Math.max(0, cds.rows.row().findIndex(${find})); cds.wake()`)
    .then(() => wait(250)).then(() => until(() => ev('return cds.state.scroll === cds.state.goal && cds.shown()'), 15000, 'the shelf to be still'))
    .then(() => ev('const p = cds.placed()[cds.slots().indexOf(Math.round(cds.state.goal))]; const c = cds.stage.discAt(p); return [(c.x / 2 + 0.5) * innerWidth, (0.5 - c.y / 2) * innerHeight]'))
  const collection = (/** @type {string} */ to) => ev(`cds.showCollection('${to}')`).then(() => until(() => ev(`return cds.collection === '${to}'`), 8000, to))
  console.log(`${name}: folders`, await ev(`const c = new BroadcastChannel('api'), b = new BroadcastChannel('api asks'); return new Promise((done) => { b.onmessage = ({ data }) => done(JSON.stringify(JSON.parse(data.body).folders)); c.postMessage({ ask: 'asks 1', url: '/api/comics', method: 'POST', body: '{}' }) })`))
  await collection('music')
  let at = await front('() => true')
  const from = performance.now()
  await click(at[0], at[1])
  await until(() => ev('return Boolean(cds.state.chosen)'), 10000, 'the disc in the hand')
  await wait(900)
  const middle = await ev('return [innerWidth / 2, innerHeight / 2]')
  await click(middle[0], middle[1])
  await wait(900)
  await until(() => ev('return document.getElementById("play").checkVisibility({ opacityProperty: true, visibilityProperty: true })'), 5000, 'the button to play')
  await app.click('#play')
  const playing = await until(() => ev('const p = cds.player.position(); return cds.now.playing && p && p.at > 0.3 && JSON.stringify({ track: cds.now.trackId, at: p.at, of: p.of })'), 15000, 'music')
  console.log(`${name}: plays`, playing, `${Math.round(performance.now() - from)} ms from the shelf`)
  await wait(1500)
  await shot(page, '4-playing')
  for (let i = 0; i < 4 && await ev('return Boolean(cds.state.chosen)'); i++) { await page.keyboard.press('Escape'); await wait(700) }
  const kinds = JSON.parse(await ev(`const all = cds.comics.items.map((i) => i.volume); return JSON.stringify(all.slice(0, 40).map((v) => ({ id: v.id, title: v.title, series: v.series, kind: v.kind, mode: v.mode ?? v.book ?? '' })))`))
  const seen = new Set()
  for (const v of kinds) {
    const looks = `${v.kind} ${v.mode}`
    if (!process.argv.includes('all') && seen.has(looks)) continue
    seen.add(process.argv.includes('all') ? v.id : looks)
    try {
      await collection(v.kind === 'book' ? 'books' : 'comics')
      at = await front(`(a) => a.volume?.id === '${v.id}'`)
      await click(at[0], at[1])
      await until(() => ev('return cds.comics.state().holds === "hand" && cds.comics.state().out.phase === "held"'), 10000, 'the volume in the hand')
      await wait(200)
      await app.click('#read')
      await until(() => ev('return cds.comics.state().holds === "reading"'), 15000, 'its pages')
      await wait(2000)
      await page.keyboard.press('ArrowRight')
      await wait(900)
      console.log(`${name}: reads ${v.title || v.series} (${looks})`, (await ev('return JSON.stringify(cds.comics.state().reader)'))?.slice(0, 160))
      await shot(page, `4-reads-${seen.size}-${v.kind}${v.mode}`)
    } catch (error) { console.log(`${name}: ${v.title || v.series} (${looks}) NOT READ:`, String(error).slice(0, 160)); await shot(page, `4-not-${seen.size}`) }
    for (let i = 0; i < 4 && await ev('return Boolean(cds.comics.state().holds)'); i++) { await page.keyboard.press('Escape'); await wait(700) }
  }
}
