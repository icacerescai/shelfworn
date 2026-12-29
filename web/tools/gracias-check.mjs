// node web/tools/gracias-check.mjs [--shots <dir>] [--unit-only]:
// Verifies the post-download support message and the Thank You / Gracias lofi disc:
// 1. Unit checks: thanks.json is empty, no coffee copy, cleanName/cleanThanks strip control chars, cap length, keep only name/date, preserve XSS strings as plain text.
// 2. Browser checks (PC 1440x900, phones 393x851 & 360x640, EN & ES, 100% & 200%, reduced motion & no-3D flat mode):
//    - Pressing Download starts the download at once (not defaultPrevented) and reveals the warm support message inside the open Download lid.
//    - Pressing No thanks closes it and it does not return on another Download click or language switch during that visit.
//    - Clicking a support option immediately opens the Thank You / Gracias lofi disc, shows the honest welcome line (no payment-received claim), and plays the lofi track.
//    - Closed Thank You disc displays its lofi cover cleanly with #thanks-words inert.
//    - Open Thank You disc renders 0 (real), 1, 12, and 80 clearly fake test names strictly as plain text (XSS-safe), with no amounts/ranks, strictly inside the open 3D lid.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { cleanName, cleanThanks, MAX_NAME } from '../app/thanks.js'
import { SAYS } from '../app/words.js'
import { visit } from './visit.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' }, 'unit-only': { type: 'boolean' } } })

const INNER_LID = { x0: -19.25, x1: -7.45, y0: -5.65, y1: 5.65, z0: -0.505, z1: 0 }

/** Checks whether a game is active on this PC (no headless browser allowed while active). */
function assertNoGame() {
  if (existsSync(join(homedir(), '.config/escritorio/modo-juego.on'))) throw new Error('Game mode is on (modo-juego.on): skipping browser checks')
  if (process.platform === 'win32' && /javaw\.exe/i.test(execFileSync('tasklist', ['/fi', 'imagename eq javaw.exe'], { encoding: 'utf8', windowsHide: true }))) {
    throw new Error('Game is running (javaw.exe): skipping browser checks')
  }
}

// --- 1. Unit checks (always safe to run) -----------------------------------------------------------

