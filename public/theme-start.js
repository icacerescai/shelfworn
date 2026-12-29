/* global document, localStorage, matchMedia */
// The page is dark or light from its first picture, before anything else has come: src/theme.js goes on from here. It waits for nothing.
{
  let theme = null
  try {
    theme = localStorage.getItem('theme')
  } catch { /* it keeps nothing: dark */ }
  if (theme === 'light' || (theme === 'system' && matchMedia('(prefers-color-scheme: light)').matches)) {
    document.documentElement.dataset.theme = 'light'
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#e6d6ab')
  }
}
