// A folder chosen in the screen of the collection, for the checks that need one, as a person does it.

/** The button that goes on to the shelf, once there is something to see on it and nothing is being read: until then it moves as the lines fill. */
export const SEE = '#music[open]:has(#again:not([aria-disabled=true])) #done:not([hidden]):enabled'
/** The screen, with nothing being read any more. */
const READ = '#music[open]:has(#again:not([hidden])[aria-disabled=false])'

/**
 * Opens the screen of the collection if it is not open, and chooses the folder that the made-up window gives back.
 * @param {import('puppeteer-core').Page} page @param {{ go?: boolean, before?: () => Promise<unknown> }} [how] `go`: on to the shelf once it is read; `before`: done just before that
 */
export async function addFolder(page, { go = true, before } = {}) {
  await page.waitForFunction(() => /** @type {HTMLDialogElement | null} */ (document.getElementById('music'))?.open || document.querySelector('[data-set=folders]'), { timeout: 60000 })
  await page.evaluate(() => {
    if (!(/** @type {HTMLDialogElement} */ (document.getElementById('music')).open)) /** @type {HTMLElement} */ (document.querySelector('[data-set=folders]')).click()
  })
  await page.waitForSelector('#music[open] #choose:enabled')
  const had = await page.$$eval('#folders li', (all) => all.length)
  await page.click('#choose')
  await page.waitForFunction((n) => document.querySelectorAll('#folders li').length > n, {}, had)
  await page.waitForSelector(READ, { timeout: 90000 })
  await before?.()
  if (!go) return
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.click(SEE)
  await page.waitForFunction(() => !(/** @type {HTMLDialogElement | null} */ (document.getElementById('music'))?.open) && /** @type {any} */ (window).cds?.begun, { timeout: 90000 })
}

/**
 * The same by a finger, in the first screen of a telephone's page, and on to the shelf.
 * @param {import('puppeteer-core').Page} page
 */
export async function tapFolder(page) {
  await page.waitForSelector('#music[open] #choose:enabled', { timeout: 60000 })
  await page.tap('#choose')
  await page.waitForSelector(SEE, { timeout: 90000 })
  await page.tap('#done')
}

/**
 * Writes where a folder is, in the first screen, and waits until there is something of it to see. It serves for the versions
 * before 0.5.3 too, where the place to write it is not under "one by one".
 * @param {import('puppeteer-core').Page} page @param {string} path
 */
export async function writeFolder(page, path) {
  await page.waitForSelector('#music[open] #choose:enabled', { timeout: 30000 })
  await page.evaluate(() => document.getElementById('one-by-one')?.setAttribute('open', ''))
  await page.type('#path', path)
  await page.keyboard.press('Enter')
  await page.waitForSelector(SEE, { timeout: 60000 })
}
