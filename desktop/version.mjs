/** @param {{ getVersion: () => string }} app */
export const appVersion = (app) => app.getVersion()

/** A test build identifies the actual commit embedded by the local packaging command. @param {unknown} value */
export const buildIdentity = (value) => typeof value === 'string' && /^[a-f0-9]{12,40}$/.test(value) ? value : null
