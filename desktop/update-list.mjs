// What says that there is a newer Shelfworn: Shelfworn-update.json, signed by whoever publishes it. Nothing it says is
// looked at until its signature is known to be good. tools/sign-update.mjs writes it; Updates.kt reads the same on a phone.
import { createPublicKey, verify } from 'node:crypto'

/**
 * @typedef {'setup' | 'portable' | 'android'} Kind
 * @typedef {{ size: number, sha256: string, code?: number }} Listed `code`: Android's number of the version
 * @typedef {{ version: string, date: string, files: Partial<Record<Kind, Listed>> }} List
 */

/** The names do not come in the list: these are the only ones there are. @type {Record<Kind, string>} */
export const NAMES = { setup: 'Shelfworn-Setup.exe', portable: 'Shelfworn-Portable.exe', android: 'Shelfworn-Android.apk' }
/** Signed along with it, so that a signature of the same key over something else is of no use here. */
export const SIGNED_AS = 'shelfworn-update-1\n'
const MOST = 1 << 30 // bytes of a file

/** It cannot be trusted, whoever's fault it is. */
export class Refused extends Error {}

/** @param {string} version @returns {number[] | null} */
const parts = (version) => (/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version) ? version.split('.').map(Number) : null)
/** Whether `a` comes after `b`. @param {string} a @param {string} b */
export function isNewer(a, b) {
  const [x, y] = [parts(a), parts(b)]
  if (!x || !y) return false
  const at = x.findIndex((n, i) => n !== y[i])
  return at >= 0 && x[at] > y[at]
}

/**
 * The list, once its signature is good with one of the keys.
 * @param {string} text the file as it came @param {string[]} keys public ones, SPKI in base64 @returns {List}
 */
export function openList(text, keys) {
  /** @type {any} */
  let sealed
  try { sealed = JSON.parse(text) } catch { throw new Refused('not a list') }
  if (typeof sealed?.list !== 'string' || typeof sealed.signature !== 'string') throw new Refused('not a list')
  const [bytes, signature] = [Buffer.from(sealed.list, 'base64'), Buffer.from(sealed.signature, 'base64')]
  const signed = Buffer.concat([Buffer.from(SIGNED_AS), bytes])
  if (!keys.some((key) => verify('sha256', signed, createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), signature))) throw new Refused('the signature is not of a key this one knows')
  const list = JSON.parse(bytes.toString('utf8'))
  if (!parts(list.version) || typeof list.date !== 'string' || !list.files || typeof list.files !== 'object') throw new Refused('a list of another kind')
  for (const file of /** @type {Listed[]} */ (Object.values(list.files))) {
    if (!Number.isSafeInteger(file?.size) || file.size <= 0 || file.size > MOST || !/^[0-9a-f]{64}$/.test(file.sha256)) throw new Refused('a list of another kind')
  }
  return list
}
