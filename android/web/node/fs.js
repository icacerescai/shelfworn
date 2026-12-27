// The few sync fs helpers server/ imports: version & program checks on desktop, plus stream fd stubs never called on Android.
export const readFileSync = () => JSON.stringify({ version: SHELFWORN_VERSION })
export const existsSync = () => false
export const openSync = () => { throw new Error('sync fs unavailable on Android') }
export const readSync = () => 0
export const fstatSync = () => ({ size: 0 })
export const closeSync = () => {}
