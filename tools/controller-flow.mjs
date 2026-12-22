import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from './browser.mjs'
import { pretendCollection } from './pretend.mjs'

const dir = await mkdtemp(join(tmpdir(), 'shelfworn-controller-'))
const path = join(dir, 'track.wav')
const rate = 8000, count = rate * 90
const wave = Buffer.alloc(44 + count * 2)
wave.write('RIFF', 0); wave.writeUInt32LE(wave.length - 8, 4); wave.write('WAVEfmt ', 8)
wave.writeUInt32LE(16, 16); wave.writeUInt16LE(1, 20); wave.writeUInt16LE(1, 22)
wave.writeUInt32LE(rate, 24); wave.writeUInt32LE(rate * 2, 28); wave.writeUInt16LE(2, 32); wave.writeUInt16LE(16, 34)
wave.write('data', 36); wave.writeUInt32LE(count * 2, 40)
for (let i = 0; i < count; i++) wave.writeInt16LE(Math.round(400 * Math.sin(i * 0.2)), 44 + i * 2)
await writeFile(path, wave)
try {
  for (const vendor of ['054c', '045e']) {
    const collection = { ...pretendCollection(12, { doubleEvery: 4, art: true }), audio: async () => ({ path, size: wave.length, type: 'audio/wav', missing: null }), lyrics: async () => ({ lines: ['One', 'Two', 'Three'], times: [0, 10, 20] }) }
    const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection, query: 'auto', open: true })
    try {
      await page.evaluate((id) => {
        const w = /** @type {any} */ (window)
        w.cds.freeze(false)
        w.fakePad = { id, connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        w.padPolls = 0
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
      }, `Vendor: ${vendor}`)
      // A short input spans exactly one poll, even when a slow renderer stalls between frames.
      const pulse = async (/** @type {'button' | 'axis'} */ kind, /** @type {number} */ index, /** @type {number} */ value) => {
        await page.evaluate((k, i, v) => {
          const w = /** @type {any} */ (window)
          w.pulsePoll = 0
          if (k === 'button') w.fakePad.buttons[i].pressed = Boolean(v)
          else w.fakePad.axes[i] = v
          w.padPulse = true
        }, kind, index, value)
        await page.waitForFunction(() => {
          const w = /** @type {any} */ (window)
          return w.pulsePoll > 0 && w.padPolls > w.pulsePoll
        }, { timeout: 30000 })
      }
      const press = async (/** @type {number} */ n) => pulse('button', n, 1)
      const stick = async (/** @type {number} */ axis, /** @type {number} */ value, /** @type {number} */ ms = 140) => {
        if (ms === 140) return pulse('axis', axis, value)
        await page.evaluate((i, v) => { /** @type {any} */ (window).fakePad.axes[i] = v }, axis, value)
        await new Promise((resolve) => setTimeout(resolve, ms))
        await page.evaluate((i) => { /** @type {any} */ (window).fakePad.axes[i] = 0 }, axis)
        await new Promise((resolve) => setTimeout(resolve, 140))
      }
      await press(9)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      await press(5)
      await press(13)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), 'translucent')
      await stick(0, 0.9)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), 'classic')
      await press(0)
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.skin.get()), 'classic')
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      await press(1)
      const original = await page.evaluate(() => /** @type {any} */ (window).cds.state.goal)
      await stick(0, 0.9)
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.goal), original + 1)
      await press(14)
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.goal), original)
      await page.evaluate(() => /** @type {any} */ (window).cds.still({ scroll: 2, goal: 2, since: 99 }))
      await page.waitForFunction(() => /** @type {any} */ (window).cds.shown(), { timeout: 60000 })
      await press(0)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen?.album?.discs === 2, { timeout: 15000 })
      await page.waitForFunction(() => Boolean(/** @type {any} */ (window).cds.state.chosen?.list), { timeout: 30000 })
      await press(0)
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.opening), true)
      await press(13)
      assert.ok(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.over) >= 0)
      await stick(1, 0.9)
      // A slow software renderer can hold a simulated press past the repeat delay.
      for (let n = 0; n < 20; n++) {
        const over = await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.over)
        if (over === 10) break
        await press(over < 10 ? 13 : 12)
      }
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.over), 10)
      await press(0)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 30000 })
      assert.ok((await page.evaluate(() => /** @type {any} */ (window).cds.now.trackId))?.endsWith('-10'), 'selects a track on CD2')
      await page.waitForFunction(() => /** @type {any} */ (window).cds.placed()[0]?.leaf >= 0.49, { timeout: 5000 })
      await mkdir('shots/check-double-cd2', { recursive: true })
      await page.screenshot({ path: `shots/check-double-cd2/controller-${vendor}.png` })
      await press(6)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.now.trackId?.endsWith('-0'), { timeout: 10000 })
      await press(7)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.now.trackId?.endsWith('-10'), { timeout: 10000 })
      const before = await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.yaw)
      await stick(2, 0.1)
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.yaw), before)
      await stick(2, 0.9, 300)
      assert.notEqual(await page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.yaw), before)
      await press(2)
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.now.playing, { timeout: 10000 })
      await press(2)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 10000 })
      await press(1)
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen?.opening, { timeout: 15000 })
      await press(1)
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen, { timeout: 15000 })
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.fakePad = null
        window.dispatchEvent(new Event('gamepaddisconnected'))
      })
      await page.waitForFunction(() => !document.body.classList.contains('controller-connected'))
      await page.evaluate((id) => {
        const w = /** @type {any} */ (window)
        w.fakePad = { id, connected: true, index: 0, mapping: 'standard', buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: w.fakePad }); window.dispatchEvent(e)
      }, `Vendor: ${vendor}`)
      await press(9)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'works after reconnecting')
      await press(9)
      // Two pads: the first connected pad owns input until disconnected. A held menu button is one press.
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.secondPad = { ...w.fakePad, id: 'second controller', index: 1, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [w.fakePad, w.secondPad] })
        w.secondPad.buttons[9].pressed = true
      })
      await new Promise((resolve) => setTimeout(resolve, 500))
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), false, 'second pad cannot operate while the first is connected')
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.secondPad.buttons[9].pressed = false
        w.fakePad.buttons[9].pressed = true
      })
      await page.waitForFunction(() => /** @type {HTMLDialogElement} */ (document.querySelector('#menu')).open)
      await new Promise((resolve) => setTimeout(resolve, 600))
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'holding menu does not toggle repeatedly')
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.fakePad = null
        window.dispatchEvent(new Event('gamepaddisconnected'))
      })
      await new Promise((resolve) => setTimeout(resolve, 200))
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'disconnect does not close an open menu')
      await page.evaluate(() => { /** @type {any} */ (window).secondPad.buttons[9].pressed = true })
      await page.waitForFunction(() => !/** @type {HTMLDialogElement} */ (document.querySelector('#menu')).open)
      console.log(`${vendor}: menu, D-pad, left stick, double case, tracks, playback, right stick and disconnect passed`)
    } finally { await close() }
  }
} finally { await rm(dir, { recursive: true, force: true }) }
