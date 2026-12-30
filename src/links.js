// The pages outside Shelfworn it opens, in the person's own browser: these and no other.
import { ISSUES } from './report.js'

export const GITHUB = 'https://github.com/icacerescai/shelfworn'
/** Our own address, which goes on to the invitation: that one can change without a new version. */
export const DISCORD = 'https://shelfworn.dev/discord'
export const PRIVACY = `${GITHUB}/blob/main/docs/privacy.md`
/** Where support is given straight away, with a card or PayPal: 5, 15, 30 or an amount of one's own, in either language. */
export const SUPPORT = 'https://shelfworn-shop.fourthwall.com/'
export const CREDIT = 'https://x.com/yixiang6688/status/2127591909258584370'

/** Whether the app opens an address in the browser: a new issue, or one of the links of Settings. @param {string} url */
export const opensOutside = (url) => url.startsWith(`${ISSUES}?`) || [GITHUB, DISCORD, PRIVACY, CREDIT, SUPPORT].includes(url)
