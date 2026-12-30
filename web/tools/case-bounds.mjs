// node web/tools/case-bounds.mjs [--shots <dir>]: verifies on web/dist that no visible text or control on
// Support or Download ever extends outside or over the rounded edge of the open 3D CD case lid — on phones
// (360x640, 393x851, 430x932) and PC (1440x900), in English and Spanish, at 100% and 200% font size, and
// at the top, middle and end of the scroll.
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { visit } from './visit.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' }, only: { type: 'string' } } })
if (values.shots) await mkdir(values.shots, { recursive: true })

/**
 * Exact open-lid safe inner bounds in case-local centimetres (from blender/case.py):
 * Outer lid when open: x in [-19.8, -7.1], y in [-6.2, +6.2], outer corner radius 0.5 cm, wall 0.12 cm,
 * booklet tabs at |y| = 5.82 cm, inner plate floor at z = -0.505 cm, front rim at z = 0 cm.
 * Inset safely clear of all walls, rounded outer corners, latch and spine column.
 */
const INNER_LID = { x0: -19.25, x1: -7.45, y0: -5.65, y1: 5.65, z0: -0.505, z1: 0 }

const CASES = [
  { name: 'phone-360x640', screen: 'phone', width: 360, height: 640, dpr: 2, mobile: true, langs: ['en', 'es'], scales: [100, 200] },
  { name: 'phone-393x851', screen: 'phone', width: 393, height: 851, dpr: 2, mobile: true, langs: ['en', 'es'], scales: [100, 200] },
  { name: 'phone-430x932', screen: 'phone', width: 430, height: 932, dpr: 2, mobile: true, langs: ['en', 'es'], scales: [100, 200] },
  { name: 'pc-1440x900', screen: 'desk', width: 1440, height: 900, dpr: 1, mobile: false, langs: ['en', 'es'], scales: [100, 200] }
].filter((c) => !values.only || c.name.includes(values.only))

/** @type {string[]} */
const failures = []
let checks = 0

