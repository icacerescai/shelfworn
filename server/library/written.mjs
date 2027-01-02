// The text of what does not say how it was written, or says Latin and is not: the tags and sheets of Japanese programs of
// before, which are in Shift_JIS. Pure: node --test checks it.

const strict = new TextDecoder('shift_jis', { fatal: true })

/**
 * The Japanese in some bytes, or null when they may be anything else. Nearly any bytes can be read as Shift_JIS: "Don’t" and
 * "Hélène" come out with a kanji in them. So there has to be kana, which no other text comes out with, or nothing but kanji
 * beside no Latin letter, one of them of those that are used, whose first byte no Latin or Cyrillic name has.
 * @param {Buffer} b
 */
function japanese(b) {
  let text
  try {
    text = strict.decode(b)
  } catch {
    return null
  }
  if (/[\u0080-\u009f\ue000-\uf8ff]/.test(text)) return null
  if (/[ぁ-んァ-ヶ]/.test(text)) return text
  const kanji = text.match(/\p{Script=Han}/gu)?.length ?? 0
  return kanji > 1 && !/[a-z\uff61-\uff9f]\p{Script=Han}|\p{Script=Han}[a-z\uff61-\uff9f]/iu.test(text) && b.some((byte, i) => byte >= 0x88 && byte <= 0x9f && b[i + 1] >= 0x40) ? text : null
}

/** What a tag says is Latin. @param {Buffer} b */
export const latinOr = (b) => japanese(b) ?? b.toString('latin1')
/** The text of a file that does not say how it was written. @param {Buffer} b */
export function textOf(b) {
  if (b[0] === 0xff && b[1] === 0xfe) return b.toString('utf16le', 2)
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2, b.length - (b.length % 2))).swap16().toString('utf16le')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b)
  } catch {
    return japanese(b) ?? new TextDecoder('windows-1252').decode(b)
  }
}
