// The counting of this page: src/usage.js, with what is kept on this device and the way out that the program or the telephone
// gives. A browser gives none, nor does a Shelfworn with nowhere to send it: then it does nothing, and has no switch.
import { createKeep } from './reader/keep.js'
import { createUsage } from './usage.js'

const bridge = /** @type {{ shelfworn?: { usage?: import('./usage.js').Bridge } }} */ (globalThis).shelfworn?.usage ?? null
const OPENING = 'usage-opening'
const LEFT = 'usage-left'

export const usage = createUsage({
  bridge,
  keep: createKeep(),
  // At once, and apart from the rest: a page that dies has no time for more.
  mark: {
    get: () => { try { return localStorage.getItem(OPENING) !== null } catch { return false } },
    set(on) { try { if (on) localStorage.setItem(OPENING, ''); else localStorage.removeItem(OPENING) } catch { /* then it is not known */ } }
  },
  zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone
})
/** The first screen is left with its box as it was, which is a no. The page goes at once, and what it was still writing would go with it: it is for the next one to write. */
export const leftAsItIs = () => { try { sessionStorage.setItem(LEFT, '') } catch { /* then the menu asks */ } }
try {
  if (sessionStorage.getItem(LEFT) !== null) void usage.turn(false)
  sessionStorage.removeItem(LEFT)
} catch { /* nothing was left */ }
/** Once it is known what the person chose. */
export const usageKnown = usage.begin()
if (bridge) {
  addEventListener('pagehide', () => usage.leave())
  // A telephone ends what is not seen without a word: that is no fault of the opening.
  document.addEventListener('visibilitychange', () => { if (document.hidden) usage.leave() })
  addEventListener('pointerdown', ({ isTrusted, pointerType }) => { if (isTrusted) usage.note('by', pointerType === 'mouse' ? 'mouse' : 'touch') }, { capture: true, passive: true })
  addEventListener('keydown', ({ isTrusted }) => { if (isTrusted) usage.note('by', 'keys') }, { capture: true, passive: true })
}

/** What a player says went wrong, as it may be told. A disk that is not connected, or a folder that is closed, is nobody's fault. @param {string} what @returns {string | null} */
export function wrongOf(what) {
  if (what === 'format') return 'format'
  if (what === 'unreadable' || what === 'empty_file') return 'unreadable'
  return ['away', 'away_wait', 'closed', 'cloud_only', 'file_gone', 'no_tracks', 'no_seek'].includes(what) ? null : 'failed'
}
