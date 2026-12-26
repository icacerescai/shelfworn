import assert from 'node:assert/strict'
import { test } from 'node:test'
import { amount, caseMarksAt, createWear, volumeWear, wearMap, wearSeed } from '../src/worn.js'

test('amount() is exactly 0 when off, at level 0, or with no use', () => {
  assert.equal(amount({ seconds: 0, pages: 0 }, 0.5), 0)
  assert.equal(amount({ seconds: 360000, pages: 5000 }, 0), 0)
  assert.equal(amount({ seconds: 360000, pages: 5000 }, -0.2), 0)
  assert.equal(amount({ seconds: 360000, pages: 5000 }, Number.NaN), 0)
  assert.equal(amount(null, 1), 0)
  assert.equal(amount(undefined, 0.5), 0)
  assert.equal(amount({}, 1), 0)
  assert.equal(amount({ seconds: -100, pages: -50 }, 1), 0)
})

test('amount() grows slowly: first trace after a few hours, clearly loved after tens of hours, never sudden', () => {
  const natural = (/** @type {number} */ hours) => amount({ seconds: hours * 3600, pages: 0 }, 0.5)

  // Barely noticeable after a single short listen, first trace after 3-5 hours, clearly loved after 25-50 hours.
  assert.ok(natural(0.25) < 0.02, `15 min should be imperceptible, got ${natural(0.25)}`)
  assert.ok(natural(3) >= 0.08 && natural(3) <= 0.22, `3h should show a first trace, got ${natural(3)}`)
  assert.ok(natural(30) >= 0.45 && natural(30) <= 0.72, `30h should look clearly loved, got ${natural(30)}`)
  assert.ok(natural(100) > natural(30) && natural(100) < 0.95, `100h should still grow smoothly, got ${natural(100)}`)

  // Strictly monotonic and bounded in [0, 1], with no sudden step between consecutive hours.
  let prev = 0
  for (let h = 1; h <= 200; h++) {
    const cur = natural(h)
    assert.ok(cur > prev, `wear must grow strictly at ${h}h`)
    assert.ok(cur - prev < 0.05, `wear must never jump suddenly at ${h}h (delta ${cur - prev})`)
    assert.ok(cur <= 1, `wear must stay <= 1 at ${h}h`)
    prev = cur
  }
})

test('amount() scales smoothly with slider level (0 none, 0.5 natural, 1 a lot) and counts pages', () => {
  const use = { seconds: 10 * 3600, pages: 0 }
  const low = amount(use, 0.2)
  const mid = amount(use, 0.5)
  const high = amount(use, 1)
  assert.ok(low > 0 && low < mid && mid < high && high < 1)
  // Clamping above 1 does not exceed level 1.
  assert.equal(amount(use, 2), high)

  // Pages read drive wear smoothly for comics and manga too.
  const fewPages = amount({ seconds: 0, pages: 30 }, 0.5)
  const coupleReads = amount({ seconds: 0, pages: 360 }, 0.5)
  const manyReads = amount({ seconds: 0, pages: 3600 }, 0.5)
  assert.ok(fewPages > 0 && fewPages < 0.03)
  assert.ok(coupleReads >= 0.08 && coupleReads <= 0.22)
  assert.ok(manyReads >= 0.45 && manyReads <= 0.75)
})

test('each album gets its own deterministic seed', () => {
  assert.deepEqual(wearSeed('album-a'), wearSeed('album-a'))
  assert.notDeepEqual(wearSeed('album-a'), wearSeed('album-b'))
})

test('CD case marks only grow and never move as wear increases from 0 to 1', () => {
  const map = wearMap(256)
  const levels = [0, 0.15, 0.3, 0.6, 1]
  const seedA = wearSeed('album-monotonic-a')
  const seedB = wearSeed('album-monotonic-b')

  /** @type {number[]} */
  const visibleHairlines = levels.map(() => 0)
  /** @type {number[]} */
  const totalScuff = levels.map(() => 0)
  let differedBetweenAlbums = 0

  for (let gx = -6.8; gx <= 6.8; gx += 0.45) {
    for (let gy = -5.9; gy <= 5.9; gy += 0.45) {
      let prev = caseMarksAt(map, seedA, gx, gy, 0.625, 0)
      assert.deepEqual(prev, { hairline: 0, scuff: 0, cornerRub: 0, rimRub: 0 })

      for (let li = 1; li < levels.length; li++) {
        const cur = caseMarksAt(map, seedA, gx, gy, 0.625, levels[li])
        assert.ok(cur.hairline >= prev.hairline - 1e-12, `hairline shrunk at (${gx},${gy}) wear=${levels[li]}`)
        assert.ok(cur.scuff >= prev.scuff - 1e-12, `scuff shrunk at (${gx},${gy}) wear=${levels[li]}`)
        assert.ok(cur.cornerRub >= prev.cornerRub - 1e-12, `cornerRub shrunk at (${gx},${gy}) wear=${levels[li]}`)
        assert.ok(cur.rimRub >= prev.rimRub - 1e-12, `rimRub shrunk at (${gx},${gy}) wear=${levels[li]}`)
        if (cur.hairline > 0.05) visibleHairlines[li]++
        totalScuff[li] += cur.scuff
        prev = cur
      }

      const a = caseMarksAt(map, seedA, gx, gy, 0.625, 0.8)
      const b = caseMarksAt(map, seedB, gx, gy, 0.625, 0.8)
      if (Math.abs(a.hairline - b.hairline) > 0.05 || Math.abs(a.scuff - b.scuff) > 0.05) differedBetweenAlbums++
    }
  }

  // Higher wear strictly adds more visible marks and scuffs rather than staying static.
  assert.ok(visibleHairlines[1] < visibleHairlines[2] && visibleHairlines[2] < visibleHairlines[3] && visibleHairlines[3] < visibleHairlines[4], `hairlines should grow across wear levels: ${visibleHairlines}`)
  assert.ok(totalScuff[1] < totalScuff[2] && totalScuff[2] < totalScuff[3] && totalScuff[3] < totalScuff[4])
  assert.ok(differedBetweenAlbums > 50, 'different album IDs must get distinct marks')
})

