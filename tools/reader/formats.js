// The standalone reader trial accepts picked CBZ/ZIP files only.
import { openZip } from '../../server/library/comics/pages.mjs'

/** @param {string} ext */
export const isStrippableExtension = (ext) => /^\.(?:cbz|zip)$/i.test(ext)

/** @param {string} path @returns {Promise<import('../../server/library/comics/common.mjs').BookSource>} */
export async function openSource(path) {
  const comic = await openZip(path)
  return { format: 'cbz', mode: 'pages', pages: comic.pages.length, strangers: comic.strangers, page: comic.page, metadata: comic.metadata }
}
