/** @param {{ getVersion: () => string }} app */
export const appVersion = (app) => app.getVersion()

/** A test build identifies the actual commit embedded by the local packaging command. @param {unknown} value */
export const buildIdentity = (value) => typeof value === 'string' && /^[a-f0-9]{12,40}$/.test(value) ? value : null

/** Test builds keep their own library and window profile. @param {NodeJS.ProcessEnv} env @param {string | null} build */
export const testDataName = (env, build) => env.SHELFWORN_DATA || (build ? 'Shelfworn-test' : 'Shelfworn')

/** Whether a navigation target stays on the local server's origin without throwing on malformed URLs. @param {string} url @param {string} address */
export const sameOrigin = (url, address) => URL.parse(url)?.origin === address
