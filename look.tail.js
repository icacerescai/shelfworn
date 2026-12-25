
// Not to be merged: says in the telephone's log, and in a line on the page, what the page knows of its buttons.
{
  const line = document.body.appendChild(document.createElement('div'))
  line.style.cssText = 'position:fixed;left:50%;top:22%;transform:translateX(-50%);z-index:99;pointer-events:none;font:12px monospace;color:#fff;background:#000'
  let taps = 0
  const { cds } = /** @type {any} */ (window)
  const look = (/** @type {string} */ why) => {
    const of = (/** @type {string} */ id) => {
      const e = /** @type {HTMLElement} */ (document.getElementById(id))
      const [css, box] = [getComputedStyle(e), e.getBoundingClientRect()]
      return `${id}:${e.hidden ? 'hidden' : 'there'},${css.opacity},${css.display},${css.visibility},${[box.left, box.top, box.width, box.height].map(Math.round)}`
    }
    line.textContent = `taps ${taps} hud ${cds.hud.shown() ? 'yes' : 'no'}`
    console.log(`LOOK ${Math.round(performance.now())} ${why} hud=${cds.hud.shown()} body="${document.body.className}" out=${Boolean(cds.state.chosen)} open=${cds.state.chosen?.open ?? '-'} ${of('more')} ${of('close-up')} moves=${document.getAnimations().length} dialogs=${document.querySelectorAll('dialog[open]').length} glimpses=${JSON.stringify(cds.glimpses?.() ?? null)} view=${innerWidth}x${innerHeight}`)
  }
  for (const what of ['pointerdown', 'pointerup', 'pointercancel']) addEventListener(what, (e) => {
    const { target, clientX, clientY } = /** @type {PointerEvent} */ (e)
    if (what === 'pointerdown') taps++
    look(`${what} ${/** @type {Element} */ (target).id || /** @type {Element} */ (target).tagName} ${Math.round(clientX)},${Math.round(clientY)}`)
    if (what !== 'pointerdown') for (const ms of [0, 100, 500, 1500, 4000]) setTimeout(() => look(`+${ms}`), ms)
  }, true)
  new MutationObserver(() => look('class')).observe(document.body, { attributes: true, attributeFilter: ['class'] })
  addEventListener('error', (e) => console.log('LOOK error', e.message, e.lineno))
  addEventListener('unhandledrejection', (e) => console.log('LOOK refused', String(e.reason)))
  document.getElementById('stage')?.addEventListener('webglcontextlost', () => console.log('LOOK card lost'))
}