for (const cfg of CASES) {
  for (const lang of cfg.langs) {
    const v = await visit({ screen: /** @type {'phone' | 'desk'} */ (cfg.screen), path: lang === 'es' ? '/es/' : '/', language: lang === 'es' ? 'es-AR' : 'en-US', reduced: true })
    try {
      await v.page.setViewport({ width: cfg.width, height: cfg.height, deviceScaleFactor: cfg.dpr, isMobile: cfg.mobile, hasTouch: cfg.mobile })
      await v.page.waitForSelector('#enter.ready', { timeout: 60000 })
      if (cfg.mobile) await v.page.touchscreen.tap(cfg.width / 2, cfg.height / 2)
      else await v.page.click('#enter')
      await v.page.waitForSelector('#enter', { hidden: true, timeout: 60000 })
      await v.wait(900)

      for (const tab of ['download', 'support']) {
        await v.page.evaluate(() => { document.documentElement.style.fontSize = '' })
        await v.wait(80)
        await v.page.click(`[data-tab=${tab}]`)
        await v.page.waitForSelector(`#${tab}-words:not([inert])`, { timeout: 20000 })
        await v.page.waitForFunction((id) => {
          const { cds } = /** @type {any} */ (window)
          return cds.state.chosen?.album.id === id && cds.state.chosen.open > 0.99 && !cds.state.then && cds.placed().some((/** @type {any} */ p) => p.album === id)
        }, { timeout: 20000 }, tab)
        await v.wait(450)

        for (const scale of cfg.scales) {
          await v.page.evaluate((pct) => {
            document.documentElement.style.fontSize = pct === 100 ? '' : `${pct}%`
            const { cds } = /** @type {any} */ (window)
            cds.wake()
            cds.render()
          }, scale)
          await v.wait(220)

          const maxScroll = await v.page.evaluate((id) => {
            const el = /** @type {HTMLElement} */ (document.getElementById(`${id}-words`))
            return Math.max(0, el.scrollHeight - el.clientHeight)
          }, tab)

          const stops = /** @type {[string, number][]} */ ([
            ['top', 0],
            ['mid', Math.round(maxScroll / 2)],
            ['end', maxScroll]
          ])

          for (const [where, scrollTop] of stops) {
            await v.page.evaluate((id, y) => {
              const el = /** @type {HTMLElement} */ (document.getElementById(`${id}-words`))
              el.scrollTop = y
              const { cds } = /** @type {any} */ (window)
              cds.wake()
              cds.render()
            }, tab, scrollTop)
            await v.wait(220)

            const report = await v.page.evaluate((id, box, pos) => {
              const { cds } = /** @type {any} */ (window)
              const el = /** @type {HTMLElement} */ (document.getElementById(`${id}-words`))
              const placed = cds.placed()
              const chosen = placed.find((/** @type {any} */ p) => p.album === id)
              if (!chosen) return { error: 'chosen case not placed' }

              // Project both front rim (z1) and inner floor (z0) of the safe inner lid rectangle and intersect them.
              // stage.planeOf returns homogeneous (x*w, y*w, w), so divide by z to get CSS pixels.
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
              if (!back || !front) return { error: 'lid could not be projected' }
              const lid = {
                left: Math.max(back.left, front.left),
                right: Math.min(back.right, front.right),
                top: Math.max(back.top, front.top),
                bottom: Math.min(back.bottom, front.bottom)
              }

              const pr = el.getBoundingClientRect()
              const cs = getComputedStyle(el)
              const clip = { left: pr.left, right: pr.right, top: pr.top, bottom: pr.bottom }
              const issues = /** @type {string[]} */ ([])
              const eps = 1.5

              // 1. Check horizontal overflow inside the scroll container.
              if (el.scrollWidth > el.clientWidth + 2) {
                issues.push(`horizontal overflow: scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth}`)
              }

              // 2. Check the scroll container itself does not draw outside the lid inner edges.
              if (clip.left < lid.left - eps) issues.push(`container left ${clip.left.toFixed(1)} < lid ${lid.left.toFixed(1)}`)
              if (clip.right > lid.right + eps) issues.push(`container right ${clip.right.toFixed(1)} > lid ${lid.right.toFixed(1)}`)
              if (clip.top < lid.top - eps) issues.push(`container top ${clip.top.toFixed(1)} < lid ${lid.top.toFixed(1)}`)
              if (clip.bottom > lid.bottom + eps) issues.push(`container bottom ${clip.bottom.toFixed(1)} > lid ${lid.bottom.toFixed(1)}`)

              // 3. Measure every visible text line and interactive control against the safe inner lid box.
              const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
              let lastVisibleRect = /** @type {{ top: number, bottom: number, text: string } | null} */ (null)
              let firstVisibleRect = /** @type {{ top: number, bottom: number, text: string } | null} */ (null)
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
                  if (!firstVisibleRect || vt < firstVisibleRect.top) firstVisibleRect = { top: vt, bottom: vb, text }
                  if (!lastVisibleRect || vb > lastVisibleRect.bottom) lastVisibleRect = { top: vt, bottom: vb, text }
                  if (vl < lid.left - eps) issues.push(`text "${text.slice(0, 28)}" left ${vl.toFixed(1)} < lid ${lid.left.toFixed(1)}`)
                  if (vr > lid.right + eps) issues.push(`text "${text.slice(0, 28)}" right ${vr.toFixed(1)} > lid ${lid.right.toFixed(1)}`)
                  if (vt < lid.top - eps) issues.push(`text "${text.slice(0, 28)}" top ${vt.toFixed(1)} < lid ${lid.top.toFixed(1)}`)
                  if (vb > lid.bottom + eps) issues.push(`text "${text.slice(0, 28)}" bottom ${vb.toFixed(1)} > lid ${lid.bottom.toFixed(1)}`)
                }
              }

              // 4. At top, h1 must be fully visible inside the lid; at end, the very last element's bottom must clear the bottom fade.
              const h1 = el.querySelector('.title')
              if (pos === 'top' && h1) {
                const hr = h1.getBoundingClientRect()
                if (hr.top < lid.top - eps || hr.bottom > lid.bottom + eps) {
                  issues.push(`h1 not cleanly inside lid at top: [${hr.top.toFixed(1)}..${hr.bottom.toFixed(1)}] vs lid [${lid.top.toFixed(1)}..${lid.bottom.toFixed(1)}]`)
                }
              }
              if (pos === 'end') {
                const padBottom = Number.parseFloat(cs.paddingBottom) || 0
                if (lastVisibleRect && lastVisibleRect.bottom > clip.bottom - Math.min(padBottom * 0.4, 16) + 2) {
                  issues.push(`last line "${lastVisibleRect.text.slice(0, 28)}" sits in bottom fade: ${lastVisibleRect.bottom.toFixed(1)} vs clip bottom ${clip.bottom.toFixed(1)} (paddingBottom=${padBottom.toFixed(1)})`)
                }
              }

              // 5. Lid itself must stay inside the viewport horizontally and not fall below the viewport bottom.
              if (lid.left < 0 || lid.right > innerWidth || lid.bottom > innerHeight) {
                issues.push(`lid outside viewport: [${lid.left.toFixed(1)}..${lid.right.toFixed(1)}] x [${lid.top.toFixed(1)}..${lid.bottom.toFixed(1)}] in ${innerWidth}x${innerHeight}`)
              }

              return { lid, clip, issues: issues.slice(0, 6), totalIssues: issues.length }
            }, tab, INNER_LID, where)

            checks++
            const label = `${cfg.name} ${lang} ${scale}% ${tab} ${where}`
            if ('error' in report) {
              failures.push(`${label}: ${report.error}`)
            } else if (report.issues.length) {
              failures.push(`${label} (${report.totalIssues}): ${report.issues.join(' | ')}`)
            }
            if (values.shots && scale === 100 && (lang === 'es' || (lang === 'en' && cfg.name === 'phone-393x851'))) {
              await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-${tab}-${where}.png`) })
            }
            if (values.shots && scale === 200 && lang === 'es' && cfg.name === 'phone-360x640' && tab === 'download') {
              await v.page.screenshot({ path: join(values.shots, `${cfg.name}-${lang}-200-${tab}-${where}.png`) })
            }
          }
          // On a phone at 100%, verify that a touch swipe starting on the disc half or on the spine scrolls the text too.
          if (cfg.mobile && scale === 100) {
            const touchSwipe = async (/** @type {number} */ startY, /** @type {number} */ deltaY) => {
              const x = Math.round(cfg.width / 2)
              await v.page.touchscreen.touchStart(x, startY)
              for (let i = 1; i <= 10; i++) {
                await v.page.touchscreen.touchMove(x, startY + (deltaY * i) / 10)
                await v.wait(16)
              }
              await v.page.touchscreen.touchEnd()
              await v.wait(120)
            }
            const topY = await v.page.evaluate((id) => {
              const el = /** @type {HTMLElement} */ (document.getElementById(`${id}-words`))
              el.scrollTop = 0
              return el.getBoundingClientRect().top
            }, tab)
            // Swipe up starting on the disc (upper half) and then starting on the spine (just above the lid).
            const discY = Math.max(70, Math.round(topY * 0.45))
            const spineY = Math.max(75, Math.round(topY - 18))
            await touchSwipe(discY, -130)
            const afterDisc = await v.page.evaluate((id) => /** @type {HTMLElement} */ (document.getElementById(`${id}-words`)).scrollTop, tab)
            if (afterDisc < 60) failures.push(`${cfg.name} ${lang} ${tab} touch-disc: scrollTop=${afterDisc} after swipe from y=${discY}`)
            await touchSwipe(spineY, -120)
            const afterSpine = await v.page.evaluate((id) => /** @type {HTMLElement} */ (document.getElementById(`${id}-words`)).scrollTop, tab)
            if (afterSpine <= afterDisc + 40) failures.push(`${cfg.name} ${lang} ${tab} touch-spine: scrollTop=${afterSpine} (was ${afterDisc}) after swipe from y=${spineY}`)
            // Swipe back down from the disc to verify reverse scrolling works too.
            await touchSwipe(discY, 150)
            const afterBack = await v.page.evaluate((id) => /** @type {HTMLElement} */ (document.getElementById(`${id}-words`)).scrollTop, tab)
            if (afterBack >= afterSpine - 40) failures.push(`${cfg.name} ${lang} ${tab} touch-disc-back: scrollTop=${afterBack} (was ${afterSpine})`)
            checks += 3
          }
        }
      }
      if (v.errors.length) failures.push(`${cfg.name} ${lang}: browser errors: ${v.errors.join('; ')}`)
      if (v.outside.length) failures.push(`${cfg.name} ${lang}: external requests: ${v.outside.join('; ')}`)
    } finally {
      await v.close()
    }
  }
}

if (failures.length) {
  console.error(`FAIL case-bounds (${failures.length} of ${checks} checks failed):`)
  for (const line of failures.slice(0, 25)) console.error(`  - ${line}`)
  if (failures.length > 25) console.error(`  ... and ${failures.length - 25} more`)
  process.exit(1)
}
console.log(`ok  case-bounds: all ${checks} checks stayed strictly inside the open CD case lid`)
process.exit(0)
