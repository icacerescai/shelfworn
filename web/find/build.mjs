// The pages for who looks for one thing that Shelfworn does (says.js), each at its address in English and in Spanish. They have no script of
// their own, and nothing in them is counted.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { FRONT, SAYS } from '../app/words.js'
import { PLACES } from '../mine/build.mjs'
import { FIND, SHARED } from './says.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const LANGUAGES = /** @type {const} */ (['en', 'es'])
const LOCALES = { en: 'en_US', es: 'es_AR' }

export const findPaths = FIND.flatMap((page) => LANGUAGES.map((lang) => page[lang].at))
/** The way to them from the download page, in both languages: it changes language without going anywhere, and site.css leaves the one that is on. */
export const findLinks = LANGUAGES.map((lang) => `<p class="actions" data-find="${lang}">${FIND.map((page) => `<a class="pill" href="${page[lang].at}">${page[lang].link}</a>`).join(' ')}</p>`).join('\n  ')

/**
 * @param {string} dist the folder of the site
 * @param {{ site: string, links: { windows: string, android: string, source: string }, signed: (path: string, bytes: Uint8Array) => string, readdress: (text: string) => string }} how
 */
export async function buildFind(dist, { site, links, signed, readdress }) {
  const template = readdress(await readFile(join(HERE, 'index.html'), 'utf8'))
  await mkdir(join(dist, 'find'), { recursive: true })
  /** Each picture, and the card that is seen when the address is shared. @type {Map<string, { picture: string, height: number, card: string }>} */
  const pictures = new Map()
  for (const name of new Set(FIND.flatMap((page) => LANGUAGES.map((lang) => page[lang].picture)))) {
    const bytes = await readFile(join(HERE, 'pictures', `${name}.webp`))
    const shared = await sharp(bytes).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 84 }).toBuffer()
    const { height } = await sharp(bytes).metadata()
    const made = { picture: signed(`/find/${name}.webp`, bytes), height, card: signed(`/find/${name}.jpg`, shared) }
    await Promise.all([writeFile(join(dist, made.picture), bytes), writeFile(join(dist, made.card), shared)])
    pictures.set(name, made)
  }
  for (const page of FIND) for (const lang of LANGUAGES) {
    const [says, words] = [page[lang], SAYS[lang]]
    const other = lang === 'en' ? 'es' : 'en'
    const asked = [...says.asked, SHARED[lang].files].map(([question, answer]) => `<section class="card"><h2>${question}</h2><p>${answer}</p></section>`).join('\n  ')
    const values = {
      ...words, ...links, ...SHARED[lang], ...says, .../** @type {{ picture: string, height: number, card: string }} */ (pictures.get(says.picture)),
      kinds: says.opens, opens: SHARED[lang].opens, asked, note: says.note ? `<p>${says.note}</p>` : '',
      lang, site, locale: LOCALES[lang], other_locale: LOCALES[other], other_lang: other, there: page[other].at, en: page.en.at, es: page.es.at,
      home: FRONT[lang], own_shelf_at: PLACES[lang], privacy_at: lang === 'es' ? '/es/privacy/' : '/privacy/'
    }
    await mkdir(join(dist, says.at), { recursive: true })
    await writeFile(join(dist, says.at, 'index.html'), template.replace(/{{(\w+)}}/g, (_, key) => String(/** @type {Record<string, unknown>} */ (values)[key] ?? (() => { throw new Error(`Unknown text: ${key}`) })())))
  }
}
