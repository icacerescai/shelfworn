// Sanitizes web/data/thanks.json entries strictly as plain text: only `name` and `date`, length-capped, never HTML.

export const MAX_NAME = 48

/** @typedef {{ name: string, date: string }} ThanksEntry */

/** Whether a Unicode code point is a control, zero-width, or bidi-override character. @param {number} cp */
const isControl = (cp) =>
  cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f) || (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069) || cp === 0xfeff

/**
 * Strips control characters, collapses whitespace, and enforces MAX_NAME on a supporter's chosen name.
 * Always rendered via textContent, never innerHTML.
 * @param {unknown} raw
 */
export function cleanName(raw) {
  if (typeof raw !== 'string') return ''
  const stripped = [...raw]
    .map((ch) => (isControl(ch.codePointAt(0) ?? 0) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
  if (!stripped) return ''
  const chars = [...stripped]
  if (chars.length <= MAX_NAME) return stripped
  return `${chars.slice(0, MAX_NAME - 1).join('').trimEnd()}…`
}

/**
 * Validates and cleans an array loaded from /api/thanks: keeps only `name` and ISO-like `date`, drops blank or invalid rows.
 * @param {unknown} data
 * @returns {ThanksEntry[]}
 */
export function cleanThanks(data) {
  if (!Array.isArray(data)) return []
  /** @type {ThanksEntry[]} */
  const out = []
  for (const row of data) {
    if (!row || typeof row !== 'object') continue
    const name = cleanName(/** @type {{ name?: unknown }} */ (row).name)
    if (!name) continue
    const rawDate = /** @type {{ date?: unknown }} */ (row).date
    const date = typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim()) ? rawDate.trim() : ''
    out.push({ name, date })
  }
  return out
}
