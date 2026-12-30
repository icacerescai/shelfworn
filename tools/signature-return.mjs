// Android ends the page of an app that is behind, when it needs the memory. Whoever comes back then is not starting the app:
// the signature covers the opening as ever, and makes no sound. A start of the person's own sounds. On a made-up telephone,
// and nothing of it is heard here. The same when the telephone is so slow that the page draws the signature itself.
//
//   node tools/signature-return.mjs
import assert from 'node:assert/strict'
import { openPhone } from './made-phone.mjs'
import { SEE } from './folders.mjs'

const { page, phone, port, wrong, close } = await openPhone({ discs: 2 })

/** The app is opened. @param {boolean} returned whether Android ended the last page @param {boolean} [slow] whether the worker that draws it is late */
async function opens(returned, slow = false) {
  phone.returned = returned
  await page.evaluate((slow) => sessionStorage.setItem('slow', slow ? '1' : ''), slow)
  await page.reload()
  await page.waitForFunction(() => performance.getEntriesByName('signature').length && !document.getElementById('signature'), { timeout: 60000 }).catch(async (error) => {
    const how = await page.evaluate(() => ({ cover: Boolean(document.getElementById('signature')), shelf: Boolean(/** @type {any} */ (window).cds?.begun), noted: performance.getEntriesByType('mark').map(({ name, startTime }) => `${name} ${Math.round(startTime)}`) }))
    throw new Error(`the opening did not end, or was not noted: ${JSON.stringify(how)}`, { cause: error })
  })
  const { sounds, pictures } = await page.evaluate(() => ({ sounds: Number(/** @type {any} */ (window).sounds), pictures: /** @type {PerformanceMark} */ (performance.getEntriesByName('signature')[0]).detail.pictures }))
  if (slow) assert.equal(pictures, null, 'the worker was late and the page did not draw it')
  console.log(`${returned ? 'back, after Android ended it' : 'opened by the person'}: ${pictures === null ? 'drawn by the page' : `${pictures} pictures`}, ${sounds} sounds`)
  assert.ok(pictures === null || pictures > 0, 'the signature was not drawn')
  return sounds
}

try {
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]) // GitHub's machines ask for less, and then it neither moves nor sounds
  await page.goto(`http://127.0.0.1:${port}/`)
  await page.waitForSelector('#music[open]')
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
  await page.waitForFunction('window.cds?.begun && cds.shown()', { timeout: 60000 })
  await page.evaluateOnNewDocument(() => {
    sessionStorage.removeItem('signed')
    const w = /** @type {any} */ (window)
    w.sounds = 0
    if (sessionStorage.getItem('slow')) w.Worker = class extends Worker {
      /** @param {any[]} what */
      postMessage(...what) {
        setTimeout(() => /** @type {any} */ (super.postMessage)(...what), this.late)
      }
      /** @param {string} url @param {WorkerOptions} [how] */
      constructor(url, how) {
        super(url, how)
        this.late = String(url).includes('signature-painter') ? 4000 : 0
      }
    }
    const { start } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (/** @type {[number?, number?, number?]} */ ...args) {
      w.sounds++
      return start.apply(this, args)
    }
  })
  assert.equal(await opens(false), 1, 'the person opens the app and it does not sound')
  assert.equal(await opens(true), 0, 'the person comes back and the app sounds')
  assert.equal(await opens(false), 1, 'opened again by the person, it does not sound')
  assert.equal(await opens(false, true), 1, 'on a slow telephone the person opens the app and it does not sound')
  assert.equal(await opens(true, true), 0, 'on a slow telephone the person comes back and the app sounds')
  assert.deepEqual(wrong, [])
  console.log('ok: back after Android ended the page it makes no sound, and opened by the person it does')
} finally {
  await close()
}
process.exit()
