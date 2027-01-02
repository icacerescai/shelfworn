// The program itself opened for the tools: hidden, silent, and looked at from outside.
import { spawn } from 'node:child_process'
import puppeteer from 'puppeteer-core'
import { waitFromOutside } from './browser.mjs'

export const wait = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Opens it, and gives its page. `launched`: the file only opens the program and goes, as the portable's does.
 * @param {{ program?: string, flags?: string[], env?: Record<string, string>, launched?: boolean }} [how]
 */
export async function openProgram({ program = 'dist/win-unpacked/Shelfworn.exe', flags = [], env = {}, launched = false } = {}) {
  const port = 9300 + Math.floor(Math.random() * 500)
  const began = performance.now()
  const child = spawn(program, [`--remote-debugging-port=${port}`, ...flags], { env: { ...process.env, SHELFWORN_HIDDEN: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  /** What it wrote since it was opened. */
  const said = { text: '' }
  for (const from of [child.stdout, child.stderr]) from.on('data', (d) => (said.text += d))
  let gone = new Promise((resolve) => child.on('exit', resolve))
  child.on('exit', (code, signal) => (said.text += `It ended: ${code ?? signal}\n`))
  /** @type {import('puppeteer-core').Browser | null} */
  let browser = null
  for (const end = performance.now() + 60000; !browser; await wait(50)) {
    if (performance.now() > end || (launched ? child.exitCode : child.exitCode !== null)) {
      child.kill()
      throw new Error(`It did not open: ${child.exitCode}\n${said.text}`)
    }
    browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => null)
  }
  if (launched) gone = new Promise((resolve) => browser?.once('disconnected', resolve))
  let page
  while (!(page = (await browser.pages()).find((p) => p.url().startsWith('http://127.0.0.1:')))) await wait(30)
  waitFromOutside(page)
  page.on('console', (m) => m.type() === 'error' && console.error('page:', m.text()))
  return { browser, page, child, began, said, /** Closes it as a person does. @returns {Promise<number>} milliseconds it took */ async close() {
    const asked = performance.now()
    await page.evaluate(() => window.close()).catch(() => {})
    // Not `wait`: a limit still running would keep the tool from ending, 40 seconds after its last word.
    await Promise.race([gone, new Promise((_, reject) => setTimeout(() => reject(new Error('it did not close with its window')), 40000).unref())])
    return Math.round(performance.now() - asked)
  } }
}