async function runUnitChecks() {
  const thanksRaw = JSON.parse(await readFile(new URL('../data/thanks.json', import.meta.url), 'utf8'))
  assert.deepEqual(thanksRaw, [], 'web/data/thanks.json must ship empty with zero invented supporters')

  const supportRaw = JSON.parse(await readFile(new URL('../data/support.json', import.meta.url), 'utf8'))
  assert.equal(supportRaw.links?.fourthwall, 'https://shelfworn-shop.fourthwall.com', 'published Fourthwall destination')
  assert.match(String(supportRaw.links?.sponsors ?? ''), /^https:\/\//, 'support.json links.sponsors must be https')
  assert.deepEqual(supportRaw.give?.amounts, [5, 15, 30], 'support.json give.amounts must be [5, 15, 30]')
  assert.equal(supportRaw.give?.provider, 'fourthwall', 'support.json give.provider must be configured')
  assert.equal(supportRaw.give?.needsAccount, false, 'support.json give.needsAccount must be explicit')
  assert.equal(SAYS.en.support_card_paypal, 'Support with card or PayPal')
  assert.equal(SAYS.es.support_card_paypal, 'Apoyar con tarjeta o PayPal')

  // No coffee mentions anywhere in either language.
  for (const lang of /** @type {const} */ (['en', 'es'])) {
    const allCopy = Object.values(SAYS[lang]).join(' ')
    assert.doesNotMatch(allCopy, /\b(coffee|caf[eé]|cafecito|taza|cup)\b/i, `no coffee copy allowed (${lang})`)
  }
  assert.equal(SAYS.en.thanks_title, 'The “Thank You” disc')
  assert.equal(SAYS.es.thanks_title, 'Disco “Gracias”')
  assert.equal(SAYS.en.isa_note_sign, 'With love, Isa <3')
  assert.equal(SAYS.es.isa_note_sign, 'Con cariño, Isa <3')
  assert.equal(SAYS.en.thanks_first, 'For everyone who still keeps their records')
  assert.equal(SAYS.es.thanks_first, 'Para quienes todavía guardan sus discos')

  // Plain-text sanitization & length limit.
  assert.equal(cleanName('  \u0000\u202eTest\t\nName\ufeff  '), 'Test Name')
  assert.equal(cleanName('   \u0007\u200b  '), '')
  assert.equal(cleanName(42), '')
  const xss = '<img src=x onerror="window.__xss=1">'
  assert.equal(cleanName(xss), xss, 'HTML-like input is kept as literal text, never stripped silently into broken markup or executed')
  const long = 'A'.repeat(120)
  const capped = cleanName(long)
  assert.equal([...capped].length, MAX_NAME)
  assert.ok(capped.endsWith('…'))

  const cleaned = cleanThanks([
    { name: 'Test Person 01', date: '2026-04-12', amount: 30, rank: 1, extra: 'drop' },
    { name: xss, date: 'bad-date' },
    { name: '   ', date: '2026-04-12' },
    null,
    'nope'
  ])
  assert.equal(cleaned.length, 2)
  assert.deepEqual(Object.keys(cleaned[0]).sort(), ['date', 'name'])
  assert.equal(cleaned[0].name, 'Test Person 01')
  assert.equal(cleaned[0].date, '2026-04-12')
  assert.equal(cleaned[1].name, xss)
  assert.equal(cleaned[1].date, '')
  console.log('ok  gracias-check unit tests')
}

/** Clearly fake test names — used strictly inside browser tests, never in web/data/thanks.json. @param {number} count */
function fakeNames(count) {
  const rows = [
    { name: 'Test Supporter 01 (fake)', date: '2026-04-01', amount: 999, rank: 777 },
    { name: '<img src=x onerror="window.__xss=1">', date: '2026-04-02' },
    { name: 'Test Supporter With An Extraordinarily Long Fictional Display Name Beyond Limit', date: '2026-04-03' }
  ]
  while (rows.length < count) {
    const n = String(rows.length + 1).padStart(2, '0')
    rows.push({ name: `Test Supporter ${n} (fake)`, date: '2026-04-04' })
  }
  return rows.slice(0, count)
}

/** Measures that an open lid page (#support-words, #download-words or #thanks-words) stays strictly inside INNER_LID. @param {import('puppeteer-core').Page} page @param {'support' | 'download' | 'thanks'} id @param {'top' | 'mid' | 'end'} pos */
async function checkLidBounds(page, id, pos) {
  return page.evaluate((panelId, box, where) => {
    const { cds } = /** @type {any} */ (window)
    const el = /** @type {HTMLElement} */ (document.getElementById(`${panelId}-words`))
    const chosen = cds.placed().find((/** @type {any} */ p) => p.album === panelId)
    if (!chosen) return ['chosen case not placed']
    const projectPlane = (/** @type {number} */ z) => {
      const pts = [
        [box.x0, box.y0, z], [box.x1, box.y0, z],
        [box.x1, box.y1, z], [box.x0, box.y1, z]
      ].map((at) => cds.stage.planeOf(chosen, { at, right: [1, 0, 0], up: [0, 1, 0] })?.from)
      if (pts.some((p) => !p || p.z <= 0)) return null
      const xs = pts.map((p) => /** @type {any} */ (p).x / /** @type {any} */ (p).z)
      const ys = pts.map((p) => /** @type {any} */ (p).y / /** @type {any} */ (p).z)
      return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
    }
    const back = projectPlane(box.z0)
    const front = projectPlane(box.z1)
    if (!back || !front) return ['lid could not be projected']
    const lid = {
      left: Math.max(back.left, front.left),
      right: Math.min(back.right, front.right),
      top: Math.max(back.top, front.top),
      bottom: Math.min(back.bottom, front.bottom)
    }
    const pr = el.getBoundingClientRect()
    const cs = getComputedStyle(el)
    const clip = { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom }
    const eps = 1.5
    /** @type {string[]} */
    const issues = []
    if (el.scrollWidth > el.clientWidth + 2) issues.push(`horizontal overflow ${el.scrollWidth} > ${el.clientWidth}`)
    if (clip.left < lid.left - eps) issues.push(`clip left ${clip.left.toFixed(1)} < lid ${lid.left.toFixed(1)}`)
    if (clip.right > lid.right + eps) issues.push(`clip right ${clip.right.toFixed(1)} > lid ${lid.right.toFixed(1)}`)
    if (clip.top < lid.top - eps) issues.push(`clip top ${clip.top.toFixed(1)} < lid ${lid.top.toFixed(1)}`)
    if (clip.bottom > lid.bottom + eps) issues.push(`clip bottom ${clip.bottom.toFixed(1)} > lid ${lid.bottom.toFixed(1)}`)
    if (lid.left < 0 || lid.right > innerWidth || lid.bottom > innerHeight) {
      issues.push(`lid outside viewport [${lid.left.toFixed(1)}..${lid.right.toFixed(1)}] x [${lid.top.toFixed(1)}..${lid.bottom.toFixed(1)}]`)
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    /** @type {{ bottom: number, text: string } | null} */
    let lastVisible = null
    let node
    while ((node = walker.nextNode())) {
      const text = node.textContent?.trim()
      if (!text) continue
      const parent = node.parentElement
      if (!parent || !parent.checkVisibility()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) {
        if (r.width < 0.5 || r.height < 0.5) continue
        const vl = Math.max(r.left, clip.left)
        const vr = Math.min(r.right, clip.right)
        const vt = Math.max(r.top, clip.top)
        const vb = Math.min(r.bottom, clip.bottom)
        if (vr <= vl + 0.5 || vb <= vt + 0.5) continue
        if (!lastVisible || vb > lastVisible.bottom) lastVisible = { bottom: vb, text }
        if (vl < lid.left - eps) issues.push(`text "${text.slice(0, 24)}" left ${vl.toFixed(1)} < lid ${lid.left.toFixed(1)}`)
        if (vr > lid.right + eps) issues.push(`text "${text.slice(0, 24)}" right ${vr.toFixed(1)} > lid ${lid.right.toFixed(1)}`)
        if (vt < lid.top - eps) issues.push(`text "${text.slice(0, 24)}" top ${vt.toFixed(1)} < lid ${lid.top.toFixed(1)}`)
        if (vb > lid.bottom + eps) issues.push(`text "${text.slice(0, 24)}" bottom ${vb.toFixed(1)} > lid ${lid.bottom.toFixed(1)}`)
      }
    }
    if (where === 'end' && lastVisible) {
      const padBottom = Number.parseFloat(cs.paddingBottom) || 0
      if (lastVisible.bottom > clip.bottom - Math.min(padBottom * 0.4, 16) + 2) {
        issues.push(`last line "${lastVisible.text.slice(0, 24)}" sits in bottom fade`)
      }
    }
    return issues.slice(0, 5)
  }, id, INNER_LID, pos)
}

/** Enters the 3D shelf cleanly. @param {Awaited<ReturnType<typeof visit>>} v @param {{ width: number, height: number, dpr: number, mobile: boolean }} cfg */
async function enterShelf(v, cfg) {
  await v.page.setViewport({ width: cfg.width, height: cfg.height, deviceScaleFactor: cfg.dpr, isMobile: cfg.mobile, hasTouch: cfg.mobile })
  await v.page.waitForSelector('#enter.ready', { timeout: 60000 })
  if (cfg.mobile) await v.page.touchscreen.tap(cfg.width / 2, cfg.height / 2)
  else await v.page.click('#enter')
  await v.page.waitForSelector('#enter', { hidden: true, timeout: 60000 })
  await v.wait(700)
}

/** Installs a bubble-phase listener on document that logs external link clicks AFTER the app handles them, confirming nothing prevented the link and stopping HeadlessChrome from opening external tabs. @param {import('puppeteer-core').Page} page */
async function trapExternalLinks(page) {
  await page.evaluate(() => {
    /** @type {any} */ (window).__externalClicks = []
    document.addEventListener('click', (e) => {
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null
      if (!(a instanceof HTMLAnchorElement)) return
      if (/^https?:\/\//.test(a.getAttribute('href') ?? '')) {
        /** @type {any} */ (window).__externalClicks.push({
          href: a.href,
          target: a.target,
          defaultPrevented: e.defaultPrevented,
          cls: a.className
        })
        e.preventDefault()
      }
    })
  })
}

// --- 2. Browser checks -----------------------------------------------------------------------------

async function runBrowserChecks() {
  assertNoGame()
  if (values.shots) await mkdir(values.shots, { recursive: true })
  /** @type {string[]} */
  const failures = []
  let checks = 0

  const DEVICES = [
    { name: 'pc-1440x900', screen: /** @type {const} */ ('desk'), width: 1440, height: 900, dpr: 1, mobile: false },
    { name: 'phone-393x851', screen: /** @type {const} */ ('phone'), width: 393, height: 851, dpr: 2, mobile: true },
    { name: 'phone-360x640', screen: /** @type {const} */ ('phone'), width: 360, height: 640, dpr: 2, mobile: true }
  ]

  // A. Download-at-once + post-download warm message + dismiss-for-visit + immediate thank-you + closed cover + live 0-supporter disc.
  for (const cfg of DEVICES) {
    for (const lang of /** @type {const} */ (['en', 'es'])) {
      const v = await visit({ screen: cfg.screen, path: lang === 'es' ? '/es/' : '/', language: lang === 'es' ? 'es-AR' : 'en-US', reduced: true })
      try {
        await enterShelf(v, cfg)
        await trapExternalLinks(v.page)

        // Open Download case
        await v.page.click('[data-tab=download]')
        await v.page.waitForSelector('#download-words:not([inert])', { timeout: 20000 })
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === 'download' && cds.state.chosen.open > 0.99 && !cds.state.then
        }, { timeout: 20000 })
        await v.wait(400)

        // Initially hidden
        const beforeHidden = await v.page.evaluate(() => Boolean(document.getElementById('after-download')?.hidden))
        assert.equal(beforeHidden, true, `${cfg.name} ${lang}: #after-download must start hidden`)
        checks++

        // Click Download -> must start immediately (not defaultPrevented) and show warm message inside the case.
        await v.page.click('#get a.main')
        await v.wait(300)
        const dlState = await v.page.evaluate(() => {
          const clicks = /** @type {any[]} */ (/** @type {any} */ (window).__externalClicks)
          const box = document.getElementById('after-download')
          const chips = [...document.querySelectorAll('#after-download .after-amounts a.after-chip')].map((a) => ({
            text: a.textContent?.trim() ?? '',
            href: a.getAttribute('href') ?? ''
          }))
          const text = box?.textContent ?? ''
          const main = document.querySelector('#after-download a.after-main')?.getAttribute('href')
          return { lastClick: clicks.at(-1), hidden: box?.hidden, chips, text, main }
        })
        if (!dlState.lastClick || dlState.lastClick.defaultPrevented || !dlState.lastClick.href.startsWith('https://')) {
          failures.push(`${cfg.name} ${lang}: download link was blocked or missing (${JSON.stringify(dlState.lastClick)})`)
        }
        if (dlState.main !== 'https://shelfworn-shop.fourthwall.com') failures.push(`${cfg.name} ${lang}: wrong Fourthwall destination`)
        if (dlState.hidden) failures.push(`${cfg.name} ${lang}: #after-download did not appear after clicking Download`)
        if (dlState.chips.length !== 4) failures.push(`${cfg.name} ${lang}: expected 4 support chips (US$5/US$15/US$30/Any), got ${dlState.chips.length}`)
        if (dlState.chips.slice(0, 3).map((c) => c.text).join(',') !== 'US$5,US$15,US$30') {
          failures.push(`${cfg.name} ${lang}: expected US$5,US$15,US$30 chip labels, got ${dlState.chips.map((c) => c.text).join(',')}`)
        }
        if (!dlState.chips.every((c) => c.href === 'https://shelfworn-shop.fourthwall.com')) {
          failures.push(`${cfg.name} ${lang}: support chip URLs invalid: ${JSON.stringify(dlState.chips)}`)
        }
        if (/\b(coffee|caf[eé]|cafecito|taza|cup)\b/i.test(dlState.text)) {
          failures.push(`${cfg.name} ${lang}: coffee mention found in #after-download`)
        }
        if (/GitHub/i.test(dlState.text)) failures.push(`${cfg.name} ${lang}: GitHub Sponsors in #after-download, where everything goes to Fourthwall`)
        checks += 4

        const dlBounds = await checkLidBounds(v.page, 'download', 'top')
        if (dlBounds.length) failures.push(`${cfg.name} ${lang} after-download bounds: ${dlBounds.join(' | ')}`)
        checks++

        if (values.shots && (cfg.name === 'pc-1440x900' || cfg.name === 'phone-393x851')) {
          await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-after-download.png`) })
        }

        // Click "No thanks" -> closes and stays closed on second Download click AND on language switch.
        await v.page.click('#after-download .after-dismiss')
        await v.wait(150)
        let afterDismiss = await v.page.evaluate(() => Boolean(document.getElementById('after-download')?.hidden))
        if (!afterDismiss) failures.push(`${cfg.name} ${lang}: #after-download did not close on No thanks`)
        await v.page.click('#get a.main')
        await v.wait(150)
        afterDismiss = await v.page.evaluate(() => Boolean(document.getElementById('after-download')?.hidden))
        if (!afterDismiss) failures.push(`${cfg.name} ${lang}: #after-download came back on second Download click`)
        await v.page.click('#other')
        await v.wait(150)
        afterDismiss = await v.page.evaluate(() => Boolean(document.getElementById('after-download')?.hidden))
        if (!afterDismiss) failures.push(`${cfg.name} ${lang}: #after-download came back after language switch`)
        // Switch back to original language
        await v.page.click('#other')
        await v.wait(150)
        checks += 3

        // Return to shelf, wait for Download to close, then choose `thanks` manually using nearest wrapped index.
        await v.page.click('[data-tab=collection]')
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return !cds.state.chosen && !cds.state.then
        }, { timeout: 20000 })
        await v.wait(250)
        await v.page.evaluate(() => {
          const { cds } = /** @type {any} */ (window)
          const at = cds.rows.placeOf('thanks')
          const n = cds.rows.row().length
          const from = Math.round(cds.state.goal)
          const ahead = (((at - from) % n) + n) % n
          cds.choose(from + (ahead > n / 2 ? ahead - n : ahead))
        })
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === 'thanks' && !cds.state.then && cds.state.chosen.open < 0.05 && cds.placed().some((/** @type {any} */ p) => p.album === 'thanks' && p.seen)
        }, { timeout: 20000 })
        await v.wait(450)

        const closedState = await v.page.evaluate(() => ({
          inert: document.getElementById('thanks-words')?.hasAttribute('inert'),
          welcomeHidden: document.getElementById('thanks-welcome')?.hidden
        }))
        if (!closedState.inert) failures.push(`${cfg.name} ${lang}: #thanks-words should stay inert while cover is closed`)
        if (!closedState.welcomeHidden) failures.push(`${cfg.name} ${lang}: #thanks-welcome should stay hidden on manual browse`)
        checks += 2

        if (values.shots && ((cfg.name === 'pc-1440x900' && lang === 'en') || (cfg.name === 'phone-393x851' && lang === 'es'))) {
          await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-thanks-cover.png`) })
        }

        // Open the closed `thanks` lid manually -> shows live 0-supporter keepsake tracklist cleanly inside lid.
        await v.page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === 'thanks' && cds.state.chosen.open > 0.99 && !cds.state.then
        }, { timeout: 20000 })
        await v.wait(450)

        const emptyState = await v.page.evaluate(() => ({
          inert: document.getElementById('thanks-words')?.hasAttribute('inert'),
          items: [...document.querySelectorAll('#thanks-list .thanks-row')].map((el) => el.textContent?.trim()),
          next: document.getElementById('thanks-next')?.textContent?.trim() ?? '',
          note: document.querySelector('.isa-note')?.textContent ?? '',
          sign: document.querySelector('.isa-note .isa-note-sign')?.textContent ?? ''
        }))
        if (emptyState.inert) failures.push(`${cfg.name} ${lang}: #thanks-words stayed inert after opening lid`)
        if (emptyState.items.length !== 1 || emptyState.items[0] !== SAYS[lang].thanks_first) {
          failures.push(`${cfg.name} ${lang}: unexpected empty thanks list: ${JSON.stringify(emptyState.items)}`)
        }
        if (!emptyState.next) failures.push(`${cfg.name} ${lang}: missing quiet next-track line`)
        if (!emptyState.note.includes(SAYS[lang].isa_note_p1) || !emptyState.note.includes(SAYS[lang].isa_note_p2) || emptyState.sign !== SAYS[lang].isa_note_sign) failures.push(`${cfg.name} ${lang}: public note or its signature missing`)
        const emptyBounds = await checkLidBounds(v.page, 'thanks', 'top')
        if (emptyBounds.length) failures.push(`${cfg.name} ${lang} thanks-0 bounds: ${emptyBounds.join(' | ')}`)
        checks += 4

        if (values.shots && (cfg.name === 'pc-1440x900' || cfg.name === 'phone-393x851')) {
          await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-thanks-open.png`) })
        }

        // 200% font size check on 360x640 phone!
        if (cfg.name === 'phone-360x640') {
          await v.page.evaluate(() => {
            document.documentElement.style.fontSize = '200%'
            const { cds } = /** @type {any} */ (window)
            cds.wake()
            cds.render()
          })
          await v.wait(250)
          const zoomBounds = await checkLidBounds(v.page, 'thanks', 'top')
          if (zoomBounds.length) failures.push(`${cfg.name} ${lang} 200% thanks bounds: ${zoomBounds.join(' | ')}`)
          if (values.shots && lang === 'es') {
            await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-200-thanks.png`) })
          }
          checks++
        }

        if (v.errors.length) failures.push(`${cfg.name} ${lang} A errors: ${v.errors.join('; ')}`)
        if (v.outside.length) failures.push(`${cfg.name} ${lang} A outside: ${v.outside.join('; ')}`)
      } finally {
        await v.close()
      }
    }
  }

  // B. Immediate Thank-You flow (clicking $15 chip from post-download card opens & plays Thank You lofi disc immediately).
  for (const cfg of DEVICES.slice(0, 2)) {
    const lang = cfg.name === 'pc-1440x900' ? 'en' : 'es'
    const v = await visit({ screen: cfg.screen, path: lang === 'es' ? '/es/' : '/', language: lang === 'es' ? 'es-AR' : 'en-US', reduced: true })
    try {
      await enterShelf(v, cfg)
      await trapExternalLinks(v.page)
      await v.page.click('[data-tab=download]')
      await v.page.waitForFunction(() => {
        const { cds } = /** @type {any} */ (window)
        return cds.state.chosen?.album.id === 'download' && cds.state.chosen.open > 0.99 && !cds.state.then
      }, { timeout: 20000 })
      await v.wait(300)
      await v.page.click('#get a.main')
      await v.wait(200)
      await v.page.click('#after-download .after-amounts a.after-chip:nth-of-type(2)')
      await v.page.waitForFunction(() => {
        const { cds } = /** @type {any} */ (window)
        return cds.state.chosen?.album.id === 'thanks' && cds.state.chosen.open > 0.99 && !cds.state.then
      }, { timeout: 25000 })
      await v.wait(500)

      const imm = await v.page.evaluate(() => {
        const { cds } = /** @type {any} */ (window)
        const clicks = /** @type {any[]} */ (/** @type {any} */ (window).__externalClicks)
        const welcome = document.getElementById('thanks-welcome')
        return {
          lastClick: clicks.at(-1),
          welcomeHidden: welcome?.hidden,
          welcomeText: welcome?.textContent?.trim() ?? '',
          albumId: cds.now?.albumId ?? null,
          playing: Boolean(cds.now?.playing),
          playPressed: document.getElementById('thanks-play')?.getAttribute('aria-pressed')
        }
      })
      if (!imm.lastClick || imm.lastClick.defaultPrevented || imm.lastClick.href !== 'https://shelfworn-shop.fourthwall.com/') {
        failures.push(`${cfg.name} ${lang} immediate: $15 chip link did not open cleanly (${JSON.stringify(imm.lastClick)})`)
      }
      if (imm.welcomeHidden || !imm.welcomeText) failures.push(`${cfg.name} ${lang} immediate: #thanks-welcome did not appear`)
      if (/\b(received|confirmed|recibido|confirmado|pago recibido)\b/i.test(imm.welcomeText)) {
        failures.push(`${cfg.name} ${lang} immediate: welcome text falsely claims payment received: "${imm.welcomeText}"`)
      }
      if (imm.albumId !== 'thanks') failures.push(`${cfg.name} ${lang} immediate: lofi disc did not start playing (albumId=${imm.albumId}, playing=${imm.playing})`)
      const immBounds = await checkLidBounds(v.page, 'thanks', 'top')
      if (immBounds.length) failures.push(`${cfg.name} ${lang} immediate bounds: ${immBounds.join(' | ')}`)
      checks += 5

      if (values.shots) {
        await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-thanks-immediate.png`) })
      }
      if (v.errors.length) failures.push(`${cfg.name} ${lang} B errors: ${v.errors.join('; ')}`)
    } finally {
      await v.close()
    }
  }

  // C. Fake supporter lists (1, 12, and 80 clearly fake test names) with XSS injection test + scroll bounds.
  for (const count of [1, 12, 80]) {
    const payload = JSON.stringify(fakeNames(count))
    for (const cfg of DEVICES.slice(0, 2)) {
      const lang = cfg.name === 'pc-1440x900' ? 'en' : 'es'
      const v = await visit({
        screen: cfg.screen,
        path: lang === 'es' ? '/es/' : '/',
        language: lang === 'es' ? 'es-AR' : 'en-US',
        reduced: true,
        before: async (page) => {
          await page.setRequestInterception(true)
          page.on('request', (req) => {
            if (new URL(req.url()).pathname === '/api/thanks') {
              void req.respond({ status: 200, contentType: 'application/json; charset=utf-8', body: payload })
            } else {
              void req.continue()
            }
          })
        }
      })
      try {
        await enterShelf(v, cfg)
        await v.page.evaluate(() => {
          const { cds } = /** @type {any} */ (window)
          cds.choose(cds.rows.placeOf('thanks'))
        })
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === 'thanks' && !cds.state.then
        }, { timeout: 20000 })
        await v.page.evaluate(() => /** @type {any} */ (window).cds.toggleLid())
        await v.page.waitForFunction((expected) => {
          const { cds } = /** @type {any} */ (window)
          const rows = document.querySelectorAll('#thanks-list .thanks-row').length
          return cds.state.chosen?.album.id === 'thanks' && cds.state.chosen.open > 0.99 && !cds.state.then && rows === expected
        }, { timeout: 20000 }, count + 1)
        await v.wait(350)

        const safety = await v.page.evaluate(() => ({
          xssFired: Boolean(/** @type {any} */ (window).__xss),
          injectedElements: document.querySelectorAll('#thanks-list img, #thanks-list script, #thanks-list iframe').length,
          rows: [...document.querySelectorAll('#thanks-list .thanks-row')].map((el) => el.textContent ?? ''),
          maxScroll: Math.max(0, /** @type {HTMLElement} */ (document.getElementById('thanks-words')).scrollHeight - /** @type {HTMLElement} */ (document.getElementById('thanks-words')).clientHeight)
        }))
        if (safety.xssFired || safety.injectedElements > 0) {
          failures.push(`${cfg.name} ${lang} fake-${count}: XSS NOT blocked!`)
        }
        if (count >= 2 && !safety.rows.some((r) => r.includes('<img src=x onerror="window.__xss=1">'))) {
          failures.push(`${cfg.name} ${lang} fake-${count}: literal XSS text was not rendered safely as plain text`)
        }
        if (count >= 3) {
          const longRow = safety.rows[3] ?? ''
          if ([...longRow].length > MAX_NAME || !longRow.endsWith('…')) {
            failures.push(`${cfg.name} ${lang} fake-${count}: long name not capped cleanly: "${longRow}"`)
          }
        }
        if (safety.rows.some((r) => /\b(999|777)\b|\$\d/.test(r))) {
          failures.push(`${cfg.name} ${lang} fake-${count}: amount leaked into supporter row`)
        }
        checks += 4

        const stops = /** @type {const} */ ([['top', 0], ['mid', Math.round(safety.maxScroll / 2)], ['end', safety.maxScroll]])
        for (const [where, y] of stops) {
          await v.page.evaluate((top) => {
            const el = /** @type {HTMLElement} */ (document.getElementById('thanks-words'))
            el.scrollTop = top
            const { cds } = /** @type {any} */ (window)
            cds.wake()
            cds.render()
          }, y)
          await v.wait(180)
          const b = await checkLidBounds(v.page, 'thanks', where)
          if (b.length) failures.push(`${cfg.name} ${lang} fake-${count} ${where}: ${b.join(' | ')}`)
          checks++
          if (values.shots && (count === 12 || count === 80) && where === 'top') {
            await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-thanks-${count}fake.png`) })
          }
          if (values.shots && count === 80 && where === 'end' && cfg.name === 'phone-393x851') {
            await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-thanks-80fake-end.png`) })
          }
        }

        if (v.errors.length) failures.push(`${cfg.name} ${lang} fake-${count} errors: ${v.errors.join('; ')}`)
      } finally {
        await v.close()
      }
    }
  }

  // D. No-3D flat mode check (with XSS fake names, download-at-once, dismiss, and immediate thank-you).
  const flatPayload = JSON.stringify(fakeNames(3))
  const flat = await visit({
    screen: 'phone',
    path: '/es/',
    language: 'es-AR',
    webgl: false,
    before: async (page) => {
      await page.setRequestInterception(true)
      page.on('request', (req) => {
        if (new URL(req.url()).pathname === '/api/thanks') {
          void req.respond({ status: 200, contentType: 'application/json; charset=utf-8', body: flatPayload })
        } else {
          void req.continue()
        }
      })
    }
  })
  try {
    await flat.page.waitForSelector('body.flat .plain-thanks', { timeout: 25000 })
    await trapExternalLinks(flat.page)
    await flat.page.click('#get a.main')
    await flat.wait(150)
    const flatCheck = await flat.page.evaluate(() => ({
      afterVisible: !document.getElementById('after-download')?.hidden,
      xss: Boolean(/** @type {any} */ (window).__xss),
      injected: document.querySelectorAll('.plain-thanks img[src=x], .plain-thanks script').length,
      thanksText: document.querySelector('.plain-thanks')?.textContent ?? '',
      sign: document.querySelector('.plain-isa-note .isa-note-sign')?.textContent ?? ''
    }))
    if (!flatCheck.afterVisible) failures.push('flat: #after-download did not appear')
    if (!flatCheck.thanksText.includes(SAYS.es.isa_note_p1) || !flatCheck.thanksText.includes(SAYS.es.isa_note_p2) || flatCheck.sign !== SAYS.es.isa_note_sign) failures.push('flat: public note or its signature missing')
    if (flatCheck.xss || flatCheck.injected > 0) failures.push('flat: XSS not blocked')
    if (!flatCheck.thanksText.includes('Para quienes todavía guardan sus discos')) failures.push('flat: missing Spanish dedication track')
    if (!flatCheck.thanksText.includes('<img src=x onerror="window.__xss=1">')) failures.push('flat: missing literal plain-text name')
    await flat.page.click('#after-download a.after-chip')
    await flat.wait(200)
    const flatWelcome = await flat.page.evaluate(() => !document.querySelector('.plain-thanks-welcome')?.hasAttribute('hidden'))
    if (!flatWelcome) failures.push('flat: immediate thank-you welcome did not appear on support click')
    checks += 5
    const flatErrors = flat.errors.filter((e) => !/WebGL/i.test(e))
    if (flatErrors.length) failures.push(`flat errors: ${flatErrors.join('; ')}`)
  } finally {
    await flat.close()
  }

  // E. Fourthwall configured state with a fictional intercepted destination.
  const supportBase = JSON.parse(await readFile(new URL('../data/support.json', import.meta.url), 'utf8'))
  const fwUrl = 'https://shelfworn-example.fourthwall.com'
  const fwSupportPayload = JSON.stringify({ ...supportBase, links: { ...supportBase.links, fourthwall: fwUrl } })
  for (const cfg of DEVICES.slice(0, 2)) {
    for (const lang of /** @type {const} */ (['en', 'es'])) {
      const v = await visit({
        screen: cfg.screen,
        path: lang === 'es' ? '/es/' : '/',
        language: lang === 'es' ? 'es-AR' : 'en-US',
        reduced: true,
        before: async (page) => {
          await page.setRequestInterception(true)
          page.on('request', (req) => {
            if (new URL(req.url()).pathname === '/support.json') {
              void req.respond({ status: 200, contentType: 'application/json; charset=utf-8', body: fwSupportPayload })
            } else {
              void req.continue()
            }
          })
        }
      })
      try {
        await enterShelf(v, cfg)
        await trapExternalLinks(v.page)

        // 1. Support section: the main button and US$5/US$15/US$30 go to Fourthwall; GitHub Sponsors is one small link.
        await v.page.click('[data-tab=support]')
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === 'support' && cds.state.chosen.open > 0.99 && !cds.state.then
        }, { timeout: 20000 })
        await v.wait(350)

        const sup = await v.page.evaluate(() => ({
          mainText: document.querySelector('#giving a.main:not(.side)')?.textContent?.trim() ?? '',
          mainHref: document.querySelector('#giving a.main:not(.side)')?.getAttribute('href') ?? '',
          secondText: document.querySelector('#giving > p a.act')?.textContent?.trim() ?? '',
          secondHref: document.querySelector('#giving > p a.act')?.getAttribute('href') ?? '',
          chips: [...document.querySelectorAll('#giving .support-amounts a')].map((a) => ({
            text: a.textContent?.trim() ?? '',
            href: a.getAttribute('href') ?? ''
          })),
          note: document.querySelector('#giving > p')?.textContent?.trim() ?? ''
        }))
        if (sup.mainText !== SAYS[lang].support_card_paypal || sup.mainHref !== fwUrl) {
          failures.push(`${cfg.name} ${lang} fourthwall support main wrong: ${JSON.stringify(sup)}`)
        }
        if (sup.secondText !== SAYS[lang].support_github || !sup.secondHref.startsWith('https://github.com/sponsors/')) {
          failures.push(`${cfg.name} ${lang} fourthwall support second wrong: ${JSON.stringify(sup)}`)
        }
        if (sup.chips.map((c) => c.text).join(',') !== 'US$5,US$15,US$30' || sup.chips.some((c) => c.href !== fwUrl)) {
          failures.push(`${cfg.name} ${lang} fourthwall support amounts wrong: ${JSON.stringify(sup.chips)}`)
        }
        if (/\b(coffee|caf[eé]|cafecito|taza|cup)\b/i.test(sup.note)) {
          failures.push(`${cfg.name} ${lang} fourthwall support note mentions coffee`)
        }
        const supBounds = await checkLidBounds(v.page, 'support', 'top')
        if (supBounds.length) failures.push(`${cfg.name} ${lang} fourthwall support bounds: ${supBounds.join(' | ')}`)
        checks += 5

        if (values.shots && ((cfg.name === 'pc-1440x900' && lang === 'en') || (cfg.name === 'phone-393x851' && lang === 'es'))) {
          await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-support-fourthwall.png`) })
        }

        // 2. Download post-download message: the main button, US$5/US$15/US$30 and any amount go to Fourthwall.
        await v.page.click('[data-tab=download]')
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === 'download' && cds.state.chosen.open > 0.99 && !cds.state.then
        }, { timeout: 20000 })
        await v.wait(300)
        await v.page.click('#get a.main')
        await v.wait(250)

        const dlFw = await v.page.evaluate(() => ({
          hidden: Boolean(document.getElementById('after-download')?.hidden),
          mainText: document.querySelector('#after-download a.after-main')?.textContent?.trim() ?? '',
          mainHref: document.querySelector('#after-download a.after-main')?.getAttribute('href') ?? '',
          chips: [...document.querySelectorAll('#after-download .after-amounts a')].map((a) => ({
            text: a.textContent?.trim() ?? '',
            href: a.getAttribute('href') ?? ''
          }))
        }))
        if (dlFw.hidden || dlFw.mainText !== SAYS[lang].support_card_paypal || dlFw.mainHref !== fwUrl) {
          failures.push(`${cfg.name} ${lang} fourthwall download main wrong: ${JSON.stringify(dlFw)}`)
        }
        if (dlFw.chips.slice(0, 3).map((c) => c.text).join(',') !== 'US$5,US$15,US$30' || dlFw.chips.length !== 4 || dlFw.chips.some((c) => c.href !== fwUrl)) {
          failures.push(`${cfg.name} ${lang} fourthwall download amounts wrong: ${JSON.stringify(dlFw.chips)}`)
        }
        const dlFwBounds = await checkLidBounds(v.page, 'download', 'top')
        if (dlFwBounds.length) failures.push(`${cfg.name} ${lang} fourthwall download bounds: ${dlFwBounds.join(' | ')}`)
        checks += 3

        if (values.shots && ((cfg.name === 'pc-1440x900' && lang === 'en') || (cfg.name === 'phone-393x851' && lang === 'es'))) {
          await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-download-fourthwall.png`) })
        }

        // 3. Clicking Fourthwall main button triggers the same immediate honest Thank You lofi disc.
        await v.page.click('#after-download a.after-main')
        await v.page.waitForFunction(() => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === 'thanks' && cds.state.chosen.open > 0.99 && !cds.state.then
        }, { timeout: 25000 })
        await v.wait(400)
        const fwImm = await v.page.evaluate(() => {
          const { cds } = /** @type {any} */ (window)
          const clicks = /** @type {any[]} */ (/** @type {any} */ (window).__externalClicks)
          const welcome = document.getElementById('thanks-welcome')
          return {
            lastClick: clicks.at(-1),
            welcomeHidden: welcome?.hidden,
            welcomeText: welcome?.textContent?.trim() ?? '',
            albumId: cds.now?.albumId ?? null
          }
        })
        if (!fwImm.lastClick || fwImm.lastClick.defaultPrevented || fwImm.lastClick.href !== `${fwUrl}/`) {
          if (!fwImm.lastClick || fwImm.lastClick.defaultPrevented || !fwImm.lastClick.href.startsWith(fwUrl)) {
            failures.push(`${cfg.name} ${lang} fourthwall immediate click wrong: ${JSON.stringify(fwImm.lastClick)}`)
          }
        }
        if (fwImm.welcomeHidden || !fwImm.welcomeText || /\b(received|confirmed|recibido|confirmado)\b/i.test(fwImm.welcomeText)) {
          failures.push(`${cfg.name} ${lang} fourthwall immediate welcome wrong: "${fwImm.welcomeText}"`)
        }
        if (fwImm.albumId !== 'thanks') failures.push(`${cfg.name} ${lang} fourthwall immediate lofi disc did not play`)
        checks += 3

        if (v.errors.length) failures.push(`${cfg.name} ${lang} E errors: ${v.errors.join('; ')}`)
      } finally {
        await v.close()
      }
    }
  }

  if (failures.length) {
    console.error(`FAIL gracias-check (${failures.length} of ${checks} checks failed):`)
    for (const line of failures) console.error(`  - ${line}`)
    process.exit(1)
  }
  console.log(`ok  gracias-check: all ${checks} browser checks passed`)
}

await runUnitChecks()
if (!values['unit-only']) await runBrowserChecks()
process.exit(0)
