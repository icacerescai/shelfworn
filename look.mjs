// Not to be merged: makes one of the pages to try.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
const which = process.argv[2]
const change = (file, from, to) => {
  const was = readFileSync(file, 'utf8')
  if (!was.includes(from)) throw new Error(`${file} has no ${from}`)
  writeFileSync(file, was.replace(from, to))
}
if (which === 'noglimpses') change('src/main.js', 'const glimpses = handheld && !away ?', 'const glimpses = handheld && !away && !document.body.dataset.none && false ?')
if (which === 'copies') change('src/main.js', 'for (const [k, t] of [front, label].entries()) t.source.data = sizes[k]', 'void sizes')
appendFileSync('src/main.js', readFileSync('look.tail.js', 'utf8'))
change('android/app/src/main/java/dev/shelfworn/android/MainActivity.kt', 'if (BuildConfig.DEBUG) WebView', 'WebView')
