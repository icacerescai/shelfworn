// «Report a problem»: the address of a new issue with what helps to find it already written, for the
// person to read, change and send, or not. Nothing leaves by itself. Only what is listed here goes:
// no folder, no file, no disc, nor anything that says whose PC it is.

export const ISSUES = 'https://github.com/icacerescai/shelfworn/issues/new'
/** Every reason a track can have not to sound: whatever else is said of one is only «failed». */
const REASONS = ['cloud_only', 'away', 'closed', 'format', 'empty_file', 'unreadable', 'file_gone', 'failed']
const plain = (/** @type {unknown} */ said, /** @type {RegExp} */ allowed) => String(said ?? '').replace(allowed, '').replace(/\s+/g, ' ').trim().slice(0, 80) || '?'

/** The card's name out of all a browser says of it. @param {string} said */
export const cardIn = (said) => plain(/ANGLE \([^,]*, ([^,]*?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*)?(?:,.*)?\)$/i.exec(said)?.[1] ?? said, /[^\w .()@+-]/g)

/**
 * @param {{ version?: string, build?: string | null, windows?: string, linux?: string, android?: string, card: string, light: boolean, discs: number, track: { reason: string, codec: string } | null }} now `build`: the commit of a test build, as About says it
 * @param {{ report_title: string, report_what: string, report_read: string }} words
 */
export function reportAddress({ version, build, windows, linux, android, card, light, discs, track }, words) {
  const test = typeof build === 'string' && /^[a-f0-9]{12,40}$/.test(build) ? ` (test build ${build})` : ''
  const facts = [
    `Shelfworn ${plain(version, /[^\w.-]/g)}${test}`, `${android ? 'Android' : linux ? 'Linux' : 'Windows'}: ${plain(android ?? linux ?? windows, /[^\w .()-]/g)}`, `Graphics: ${cardIn(card)}`, `Drawing: ${light ? 'light' : 'full'}`, `Discs: ${Math.round(discs)}`,
    ...(track ? [`Track: ${plain(track.codec, /[^\w .-]/g)}, ${REASONS.includes(track.reason) ? track.reason : 'failed'}`] : [])
  ]
  return `${ISSUES}?${new URLSearchParams({ title: words.report_title, body: `${words.report_what}\n\n\n---\n${words.report_read}\n\n${facts.map((f) => `- ${f}`).join('\n')}\n` })}`
}
