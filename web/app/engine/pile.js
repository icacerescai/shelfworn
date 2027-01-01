// Which place of the row the entrance piles up around. The signature's pieces are the spines of five cases, so the five
// places there are discs. Among those, the one with a comic and a book nearest: the three are in sight as it lands.

/** @param {(string | undefined)[]} row what stands in each place of the row, which goes round: the kind of a volume, or nothing for a disc @param {number} wanted the place to take when there is nothing to choose between */
export function pilePlace(row, wanted) {
  const n = row.length
  const apart = (/** @type {number} */ a, /** @type {number} */ b) => Math.min(Math.abs(a - b), n - Math.abs(a - b))
  const nearest = (/** @type {number} */ from, /** @type {(kind: string) => boolean} */ is) => {
    const all = row.flatMap((kind, i) => (kind && is(kind) ? [apart(from, i)] : []))
    return all.length ? Math.min(...all) : 0
  }
  const fit = row.map((_, i) => i).filter((i) => [-2, -1, 0, 1, 2].every((o) => !row[(i + o + n) % n]))
  const far = (/** @type {number} */ i) => {
    const [comic, book] = [nearest(i, (kind) => kind !== 'book'), nearest(i, (kind) => kind === 'book')]
    return [Math.max(comic, book), comic + book, apart(i, wanted)]
  }
  const [best] = fit.map((i) => ({ i, far: far(i) })).sort((a, b) => a.far[0] - b.far[0] || a.far[1] - b.far[1] || a.far[2] - b.far[2])
  return best?.i ?? wanted
}
