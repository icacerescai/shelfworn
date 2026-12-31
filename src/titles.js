// The words of each spine of the shelf, before the thing has its own paper: for that its cover has to come, be opened and be
// printed, and a shelf of spines with nothing on them says nothing. They are drawn by themselves, away from the page, from
// the names alone and in the colour that its place already has. Who is asked for is asked again before each few: what was
// left behind is not drawn.

/** What the words are of: with other names, or in another size, they are drawn again. @typedef {{ id: string, of: string }} Asked */

/**
 * @template {Asked} A @template W
 * @param {{ few: number, lanes: number, most: number, draw: (some: A[]) => Promise<(object | null)[]>, wear: (drawn: any, asked: A) => W, free: (worn: W) => void, came: () => void }} how
 *   `few`: how many are drawn at a time, and in how many `lanes`, so that the next are on their way while the page is busy; `most`: how many stay; `draw`: gives them in that order, null for one that cannot be; `wear`: puts one on the card; `came`: some are there
 */
export function createTitles({ few, lanes, most, draw, wear, free, came }) {
  /** @type {Map<string, { of: string, worn: W | null, used: number }>} */
  const all = new Map()
  /** On their way. @type {Map<string, string>} */
  const coming = new Map()
  /** @type {A[]} */
  let list = []
  let [busy, turn, clock] = [0, 0, 0]

  const lacks = (/** @type {A} */ { id, of }) => all.get(id)?.of !== of && coming.get(id) !== of
  /** Lets go of those asked for longest ago. */
  function trim() {
    if (all.size <= most * 1.1) return // not one by one
    const stay = new Set(list.map(({ id }) => id))
    for (const [id, one] of [...all].sort((a, b) => a[1].used - b[1].used)) {
      if (all.size <= most) return
      if (stay.has(id)) continue
      if (one.worn) free(one.worn)
      all.delete(id)
    }
  }
  async function lane() {
    for (;;) {
      /** @type {A[]} */
      const some = []
      for (const one of list) if (lacks(one) && some.push(one) === few) break
      if (!some.length) return
      const mine = turn
      for (const { id, of } of some) coming.set(id, of)
      const drawn = await draw(some).catch(() => some.map(() => null))
      if (mine !== turn) return
      some.forEach((asked, i) => {
        const { id, of } = asked
        coming.delete(id)
        const was = all.get(id)
        all.set(id, { of, worn: drawn[i] && wear(drawn[i], asked), used: ++clock })
        if (was?.worn) free(was.worn)
      })
      trim()
      came()
    }
  }
  return {
    /** What is to have its words, the first ones first: whoever is not here is not waited for. @param {A[]} now */
    want(now) {
      list = now
      for (const { id } of now) {
        const one = all.get(id)
        if (one) one.used = ++clock
      }
      while (busy < lanes && list.some(lacks)) {
        busy++
        const mine = turn
        void lane().then(() => { if (mine === turn) busy-- })
      }
    },
    /** @param {string} id @returns {W | null} */
    of: (id) => all.get(id)?.worn ?? null,
    /** The card has none of them any more, or nobody looks. */
    drop() {
      turn++
      busy = 0
      for (const { worn } of all.values()) if (worn) free(worn)
      all.clear()
      coming.clear()
      list = []
    }
  }
}
