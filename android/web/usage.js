// The numbers of how it is used, on a telephone: src/usage.js counts them and Usage.kt is the way out. An app with nowhere to
// send them says so here, and nothing of it is seen.
import { hello } from './hello.js'
import { tell } from './native.js'

const told = await tell('usage', { what: 'hello' }).catch(() => null)
if (told && 'country' in told) {
  /** @type {import('../../src/usage.js').Bridge} */
  const usage = {
    app: 'android', version: hello.version, system: `Android ${parseInt(hello.android)}`, country: told.country, fell: told.fell,
    async send(notices) {
      const said = await tell('usage', { what: 'send', notices })
      return 'how' in said ? said.how : 'sent'
    },
    stop: () => void tell('usage', { what: 'stop' }).catch(() => {})
  }
  Object.assign(window, { shelfworn: { .../** @type {any} */ (window).shelfworn, usage } })
}
