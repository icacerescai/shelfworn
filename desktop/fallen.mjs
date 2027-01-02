// What the window does when the page's own process dies: it opens the page again, but not for ever.
import { CREAM, NIGHT } from '../src/theme.js'

/** Three falls in five minutes are not bad luck: a slow PC takes most of a minute to open and fall. */
const [MOST, WHILE] = [3, 5 * 60000]

/** Whether to stop opening it again. One fall each now and then never adds up. @param {number[]} falls when each was, in milliseconds, the last one now */
export const tooMany = (falls) => falls.filter((at) => at > falls[falls.length - 1] - WHILE).length >= MOST

const SAYS = {
  en: { text: 'Shelfworn closed several times in a row.', again: 'Try again' },
  es: { text: 'Shelfworn se cerró varias veces seguidas.', again: 'Probar de nuevo' },
  ja: { text: 'Shelfworn が何度も続けて予期せず終了しました。', again: '再試行' }
}
/** A page with nothing of the other one in it, that says so and goes back to it when asked. @param {string} address @param {string} locale @param {string} [ground] what the window is painted with */
export function fallenPage(address, locale, ground = NIGHT) {
  const lang = /** @type {(keyof typeof SAYS)[]} */ (Object.keys(SAYS)).find((to) => locale.startsWith(to)) ?? 'en'
  const { text, again } = SAYS[lang]
  const [ink, on] = ground === CREAM ? ['#1c1722', '#f2e8cb'] : ['#f5ebdd', NIGHT]
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html lang="${lang}"><title>Shelfworn</title><style>
body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:28px;background:${ground};color:${ink};font:18px/1.5 system-ui,sans-serif;text-align:center}
p{max-width:30em;margin:0 24px}a{padding:12px 28px;border-radius:99px;background:${ink};color:${on};text-decoration:none;font-weight:600}a:focus-visible{outline:3px solid #e4589b;outline-offset:4px}
</style><p>${text}</p><a href="${address}/" autofocus>${again}</a>`)}`
}
