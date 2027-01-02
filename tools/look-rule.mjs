// The rule of docs/look.md, as something a page can be asked: what of it is broken on what is seen now. It runs inside the
// page, so it is one function with nothing from outside. tools/look.mjs goes round every screen and asks it on each.

/** @typedef {{ rule: 'colour' | 'corner' | 'loose' | 'glass' | 'block' | 'chosen' | 'contrast' | 'touch' | 'small' | 'cut', what: string, is: string }} Broken */

/** @param {{ finger: boolean }} how @returns {Broken[]} */
export function broken({ finger }) {
  /** @type {Broken[]} */
  const out = []
  // What was drawn late begins to change only as it is looked at, and at its first instant it still has the colours it had.
  for (const a of document.getAnimations()) if (a.effect?.getComputedTiming().iterations !== Infinity) a.finish()
  const root = getComputedStyle(document.documentElement)
  const probe = document.body.appendChild(document.createElement('i'))
  /** @param {string} css @returns {number[]} red, green, blue and how much */
  const read = (css) => {
    const [r, g, b, a = 1] = (css.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
    return /^color\(srgb/.test(css) ? [r * 255, g * 255, b * 255, a] : [r, g, b, a]
  }
  /** @param {string} name */
  const named = (name) => {
    const says = root.getPropertyValue(name).trim()
    if (!says) return null
    probe.style.color = /^\d/.test(says) ? `rgb(${says})` : says
    return read(getComputedStyle(probe).color)
  }
  const NAMES = ['--page', '--night', '--cream', '--bright', '--ash', '--pink', '--flat', '--ash-flat', '--ink', '--pure', '--panel', '--veil', '--halo', '--shade', '--rim']
  const palette = NAMES.map((name) => ({ name, rgb: named(name) })).filter((c) => c.rgb)
  const near = (/** @type {number[]} */ a, /** @type {number[]} */ b) => [0, 1, 2].every((i) => Math.abs(a[i] - b[i]) < 1.5)
  const pink = /** @type {number[]} */ (named('--pink')), flat = /** @type {number[]} */ (named('--flat')), cream = /** @type {number[]} */ (named('--cream')), rim = /** @type {number[]} */ (named('--rim'))
  probe.remove()

  /** Not the page's: the paper of a book and what is printed on it, and pictures. */
  const NOT = '.text-reader-stage, .text-reader-stage *, canvas, img, video, iframe, script, style, option'
  const seen = /** @type {HTMLElement[]} */ ([...document.body.querySelectorAll('*')]).filter((e) => {
    if (e.matches(NOT) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight
  })
  // With a panel open, what is under it is not asked for: it is not what is looked at, and it may be on its way out.
  const top = [...document.querySelectorAll('dialog[open]')].filter((d) => !d.parentElement?.closest('dialog')).at(-1)
  const here = top ? seen.filter((e) => top.contains(e)) : seen
  const called = (/** @type {Element} */ e) => {
    const own = e.id ? `#${e.id}` : `${e.tagName.toLowerCase()}${e.classList.length ? `.${[...e.classList].join('.')}` : ''}`
    const over = e.id ? null : e.parentElement?.closest('[id]')
    const says = (e.textContent || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 26)
    return `${over ? `#${over.id} ` : ''}${own}${says ? ` "${says}"` : ''}`
  }
  const say = (/** @type {Broken['rule']} */ rule, /** @type {Element} */ e, /** @type {string} */ is, part = '') => void out.push({ rule, what: called(e) + part, is })
  const px = (/** @type {string} */ v) => parseFloat(v) || 0
  const writes = (/** @type {Element} */ e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())
  const colours = (/** @type {string} */ css) => css.match(/(?:rgba?|color|oklab|oklch|lab|lch)\([^)]*\)/g) ?? []

  /** @param {Element} e @param {CSSStyleDeclaration} s @param {string} part */
  function coloursOf(e, s, part) {
    /** @type {[string, string][]} */
    const all = []
    if (part ? s.content !== 'none' && s.content !== '""' && s.content !== 'normal' : writes(e) || e.matches('input:not([type="range"], [type="checkbox"])')) all.push(['letters', s.color], ...colours(s.textShadow).map((c) => /** @type {[string, string]} */ (['shadow of the letters', c])))
    all.push(['background', s.backgroundColor], ...colours(s.backgroundImage).map((c) => /** @type {[string, string]} */ (['background', c])), ...colours(s.boxShadow).map((c) => /** @type {[string, string]} */ (['shadow', c])))
    for (const side of /** @type {const} */ (['Top', 'Right', 'Bottom', 'Left'])) if (px(s[`border${side}Width`]) && s[`border${side}Style`] !== 'none') all.push(['border', s[`border${side}Color`]])
    if (s.outlineStyle !== 'none' && px(s.outlineWidth)) all.push(['ring', s.outlineStyle === 'auto' ? 'rgb(0, 95, 204)' : s.outlineColor])
    if (e instanceof SVGElement && !part && e.matches('path, circle, rect, line, polyline')) for (const c of [s.fill, s.stroke]) if (c !== 'none') all.push(['drawing', c])
    if (e.matches('input[type="range"], input[type="checkbox"], progress') && s.appearance !== 'none') all.push(['control', s.accentColor === 'auto' ? 'rgb(0, 117, 255)' : s.accentColor])
    for (const [of, css] of all) {
      const c = read(css)
      if (c.length < 3 || c[3] === 0) continue
      if (near(c, pink)) {
        if (!(part && of === 'background')) say('block', e, `the pink is only for the block, and it is the ${of}`, part)
      } else if (!palette.some(({ rgb }) => near(c, /** @type {number[]} */ (rgb)))) say('colour', e, `${of} ${css}`, part)
    }
  }

  const PANELS = 'dialog:not(#search-panel), #search-panel .search-card, #note, #tutorial, #waits, .reader-bar, .text-reader-bar, .reader-ask, .reader-note, .reader-number'
  const GLASS = '#views, #media, #close-up, #fresh, #more, #search-button, #surprise, #loudness:not([popover]), #close-up :is(#back, #row-menu)'
  /** What acts on what is played or read: the only thing that is pressed with nothing round it. */
  const ACTS = '#before, #play, #after, #mute, #volume-before, #volume-after, #volume-play, #menu :is(.tbtn, .round), .reader-before, .reader-after, .reader-music'
  /** What has its shape from what it is in: a row, from its card or its list; one of a few to choose from, from the pill they are in together, and its own once it is chosen. */
  const IN = '.set-group *, .set-item, .row-action, summary, #first-languages *, #first-themes *, .choice *, .group *, #views *, #media *, .text-reader-toc *'
  const [pill, sheet, card] = ['--pill', '--sheet', '--card'].map((name) => px(root.getPropertyValue(name)))
  const corners = (/** @type {CSSStyleDeclaration} */ s, /** @type {DOMRect} */ r) => [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map((v) => (v.includes('%') ? (px(v) / 100) * Math.min(r.width, r.height) : px(v)))
  for (const e of here) {
    const s = getComputedStyle(e)
    const r = e.getBoundingClientRect()
    coloursOf(e, s, '')
    for (const part of ['::before', '::after']) {
      const p = getComputedStyle(e, part)
      if (p.content !== 'none' && p.content !== 'normal' && p.display !== 'none' && p.visibility !== 'hidden') coloursOf(e, p, part)
    }
    if (s.backdropFilter !== 'none') say('glass', e, `backdrop-filter ${s.backdropFilter}`)

    // --- Corners: a pill for what is pressed, a row of a list as its card, a panel as a panel ---
    const half = Math.min(r.width, r.height) / 2
    if (e.matches('button, a.solid, input[type="text"], input:not([type])')) {
      const all = corners(s, r)
      const row = e.closest('.set-group') !== null || (e.matches('.set-item') && e.closest('.narrow') !== null)
      const good = all.every((c) => c >= half - 1 || (row && (c < 1 || Math.abs(c - card) < 1)))
      if (!good) say('corner', e, `${all.map((c) => c.toFixed(0)).join(' ')} on ${r.width.toFixed(0)}x${r.height.toFixed(0)}: a button is a pill`)
    }
    // --- What is pressed: glass leaves or opens, loose acts on what is played or read, and a word is a pill with a line, full once it is on ---
    if (e.matches('button, a[href], summary') && !e.matches(IN) && !(e.matches('a') && s.display === 'inline')) {
      const glassy = e.matches('[data-glazed]') || colours(s.boxShadow).some((c) => near(read(c), rim))
      const much = read(s.backgroundColor)[3]
      const lined = colours(s.boxShadow).some((c) => read(c)[3] > 0)
      const word = [e, ...e.querySelectorAll('span')].some((part) => writes(part) && part.getClientRects().length)
      if (e.matches(ACTS)) {
        if (glassy) say('glass', e, 'it acts on what is played or read, and that is loose: glass is for what leaves or opens')
      } else if (word && e.closest(`${PANELS}, #close-up`)) {
        if (glassy || much < 1 && (much > 0 || !lined)) say('glass', e, `a word in a panel is a pill with a line, or full once it is on, and this one ${glassy ? 'is glass' : much ? 'is grey, as if it could not be pressed' : 'has nothing'}`)
      } else if (!much && !glassy && !lined) say('loose', e, 'it is pressed, and has nothing round it')
      else if (!writes(e) && e.childElementCount === 1 && e.firstElementChild?.matches('svg') && Math.abs(r.width - r.height) > 1) say('loose', e, `${r.width.toFixed(0)}x${r.height.toFixed(0)}: a drawing that is pressed is in a circle`)
    }
    const panel = e.matches(PANELS) && !(e.matches('dialog') && e.parentElement?.closest('dialog'))
    if (panel) {
      const all = corners(s, r)
      const whole = r.width >= innerWidth - 1 && r.height >= innerHeight - 1
      if (!all.every((c) => Math.abs(c - sheet) < 1 || c >= Math.min(half, pill) - 1 || (whole && c === 0))) say('corner', e, `${all.join(' ')}: a panel has ${sheet || 'no name for its corner'}`)
      const ground = read(s.backgroundColor)
      if (ground[3] < 1 || Number(s.opacity) < 1) say('glass', e, `a panel is solid, and what is behind shows: ${s.backgroundColor}, opacity ${s.opacity}`)
      else if (!near(ground, flat)) say('glass', e, `a panel has the colour of the panels, and this is ${s.backgroundColor}`)
    }
    if (e.matches('.set-group, .card')) {
      const all = corners(s, r)
      if (!all.every((c) => Math.abs(c - card) < 1)) say('corner', e, `${all.join(' ')}: a card has ${card || 'no name for its corner'}`)
    }
    if (e.matches('kbd, input[type="checkbox"]')) {
      const c = corners(s, r)[0] / px(s.fontSize)
      if (Math.abs(c - 0.35) > 0.06) say('corner', e, `${c.toFixed(2)} of its letters: a key and a tick have 0.35`)
    }
  }
  // What is over the shelf is glass, and only that.
  if (document.body.classList.contains('glass') && !top) for (const e of here) if (e.matches(GLASS) && read(getComputedStyle(e).backgroundColor)[3] > 0) say('glass', e, 'over the shelf the glass is the only ground')

  // --- The block: where one is. The pill: what is chosen ---
  const MAY = '#views button[aria-pressed="true"], #media button[aria-pressed="true"], #menu .shows button[aria-pressed="true"], #first-languages button[aria-pressed="true"], #settings .set-item[aria-current="page"] .row-title, .text-reader-toc .current'
  /** @type {Element[]} */
  const blocks = []
  for (const e of here) {
    for (const part of ['::before', '::after']) {
      const p = getComputedStyle(e, part)
      if (p.content === 'none' || p.display === 'none' || p.visibility === 'hidden' || !near(read(p.backgroundColor), pink) || read(p.backgroundColor)[3] === 0) continue
      blocks.push(e)
      if (!e.matches(MAY)) say('block', e, 'the block is only for where one is: the medium, the view, the section, the language of the first start, the chapter', part)
      const [w, h] = [px(p.width), px(p.height)]
      if (Math.abs(w / h - 3.4) > 0.15) say('block', e, `${(w / h).toFixed(2)} times as wide as high, and the book of the logo is 3.4`, part)
      const m = new DOMMatrix(p.transform === 'none' ? '' : p.transform)
      const turned = (Math.atan2(m.b, m.a) * 180) / Math.PI
      if (Math.abs(turned + 7) > 0.2) say('block', e, `turned ${turned.toFixed(1)} degrees, and the book of the logo is at -7`, part)
      const ground = read(getComputedStyle(e.closest('button') ?? e).backgroundColor)
      if (ground[3] > 0) say('block', e, `there is ${getComputedStyle(e.closest('button') ?? e).backgroundColor} behind it`, part)
      // Where it is: another one like it is put there, which can be measured.
      const twin = document.createElement('span')
      for (const name of ['position', 'top', 'right', 'bottom', 'left', 'width', 'height', 'margin', 'translate']) twin.style.setProperty(name, p.getPropertyValue(name))
      if (part === '::before') e.prepend(twin)
      else e.append(twin)
      // Its own place goes with where it would be in the line: only what was not left to the line is kept.
      const from = [...e.getAnimations()].length ? null : twin.getBoundingClientRect()
      twin.remove()
      const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
      let text = walk.nextNode()
      while (text && !text.textContent?.trim()) text = walk.nextNode()
      if (from && text) {
        const range = document.createRange()
        const at = /** @type {string} */ (text.textContent).search(/\S/)
        range.setStart(text, at)
        range.setEnd(text, at + 1)
        const letter = range.getBoundingClientRect(), size = px(getComputedStyle(/** @type {Element} */ (text.parentElement)).fontSize)
        const aside = (from.left - letter.left) / size, up = (letter.top + letter.height / 2 - (from.top + from.height / 2)) / size
        if (Math.abs(aside) > 0.16) say('block', e, `begins ${aside.toFixed(2)} letters from the first one`, part)
        if (up < 0.5 || up > 1.05) say('block', e, `is ${up.toFixed(2)} letters over the middle of the first one, and it rests on it: 0.5 to 1`, part)
      }
    }
  }
  const most = top ? 1 : 2
  if (blocks.length > most) say('block', blocks[most], `${blocks.length} blocks are seen at once, and there are ${most} at most`)
  for (const e of here) {
    if (!e.matches('.choice button[aria-pressed="true"], .group button[aria-pressed="true"]') || e.matches(MAY)) continue
    const s = getComputedStyle(e)
    if (!near(read(s.backgroundColor), cream) || read(s.backgroundColor)[3] < 1) say('chosen', e, `what is chosen is a full pill, and its ground is ${s.backgroundColor}`)
  }

  // --- It is read, touched and whole ---
  const light = (/** @type {number[]} */ c) => [0.2126, 0.7152, 0.0722].reduce((sum, part, i) => { const v = c[i] / 255; return sum + part * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) }, 0)
  const mix = (/** @type {number[]} */ over, /** @type {number[]} */ under) => [0, 1, 2].map((i) => over[i] * over[3] + under[i] * (1 - over[3])).concat(1)
  for (const e of here) {
    const s = getComputedStyle(e)
    const field = e.matches('input[placeholder]') && !(/** @type {HTMLInputElement} */ (e).value)
    if ((writes(e) || field) && !e.closest('[disabled], [aria-disabled="true"], .bare #guides')) {
      /** @type {number[][]} */
      const grounds = []
      let solid = false
      let much = 1
      for (let up = /** @type {Element | null} */ (e); up && !solid; up = up.parentElement) {
        const g = getComputedStyle(up)
        much *= Number(g.opacity)
        const c = read(g.backgroundColor)
        if (c[3] > 0) grounds.push(c)
        solid = c[3] === 1
      }
      // Over the shelf there is no ground of the page: tools/look.mjs measures that on the picture.
      if (solid) {
        const ground = grounds.reduceRight((under, over) => mix(over, under), [0, 0, 0, 1])
        const ink = read(field ? getComputedStyle(e, '::placeholder').color : s.color)
        const [a, b] = [light(mix([ink[0], ink[1], ink[2], ink[3] * much], ground)), light(ground)].sort((a, b) => b - a)
        const contrast = (a + 0.05) / (b + 0.05)
        if (contrast < 4.5) say('contrast', e, `${contrast.toFixed(2)} to 1, and 4.5 is asked`)
      }
    }
    if (e.matches('button, a[href], input, summary')) {
      const r = (e.matches('label input') ? /** @type {Element} */ (e.closest('label')) : e).getBoundingClientRect()
      const inText = e.matches('a[href]') && getComputedStyle(e).display === 'inline'
      if (finger && !inText && Math.min(r.width, r.height) < 43.5) say('touch', e, `${r.width.toFixed(0)}x${r.height.toFixed(0)}, and a finger asks for 44`)
      // What slides to the side is seen by sliding it.
      let slides = false
      for (let up = e.parentElement; up && !slides; up = up.parentElement) slides = /auto|scroll/.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth + 1 && !up.matches('dialog, .menu-pages, .set-pages')
      if (!slides && (r.right > innerWidth + 1 || r.left < -1)) say('cut', e, 'it goes out of the screen')
      // What rolls is seen by rolling it.
      let rolls = false
      for (let up = e.parentElement; up && !rolls; up = up.parentElement) rolls = /auto|scroll/.test(getComputedStyle(up).overflowY) && up.scrollHeight > up.clientHeight + 1
      if (!rolls && r.height && (r.top < -1 || r.bottom > innerHeight + 1)) say('cut', e, 'it goes over or under the screen')
      if (e.matches('button') && e.scrollWidth > e.clientWidth + 2) say('cut', e, `${e.scrollWidth} of words in ${e.clientWidth}`)
    }
  }
  // What the buttons of a controller do is read from a sofa.
  for (const e of here) {
    if (!e.matches('#disc-pad-hint, .view-pad-hint, .menu-pad-hint, .menu-prompts')) continue
    const [size, r] = [px(getComputedStyle(e).fontSize), e.getBoundingClientRect()]
    if (size < 13) say('small', e, `${size.toFixed(1)} px, and what a controller does has 13 at the least`)
    let [from, to] = [0, innerWidth]
    for (let up = e.parentElement; up; up = up.parentElement) {
      if (getComputedStyle(up).overflowX === 'visible') continue
      const box = up.getBoundingClientRect()
      ;[from, to] = [Math.max(from, box.left), Math.min(to, box.right)]
    }
    if (r.left < from - 1 || r.right > to + 1) say('cut', e, `it is from ${r.left.toFixed(0)} to ${r.right.toFixed(0)}, and is seen from ${from.toFixed(0)} to ${to.toFixed(0)}`)
  }
  // What is over the shelf has each its own place.
  const over = top ? [] : here.filter((e) => e.matches('#views, #media, #more, #search-button, #surprise, #fresh, #close-up, #note.on, #waits.on, #tutorial, #disc-pad-hint, .view-pad-hint, .menu-pad-hint'))
  over.forEach((e, i) => {
    const a = e.getBoundingClientRect()
    for (const other of over.slice(i + 1)) {
      if (e.contains(other) || other.contains(e)) continue
      const b = other.getBoundingClientRect()
      const [wide, high] = [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)]
      if (wide > 1 && high > 1) say('cut', e, `it is ${wide.toFixed(0)}x${high.toFixed(0)} over ${called(other)}`)
    }
  })
  return out
}

/** What the keyboard gets to and does not say so: its ring is not there, is cut, or is not told from what is round it. In the page, as `broken`. @returns {string[]} */
export function unringed() {
  const read = (/** @type {string} */ css) => { const [r, g, b, a = 1] = (css.match(/-?[\d.]+/g) ?? []).map(Number); return [r, g, b, a] }
  const light = (/** @type {number[]} */ c) => [0.2126, 0.7152, 0.0722].reduce((sum, part, i) => { const v = c[i] / 255; return sum + part * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) }, 0)
  const top = [...document.querySelectorAll('dialog[open]')].filter((d) => !d.parentElement?.closest('dialog')).at(-1) ?? document.body
  const was = /** @type {HTMLElement | null} */ (document.activeElement)
  const out = []
  for (const e of /** @type {NodeListOf<HTMLElement>} */ (top.querySelectorAll('button, a[href], input, summary, [tabindex="0"]:not(canvas)'))) {
    if (e.matches('[disabled], .text-reader-stage *') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || e.tabIndex < 0) continue
    e.focus({ preventScroll: false })
    if (document.activeElement !== e) continue // it is not for the keyboard now
    const s = getComputedStyle(e)
    const says = `${e.id ? `#${e.id}` : e.className || e.tagName} "${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 24)}"`
    const wide = parseFloat(s.outlineWidth)
    if (s.outlineStyle === 'none' || wide < 2) { out.push(`${says}: no ring`); continue }
    const [ring, r] = [parseFloat(s.outlineOffset) + wide, e.getBoundingClientRect()]
    let ground = null
    for (let up = e.parentElement; up; up = up.parentElement) {
      const o = getComputedStyle(up), b = up.getBoundingClientRect()
      if (o.overflowX !== 'visible' && up !== document.body && up !== document.documentElement) {
        if (r.left - ring < b.left - 0.5 || r.right + ring > b.right + 0.5) out.push(`${says}: its ring is cut at the side`)
        if (up.scrollHeight <= up.clientHeight + 1 && (r.top - ring < b.top - 0.5 || r.bottom + ring > b.bottom + 0.5)) out.push(`${says}: its ring is cut over or under`)
      }
      ground ??= read(o.backgroundColor)[3] === 1 ? read(o.backgroundColor) : null
    }
    // Inside the thing itself, the ring is on its own ground.
    if (parseFloat(s.outlineOffset) < 0 && read(s.backgroundColor)[3] === 1) ground = read(s.backgroundColor)
    if (ground) {
      const [a, b] = [light(read(s.outlineColor)), light(ground)].sort((a, b) => b - a)
      if ((a + 0.05) / (b + 0.05) < 3) out.push(`${says}: its ring is ${((a + 0.05) / (b + 0.05)).toFixed(1)} to 1`)
    }
  }
  if (was && was !== document.body) was.focus()
  else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  return [...new Set(out)]
}

