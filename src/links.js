// The pages outside Shelfworn it opens, in the person's own browser: these and no other.
import { ISSUES } from './report.js'

export const GITHUB = 'https://github.com/icacerescai/shelfworn'
export const PRIVACY = `${GITHUB}/blob/main/docs/privacy.md`
export const SUPPORT = 'https://github.com/sponsors/icacerescai'
export const CREDIT = 'https://x.com/yixiang6688/status/2127591909258584370'

/** Whether the app opens an address in the browser: a new issue, or one of the links of Help. @param {string} url */
export const opensOutside = (url) => url.startsWith(`${ISSUES}?`) || [GITHUB, PRIVACY, CREDIT, SUPPORT].includes(url)
