// From the opening to the collection: the shelf is read behind the signature, and is there as it goes.

/**
 * Goes in: with a signature, after it; with none, at once and with nothing moving.
 * @param {{ intro: ReturnType<typeof import('./opening.js').opening> | null, ready: Promise<any>, first: string }} _ `ready`: the app, stopped
 */
export async function enterBy({ intro, ready, first }) {
  await intro?.play()
  const cds = await ready
  document.body.classList.remove('outside')
  document.body.classList.add('arriving')
  cds.still({ view: first, since: 60 })
  cds.freeze(false)
  await intro?.leave()
  document.body.classList.remove('arriving')
}