/** The letters as large as the telephone's own setting makes them: a WebView does it to all of them, and not to what is round them. In the page. @param {number} times */
export async function enlarge(times) {
  const own = /** @type {Set<string>} */ (/** @type {any} */ (window).enlarged ??= new Set())
  for (const link of /** @type {NodeListOf<HTMLLinkElement>} */ (document.querySelectorAll('link[rel="stylesheet"]'))) {
    if (own.has(link.href)) continue
    own.add(link.href)
    const css = (await (await fetch(link.href)).text()).replace(/@font-face\s*\{[^}]*\}/g, '')
      .replace(/font-size:\s*([^;}]+?)( !important)?(?=\s*[;}])/g, (all, size, strong = '') => (/^[\d.]+(em|%)$|inherit/.test(size) ? all : `font-size: calc((${size}) * ${times})${strong}`))
      .replace(/(font:\s*(?:\d+ )?)((?:clamp|max|min|calc)\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)|var\(--[\w-]+\)|[\d.]+(?:px|rem))(?=\s*\/)/g, (_, before, size) => `${before}calc((${size}) * ${times})`)
    const sheet = new CSSStyleSheet() // what the page's own rules let in
    sheet.replaceSync(css)
    document.adoptedStyleSheets.push(sheet)
  }
}
