// The app's own views, as this page gives them.
import { VIEWS as APP } from '../../../src/views/index.js'
import { phone } from './phone.js'

/** A computer draws every case there is room for; a telephone, the fewer ones of light drawing. */
export const VIEWS = phone ? APP : APP.map((view) => ({ ...view, short: undefined }))
