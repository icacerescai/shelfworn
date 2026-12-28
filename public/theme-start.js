/* global CSSStyleSheet, URLSearchParams, document, location */
// A trial (src/theme.js): with ?theme=light the page is cream from its first picture, before anything else has come. It waits for nothing.
if (new URLSearchParams(location.search).get('theme') === 'light') {
  const first = new CSSStyleSheet()
  first.replaceSync('html, body { background: #e6d6ab !important }')
  document.adoptedStyleSheets = [first]
}
