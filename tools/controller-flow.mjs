import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openPage } from './browser.mjs'
import { plugPad, pulsePad, readPad, unplugPad } from './pad.mjs'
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
  // One make: what changes with it, the names of the buttons, is looked at in tools/menu-controller.mjs.
  for (const vendor of ['054c']) {
    const collection = { ...pretendCollection(12, { doubleEvery: 4, art: true }), audio: async () => ({ path, size: wave.length, type: 'audio/wav', missing: null }), lyrics: async () => ({ lines: ['One', 'Two', 'Three'], times: [0, 10, 20] }) }
    const { page, close } = await openPage({ width: 1366, height: 768, gpu: false, collection, query: 'auto', open: true })
    try {
      await page.evaluate(() => /** @type {any} */ (window).cds.freeze(false))
      await plugPad(page, `Vendor: ${vendor}`)
      const press = (/** @type {number} */ n) => pulsePad(page, 'button', n)
      const stick = async (/** @type {number} */ axis, /** @type {number} */ value, /** @type {number} */ ms = 140) => {
        if (ms === 140) return pulsePad(page, 'axis', axis, value)
        await page.evaluate((i, v) => { /** @type {any} */ (window).fakePad.axes[i] = v }, axis, value)
        await new Promise((resolve) => setTimeout(resolve, ms))
        await page.evaluate((i) => { /** @type {any} */ (window).fakePad.axes[i] = 0 }, axis)
        await new Promise((resolve) => setTimeout(resolve, 140))
      }
      await press(9)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      // Down to the row of Settings, in, along its list to the section of the looks, and to the case.
      const key = () => page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key)
      const at = () => page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.section ?? document.activeElement?.className)
      for (let n = 0; n < 24 && !(await at())?.includes('settings-row'); n++) await press((await at())?.includes('look-btn') ? 15 : 13) // it is beside light and dark
      await press(0)
      assert.equal(await page.$eval('#settings', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      assert.equal(await at(), 'general')
      await press(5)
      assert.equal(await at(), 'appearance', 'the shoulder goes on to the next section')
      await press(15)
      // The theme is over it, and down goes from one row to the next.
      assert.equal(await key(), 'system')
      for (let n = 0; n < 6 && !['translucent', 'classic'].includes(String(await key())); n++) await press(13)
      if (await key() === 'classic') await press(14)
      assert.equal(await key(), 'translucent')
      await stick(0, 0.9)
      assert.equal(await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.key), 'classic')
      await press(0)
      assert.equal(await page.evaluate(() => /** @type {any} */ (window).cds.skin.get()), 'classic')
      assert.equal(await page.$eval('#settings', (e) => /** @type {HTMLDialogElement} */ (e).open), true)
      await press(1)
      assert.equal(await page.$eval('#settings', (e) => /** @type {HTMLDialogElement} */ (e).open), false)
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
      await page.waitForFunction(() => /** @type {any} */ (window).cds.placed()[0]?.leaf === 1, { timeout: 5000 }) // it lies on the lid now
      await mkdir('shots/check-double-cd2', { recursive: true })
      await page.screenshot({ path: `shots/check-double-cd2/controller-${vendor}.png` })
      // The triggers are for what the shelf shows: they neither skip a song nor change the disc. Triangle and Create do nothing.
      const track = () => page.evaluate(() => /** @type {any} */ (window).cds.now.trackId)
      const level = () => page.evaluate(() => /** @type {any} */ (window).cds.sound.level)
      const over = () => page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.list.over)
      const playingCd2 = await track()
      for (const button of [6, 7, 3, 8]) await press(button)
      assert.equal(await track(), playingCd2)
      // The shoulders are the one before and the one after, here too: CD 1 and CD 2. The music is let be, and the help at the bar says so.
      const cd = () => page.evaluate(() => /** @type {any} */ (window).cds.state.chosen.tray.cd)
      assert.equal(await page.$eval('#disc-pad-hint', (e) => e.textContent), 'L1/R1: CD 1 / CD 2')
      for (const [button, to] of [[5, 1], [4, 0], [4, 0], [5, 1]]) {
        await press(button)
        assert.equal(await cd(), to, `button ${button}`)
      }
      assert.equal(await track(), playingCd2)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.placed()[0]?.leaf === 1, { timeout: 5000 })
      await press(13) // the song that sounds is where the tracks are gone over from
      // The other disc is further up the same list.
      for (let n = 0; n < 20 && await over() > 0; n++) await press(12)
      await press(0)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.now.trackId?.endsWith('-0'), { timeout: 10000 })
      // An open case stays where it is, and the volume too. Shut, further down, the right stick looks around it.
      const pose = () => page.evaluate(() => { const { yaw, pitch } = /** @type {any} */ (window).cds.state.chosen; return { yaw, pitch } })
      const axes = (/** @type {number} */ x, /** @type {number} */ y) => page.evaluate((x, y) => { /** @type {any} */ (window).fakePad.axes.splice(2, 2, x, y) }, x, y)
      /** Holds the stick so until the page has read it. */
      const hold = async (/** @type {number} */ x, /** @type {number} */ y) => {
        await axes(x, y)
        await readPad(page)
      }
      // One reading: held while this machine stalls, a push to the side goes on until the case is nearly on edge, and there it is
      // not let down behind the bar (keepClear, in src/main.js), so that the next push, up, did nothing.
      const push = async (/** @type {number} */ x, /** @type {number} */ y) => {
        await pulsePad(page, 'axis', 2, [x, y])
        return pose()
      }
      const loud = await level()
      const still = await pose()
      for (const [x, y] of [[0.1, -0.1], [0.9, 0], [0, -0.9], [-0.7, 0.7]]) assert.deepEqual(await push(x, y), still, `an open case, pushed ${x} ${y}`)
      assert.equal(await level(), loud, 'and the volume was never touched')
      await press(2)
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.now.playing, { timeout: 10000 })
      await press(2)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.now.playing, { timeout: 10000 })
      // Skipping a song and the lyrics are in the menu.
      const focused = () => page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).dataset.act)
      const reach = async (/** @type {string} */ act) => {
        for (let n = 0; n < 24 && !await page.evaluate(() => Boolean(document.activeElement?.closest('.transport-row'))); n++) await press(13)
        for (let n = 0; n < 4 && await focused() !== act; n++) await press(15)
        for (let n = 0; n < 4 && await focused() !== act; n++) await press(14)
        assert.equal(await focused(), act)
        await press(0)
      }
      await press(9)
      await reach('after')
      await page.waitForFunction(() => /** @type {any} */ (window).cds.now.trackId?.endsWith('-1'), { timeout: 10000 })
      await page.waitForFunction(() => !/** @type {HTMLElement} */ (document.querySelector('#menu [data-act=lyrics]')).hidden, { timeout: 10000 })
      await reach('lyrics')
      if (await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open)) await press(1)
      // With the words beside the case, up and down go into their lines.
      const line = () => page.evaluate(() => Boolean(document.activeElement?.classList.contains('seek-line')))
      await page.waitForFunction(() => [...document.querySelectorAll('#lyrics.on p.seek-line')].some((e) => /** @type {HTMLElement} */ (e).style.pointerEvents === 'auto'), { timeout: 30000 })
      await press(13)
      assert.equal(await line(), true, 'D-pad down picks a lyric line')
      await press(1)
      assert.equal(await line(), false, 'and Circle lets it go')
      await press(1)
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen?.opening, { timeout: 15000 })
      await press(1)
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen, { timeout: 15000 })
      // The stick's job changes only from the middle. Pushed on the shelf it is the volume, and it stays pushed as a case comes out.
      const button = async (/** @type {number} */ n) => {
        const set = (/** @type {boolean} */ on) => page.evaluate((n, on) => { /** @type {any} */ (window).fakePad.buttons[n].pressed = on }, n, on)
        await set(true)
        await readPad(page)
        await set(false)
      }
      // Long enough for a held stick to step again, and a reading after it.
      const pause = async () => {
        await new Promise((resolve) => setTimeout(resolve, 700))
        await readPad(page)
      }
      // Pushed up each time: from here that moves both the volume and the case, so a wait that broke would show.
      const full = await level()
      await hold(0, -0.9)
      assert.ok(await level() > full, 'on the shelf it is the volume')
      await button(0)
      await page.waitForFunction(() => /** @type {any} */ (window).cds.state.chosen, { timeout: 15000 })
      let [held, turned] = [await level(), await pose()]
      await pause()
      assert.deepEqual([await level(), await pose()], [held, turned], 'taken out with the stick pushed, it waits')
      await axes(0, 0)
      await pause()
      let was = await pose()
      assert.deepEqual(await push(0.1, -0.1), was, 'at rest nothing moves')
      let looks = await push(0.9, 0)
      assert.ok(looks.yaw > was.yaw && looks.pitch === was.pitch, `sideways: ${JSON.stringify([was, looks])}`)
      was = looks
      looks = await push(0, -0.9)
      assert.ok(looks.pitch > was.pitch && looks.yaw === was.yaw, `up looks from above: ${JSON.stringify([was, looks])}`)
      was = looks
      looks = await push(-0.7, 0.7)
      assert.ok(looks.pitch < was.pitch && looks.yaw < was.yaw, `both at once: ${JSON.stringify([was, looks])}`)
      await pause()
      assert.deepEqual(await pose(), looks, 'the angle stays when the stick is let go')
      assert.equal(await level(), held, 'and the volume was never touched')
      turned = await pose()
      await hold(0, -0.9)
      assert.ok((await pose()).pitch > turned.pitch, 'from the middle it looks')
      // And put back with it still pushed.
      await button(1)
      await page.waitForFunction(() => !/** @type {any} */ (window).cds.state.chosen, { timeout: 15000 })
      held = await level()
      await pause()
      assert.equal(await level(), held, 'put back with the stick pushed, it waits')
      await axes(0, 0)
      await pause()
      await hold(0, 0.9)
      assert.ok(await level() < held, 'from the middle it is the volume again')
      await axes(0, 0)
      await unplugPad(page)
      await page.waitForFunction(() => !document.body.classList.contains('controller-connected'))
      await plugPad(page, `Vendor: ${vendor}`)
      await press(9)
      assert.equal(await page.$eval('#menu', (e) => /** @type {HTMLDialogElement} */ (e).open), true, 'works after reconnecting')
      await press(9)
      // Two pads: the first connected pad owns input until disconnected. A held menu button is one press.
      await page.evaluate(() => {
        const w = /** @type {any} */ (window)
        w.secondPad = { ...w.fakePad, id: 'second controller', index: 1, buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0] }
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [w.fakePad, w.secondPad] })
        const e = new Event('gamepadconnected'); Object.defineProperty(e, 'gamepad', { value: w.secondPad }); window.dispatchEvent(e)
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
