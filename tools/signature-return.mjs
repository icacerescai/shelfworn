// Android ends the page of an app that is behind, when it needs the memory. Whoever comes back then is not starting the app:
// the signature covers the opening as ever, and makes no sound. A start of the person's own sounds. On a made-up telephone,
// and nothing of it is heard here.
//
//   node tools/signature-return.mjs
import assert from 'node:assert/strict'
import { openPhone } from './made-phone.mjs'

const { page, phone, port, wrong, close } = await openPhone({ discs: 2 })

/** The app is opened. @param {boolean} returned whether Android ended the last page */
async function opens(returned) {
  phone.returned = returned
  await page.reload()
  await page.waitForFunction(() => performance.getEntriesByName('signature').length && !document.getElementById('signature'), { timeout: 60000 })
  const { sounds, pictures } = await page.evaluate(() => ({ sounds: Number(/** @type {any} */ (window).sounds), pictures: /** @type {PerformanceMark} */ (performance.getEntriesByName('signature')[0]).detail.pictures }))
  console.log(`${returned ? 'back, after Android ended it' : 'opened by the person'}: ${pictures} pictures, ${sounds} sounds`)
  assert.ok(pictures > 0, 'the signature was not drawn')
  return sounds
}

try {
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector('#done:enabled')
  await page.tap('#done')
  await page.waitForFunction('window.cds?.begun && cds.shown()', { timeout: 60000 })
  await page.evaluateOnNewDocument(() => {
    sessionStorage.removeItem('signed')
    const w = /** @type {any} */ (window)
    w.sounds = 0
    const { start } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (/** @type {[number?, number?, number?]} */ ...args) {
      w.sounds++
      return start.apply(this, args)
    }
  })
  assert.equal(await opens(false), 1, 'the person opens the app and it does not sound')
  assert.equal(await opens(true), 0, 'the person comes back and the app sounds')
  assert.equal(await opens(false), 1, 'opened again by the person, it does not sound')
  assert.deepEqual(wrong, [])
  console.log('ok: back after Android ended the page it makes no sound, and opened by the person it does')
} finally {
  await close()
}
process.exit()
