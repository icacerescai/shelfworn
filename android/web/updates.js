// A newer Shelfworn, on a telephone: Updates.kt does it all, and src/updates.js draws it. An app without updates says so here,
// as the one for people does today, and nothing of it is seen.
import { listen, tell } from './native.js'

/** @type {import('../../src/updates.js').Bridge} */
const updates = { phone: true, ask: (what) => tell('update', { what }), listen: (hear) => listen((told) => { if (told.event === 'update') hear(told) }) }
if (await updates.ask('state').then(() => true, () => false)) Object.assign(window, { shelfworn: { .../** @type {any} */ (window).shelfworn, updates } })
