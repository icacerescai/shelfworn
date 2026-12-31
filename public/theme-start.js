/* global document, localStorage, matchMedia, window */
// The page is dark or light from its first picture, before anything else has come: src/theme.js goes on from here. It waits for nothing.
// Who installs it now begins with `data-first`, and it is kept as if it were chosen. Who had it before and never chose goes on in the dark.
// The program for Windows knows which of the two it is (desktop/ground.mjs); anywhere else it is new where nothing was ever kept.
{
  let theme = null
  try {
    theme = localStorage.getItem('theme')
    if (theme === null) {
      const said = window.shelfworn?.theme
      theme = said === undefined && !localStorage.length ? document.currentScript.dataset.first ?? null : said ?? null
      if (theme) localStorage.setItem('theme', theme)
    }
  } catch { /* it keeps nothing: the page's usual one */ }
  theme ??= document.documentElement.dataset.usual // the site says light
  if (theme === 'light' || (theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches)) {
    document.documentElement.dataset.theme = 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#e6d6ab')
  }
}
