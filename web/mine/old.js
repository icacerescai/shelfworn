// For a browser that cannot even read mine.js, which would leave a button that does nothing. So this one is written as they were
// years ago, and is not made smaller.
(function () {
  /** @param {string} id @param {boolean} hidden */
  function hide(id, hidden) {
    var e = document.getElementById(id)
    if (e) e.hidden = hidden
  }
  function cannot() {
    hide('cannot', false)
    hide('main', true)
    var sample = document.getElementById('sample')
    if (sample) sample.className = ''
  }
  if (!('noModule' in document.createElement('script'))) document.addEventListener('DOMContentLoaded', cannot)
  // The page tells its own failures once it runs: from then on this one is not needed.
  addEventListener('error', function (e) {
    var from = e.filename || (e.target instanceof HTMLScriptElement ? e.target.src : '')
    if (!('mineRuns' in window) && /\/mine\.js/.test(from)) cannot()
  }, true)
})()
