// What the window does when the page's own process dies: it opens the page again, but not for ever.

/** Three falls in five minutes are not bad luck: a slow PC takes most of a minute to open and fall. */
const [MOST, WHILE] = [3, 5 * 60000]

/** Whether to stop opening it again. One fall each now and then never adds up. @param {number[]} falls when each was, in milliseconds, the last one now */
export const tooMany = (falls) => falls.filter((at) => at > falls[falls.length - 1] - WHILE).length >= MOST

const SAYS = {
  en: { text: 'Shelfworn closed several times in a row. Your collection, your settings and your place in each volume are kept.', again: 'Try again' },
  es: { text: 'Shelfworn se cerró varias veces seguidas. Tu colección, tus ajustes y tu lugar en cada tomo están guardados.', again: 'Probar de nuevo' }
}
/** A page with nothing of the other one in it, that says so and goes back to it when asked. @param {string} address @param {string} locale */
export function fallenPage(address, locale) {
  const lang = locale.startsWith('es') ? 'es' : 'en'
  const { text, again } = SAYS[lang]
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html lang="${lang}"><title>Shelfworn</title><style>
body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:28px;background:#000;color:#f4ecdf;font:18px/1.5 system-ui,sans-serif;text-align:center}
p{max-width:30em;margin:0 24px}a{padding:12px 28px;border-radius:99px;background:#f4ecdf;color:#111;text-decoration:none;font-weight:600}a:focus-visible{outline:3px solid #e4589b;outline-offset:4px}
</style><p>${text}</p><a href="${address}/" autofocus>${again}</a>`)}`
}
