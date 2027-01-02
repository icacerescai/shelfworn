// A made-up PDF of pages with photos, as large as asked, for the checks: nothing of it is anybody's.
import { Buffer } from 'node:buffer'
import sharp from 'sharp'

/**
 * @param {{ pages: number, photos?: number, wide?: number, tall?: number, side?: number, quality?: number, width?: number, height?: number, drawn?: Buffer[], chapters?: { title: string, page: number }[] }} how `chapters`: those it lists, `page` from 0; `drawn`: the photos, where they are to be looked at; `wide`, `tall`: of a page, in points; `width`, `height`: of a photo, in pixels, which is noise and so takes what a real one does
 * @returns {Promise<Buffer>}
 */
export async function photoPdf({ pages, photos = 3, wide = 842, tall = 595, width = 900, height = 640, quality = 80, drawn, chapters = [] }) {
  /** A few are enough: each page has its own copies in the file, as a scanned one does. @type {Buffer[]} */
  const kinds = drawn ?? await Promise.all(Array.from({ length: 6 }, (_, i) => sharp({ create: { width, height, channels: 3, background: '#000', noise: { type: 'gaussian', mean: 90 + i * 18, sigma: 26 } } }).blur(0.8).jpeg({ quality }).toBuffer()))
  /** @type {Buffer[]} */
  const parts = [Buffer.from('%PDF-1.4\n%\xff\xff\xff\xff\n', 'latin1')]
  let at = parts[0].length
  /** @type {number[]} */
  const offsets = []
  const add = (/** @type {number} */ id, /** @type {string} */ says, /** @type {Buffer | null} */ stream = null) => {
    offsets[id] = at
    const all = [Buffer.from(`${id} 0 obj\n${says}\n${stream ? 'stream\n' : ''}`, 'latin1'), ...(stream ? [stream, Buffer.from('\nendstream\n')] : []), Buffer.from('endobj\n')]
    for (const one of all) at += one.length
    parts.push(...all)
  }
  const each = photos + 2 // a page, what it says, and its photos
  const page = (/** @type {number} */ n) => 4 + n * each
  const list = 4 + pages * each // and after the pages, its list of chapters
  add(1, `<< /Type /Catalog /Pages 2 0 R${chapters.length ? ` /Outlines ${list} 0 R` : ''} >>`)
  add(2, `<< /Type /Pages /Count ${pages} /Kids [${Array.from({ length: pages }, (_, n) => `${page(n)} 0 R`).join(' ')}] >>`)
  add(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  for (let n = 0; n < pages; n++) {
    const id = page(n)
    const [w, h] = [(wide - 40) / photos - 10, tall * 0.62]
    const says = `BT /F1 40 Tf 40 ${tall - 70} Td (Page ${n + 1}) Tj ET\n${Array.from({ length: photos }, (_, i) => `q ${w} 0 0 ${h} ${25 + i * (w + 10)} 60 cm /P${i} Do Q`).join('\n')}`
    add(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wide} ${tall}] /Contents ${id + 1} 0 R /Resources << /Font << /F1 3 0 R >> /XObject << ${Array.from({ length: photos }, (_, i) => `/P${i} ${id + 2 + i} 0 R`).join(' ')} >> >> >>`)
    add(id + 1, `<< /Length ${says.length} >>`, Buffer.from(says))
    for (let i = 0; i < photos; i++) {
      const photo = kinds[(n + i) % kinds.length]
      add(id + 2 + i, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${photo.length} >>`, photo)
    }
  }
  if (chapters.length) {
    add(list, `<< /Type /Outlines /First ${list + 1} 0 R /Last ${list + chapters.length} 0 R /Count ${chapters.length} >>`)
    chapters.forEach((one, i) => add(list + 1 + i, `<< /Title (${one.title}) /Parent ${list} 0 R /Dest [${page(one.page)} 0 R /Fit]${i ? ` /Prev ${list + i} 0 R` : ''}${i < chapters.length - 1 ? ` /Next ${list + 2 + i} 0 R` : ''} >>`))
  }
  const table = at
  parts.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`))
  return Buffer.concat(parts)
}