test('volumeWear() produces deterministic, strictly growing marks and keeps the middle readable', () => {
  const w0 = volumeWear('manga-01', 0, { width: 96, height: 144, rtl: true })
  assert.equal(w0.data.some((v) => v !== 0), false, 'wear 0 must produce an empty transparent texture')

  const w3 = volumeWear('manga-01', 0.3, { width: 96, height: 144, rtl: true })
  const w6 = volumeWear('manga-01', 0.6, { width: 96, height: 144, rtl: true })
  const w10 = volumeWear('manga-01', 1.0, { width: 96, height: 144, rtl: true })
  const w6Again = volumeWear('manga-01', 0.6, { width: 96, height: 144, rtl: true })
  const other = volumeWear('manga-02', 0.6, { width: 96, height: 144, rtl: true })

  assert.deepEqual(w6.data, w6Again.data, 'same volume id must produce identical wear texture')
  assert.notDeepEqual(w6.data, other.data, 'different volume ids must produce distinct wear textures')

  let [sum3, sum6, sum10] = [0, 0, 0]
  for (let i = 3; i < w10.data.length; i += 4) {
    assert.ok(w6.data[i] >= w3.data[i], `alpha shrunk between 0.3 and 0.6 at byte ${i}`)
    assert.ok(w10.data[i] >= w6.data[i], `alpha shrunk between 0.6 and 1.0 at byte ${i}`)
    sum3 += w3.data[i]
    sum6 += w6.data[i]
    sum10 += w10.data[i]
  }
  assert.ok(sum3 > 0 && sum6 > sum3 && sum10 > sum6, `volume wear must grow meaningfully: ${[sum3, sum6, sum10]}`)

  // The centre of the cover (where artwork and title live) stays untouched even at full wear.
  let centreAlpha = 0
  for (let y = Math.floor(144 * 0.25); y < Math.floor(144 * 0.75); y++) {
    for (let x = Math.floor(96 * 0.25); x < Math.floor(96 * 0.75); x++) {
      centreAlpha = Math.max(centreAlpha, w10.data[(y * 96 + x) * 4 + 3])
    }
  }
  assert.equal(centreAlpha, 0, 'centre of comic/manga cover must stay completely readable')

  // RTL vs LTR flips the spine creases to the opposite edge.
  const ltr = volumeWear('comic-01', 0.8, { width: 96, height: 144, rtl: false })
  const rtl = volumeWear('comic-01', 0.8, { width: 96, height: 144, rtl: true })
  assert.notDeepEqual(ltr.data, rtl.data)
})

test('volumeWear() at max gathers at corners, spine ends and fore-edge middle with clean gaps instead of an even halo', () => {
  const [W, H] = [128, 192]
  const vol = volumeWear('comic-localized-a', 1.0, { width: W, height: H, rtl: false })
  const at = (/** @type {number} */ x, /** @type {number} */ y) => vol.data[(y * W + x) * 4 + 3]

  // Top edge middle (between corners) stays clean (no continuous top halo).
  let topMidClean = 0
  for (let x = Math.floor(W * 0.25); x < Math.floor(W * 0.75); x++) if (at(x, 0) === 0) topMidClean++
  assert.ok(topMidClean > W * 0.45, `top edge middle should be clean, got ${topMidClean} clean px`)

  // Outer fore-edge (x = W - 1) has both worn middle touch pixels and clean gaps between corners and middle.
  let foreClean = 0
  let foreMidMax = 0
  for (let y = Math.floor(H * 0.14); y < Math.floor(H * 0.86); y++) {
    const a = at(W - 1, y)
    if (a === 0) foreClean++
    if (y > H * 0.3 && y < H * 0.7) foreMidMax = Math.max(foreMidMax, a)
  }
  assert.ok(foreClean >= 20, `fore-edge should have clean gaps between corners and middle, got ${foreClean} px`)
  assert.ok(foreMidMax >= 40, `fore-edge middle should show localized thumb rub, got max alpha ${foreMidMax}`)

  // Corners and spine ends show clear localized rub.
  assert.ok(Math.max(at(W - 1, 0), at(W - 1, H - 1)) >= 80, 'fore-edge corners should wear clearly')
  assert.ok(Math.max(at(0, 2), at(0, H - 3)) >= 60, 'spine ends should wear clearly')
})

test('createWear() tracks slider level, recorded use, and manual debug overrides cleanly', () => {
  const wear = createWear()
  assert.equal(wear.active(), false)
  assert.equal(wear.of('a'), 0)

  wear.use('a', { seconds: 10 * 3600 })
  assert.equal(wear.of('a'), 0, 'level 0 keeps wear at 0 even with recorded use')
  assert.equal(wear.active(), false)

  wear.level(0.5)
  assert.equal(wear.active(), true)
  assert.equal(wear.of('a'), amount({ seconds: 10 * 3600 }, 0.5))
  assert.equal(wear.of('b'), 0)

  wear.set(0.6)
  assert.equal(wear.of('b'), 0.6)
  wear.setFor('b', 0.3)
  assert.equal(wear.of('b'), 0.3)
  assert.equal(wear.of('a'), 0.6)

  wear.clear()
  assert.equal(wear.of('b'), 0)
  wear.level(0)
  assert.equal(wear.active(), false)
})
