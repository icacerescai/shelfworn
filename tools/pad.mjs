// A pad that is not there, for the tools. A press or a push lasts exactly one reading of the page, however slow its
// pictures are: one of a fixed time is missed when a picture takes longer, or repeats.

/** Plugs it in. @param {import('puppeteer-core').Page} page @param {string} id */
export async function plugPad(page, id) {
  await page.evaluate((id) => {
    const w = /** @type {any} */ (window)
    w.fakePad = { id, connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
    w.padPolls ??= 0
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => {
      w.padPolls++
      if (!w.fakePad) return []
      if (!w.padPulse) return [w.fakePad]
      // Return one snapshot with the input, then release it for the next poll.
      const pad = { ...w.fakePad, buttons: w.fakePad.buttons.map((/** @type {any} */ b) => ({ ...b })), axes: [...w.fakePad.axes] }
      w.fakePad.buttons.forEach((/** @type {any} */ b) => { b.pressed = false })
      w.fakePad.axes.fill(0)
      w.padPulse = false
      w.pulsePoll = w.padPolls
      return [pad]
    } })
    const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: w.fakePad }); window.dispatchEvent(e)
  }, id)
}

/** Waits until the page has read the pad again, as it is now: a push held for a time of its own is missed when a picture takes longer. @param {import('puppeteer-core').Page} page */
export async function readPad(page) {
  const read = await page.evaluate(() => /** @type {any} */ (window).padPolls)
  // A reading asks more than once: this many are at least one whole reading.
  await page.waitForFunction((read) => /** @type {any} */ (window).padPolls > read + 3, { timeout: 30000 }, read)
}

/** Takes it away, and waits until the page has read that there is none. @param {import('puppeteer-core').Page} page */
export async function unplugPad(page) {
  const read = await page.evaluate(() => {
    const w = /** @type {any} */ (window)
    w.fakePad = null
    window.dispatchEvent(new Event('gamepaddisconnected'))
    return w.padPolls
  })
  await page.waitForFunction((read) => /** @type {any} */ (window).padPolls > read, { timeout: 30000 }, read)
}

/** Presses a button, or pushes a stick along one axis, or along two that follow each other, for one reading. @param {import('puppeteer-core').Page} page @param {'button' | 'axis'} kind @param {number} index @param {number | number[]} [value] */
export async function pulsePad(page, kind, index, value = 1) {
  await page.evaluate((k, i, v) => {
    const w = /** @type {any} */ (window)
    w.pulsePoll = 0
    if (k === 'button') w.fakePad.buttons[i].pressed = Boolean(v)
    else [v].flat().forEach((one, n) => { w.fakePad.axes[i + n] = one })
    w.padPulse = true
  }, kind, index, value)
  await page.waitForFunction(() => {
    const w = /** @type {any} */ (window)
    // After each reading the page also looks whether there is still a pad: the one after that has seen it let go.
    return w.pulsePoll > 0 && w.padPolls > w.pulsePoll + 1
  }, { timeout: 30000 })
}
