import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canRest, createQuality, fineness, finest, isModest, LEVELS, LIGHT, mixesBadly, needs, PHONE, shownOf, startsLast, volumesKept } from '../src/quality.js'

/**
 * Plays `seconds` of movement. @param {ReturnType<typeof createQuality>} q @param {number} seconds
 * @param {(level: number) => number} cost milliseconds a picture takes at a level @param {{ now: number, changes: number }} clock
 */
function play(q, seconds, cost, clock) {
  for (const end = clock.now + seconds * 1000; clock.now < end; ) {
    const ms = cost(q.level())
    clock.now += ms
    if (q.frame(ms, clock.now)) clock.changes++
  }
}
const start = () => ({ now: 0, changes: 0 })

test('a card that keeps up is left alone, whatever the screen’s own pace', () => {
  for (const pace of [1000 / 144, 1000 / 60, 1000 / 30]) {
    const [q, clock] = [createQuality(), start()]
    q.screen(pace)
    play(q, 60, () => pace, clock)
    assert.deepEqual([q.level(), clock.changes], [0, 0], `${pace}`)
  }
})

test('a screen of thirty frames a second is not taken for a slow card', () => {
  const [q, clock] = [createQuality(), start()]
  play(q, 60, () => 1000 / 30, clock)
  assert.equal(q.level(), 0)
})

test('a few slow frames among good ones change nothing', () => {
  const [q, clock] = [createQuality(), start()]
  let i = 0
  play(q, 30, () => (++i % 9 === 0 ? 90 : 16.7), clock)
  assert.equal(clock.changes, 0)
})

test('when the card gives less, it comes down until it keeps up, and goes back when the card is free', () => {
  const [q, clock] = [createQuality(), start()]
  play(q, 10, (level) => Math.max(16.7, 60 / 1.6 ** level), clock)
  assert.equal(q.level(), 3)
  assert.ok(clock.now < 12000)
  play(q, 60, () => 16.7, clock)
  assert.equal(q.level(), 0)
})

/** A card that now and then is too late for the screen, as one shared with a wallpaper: `share` of its pictures wait for the next time. @param {(level: number) => number} share */
function missing(share) {
  let owed = 0
  return (/** @type {number} */ level) => ((owed += share(level)) >= 1 ? (owed--, 33.3) : 16.7)
}

test('a picture lost now and then is seen too: it comes down until none is, soon, and stays', () => {
  const [q, clock] = [createQuality(LEVELS.length, 1), start()]
  const cost = missing((level) => [0.4, 0.17, 0.12, 0, 0][level])
  play(q, 3, cost, clock)
  assert.equal(q.level(), 3)
  const changes = clock.changes
  play(q, 600, cost, clock)
  assert.ok(clock.changes - changes < 16, `${clock.changes - changes} changes in ten minutes`)
})

test('when a coarser picture loses as many, it is not the card: the fine one comes back, and is left alone', () => {
  const [q, clock] = [createQuality(), start()]
  const cost = missing(() => 0.2)
  play(q, 8, cost, clock)
  assert.equal(q.level(), 0)
  const { changes } = clock
  play(q, 50, cost, clock)
  assert.equal(clock.changes, changes)
})

test('it does not swing back and forth at the limit', () => {
  const [q, clock] = [createQuality(), start()]
  play(q, 600, (level) => (level === 0 ? 30 : 16.7), clock)
  assert.ok(clock.changes < 16, `${clock.changes} changes in ten minutes`)
})

test('a stall is answered in three frames', () => {
  const [q, clock] = [createQuality(), start()]
  for (let i = 0; i < 3; i++) if (q.frame(700, (clock.now += 700))) clock.changes++
  assert.equal(q.level(), 2)
  for (let i = 0; i < 9; i++) q.worse((clock.now += 1000))
  assert.equal(q.level(), LEVELS.length - 1)
})

const [laptop, tv] = [needs(1536, 864, 1.25), needs(3840, 2160, 1)]
test('it never asks for more of the card than there is', () => {
  for (let free = 0; free < 2500; free += 25) {
    const level = finest(tv, laptop[0], free)
    if (tv[level] > laptop[0]) assert.ok(level === LEVELS.length - 1 || tv[level] < free, `${free}: ${level}`)
  }
  assert.equal(finest(tv, laptop[0], 3000), 1, 'the first two levels are the same there')
  assert.equal(finest(tv, laptop[0], 200), LEVELS.length - 1)
  // Already there, another program takes what was left: it gives some back, and does not take it again at once.
  const down = finest(tv, tv[0], 300)
  assert.ok(down > 0)
  assert.equal(finest(tv, tv[down], 300 + tv[0] - tv[down]), down)
})

test('when nobody can tell how much is free, every window is at its best: the most it takes is little', () => {
  assert.equal(finest(laptop, 0, null), 1, 'the first two levels are the same there')
  assert.equal(finest(tv, laptop[0], null), 1)
  assert.equal(finest(needs(1302, 882, 1), 0, null), 0)
  assert.ok(needs(7680, 4320, 1)[0] < 550, 'on the largest screen too')
})

test('what the memory took away comes back with it, and what was too slow does not', () => {
  const q = createQuality()
  assert.ok(q.limit(3))
  assert.equal(q.level(), 3)
  for (let i = 0; i < 2000; i++) q.frame(16.7, i * 16.7)
  assert.equal(q.level(), 3, 'good frames do not make room')
  assert.ok(q.limit(0))
  assert.equal(q.level(), 0)
  q.worse(0)
  assert.ok(!q.limit(0))
  assert.equal(q.level(), 1)
})

test('never more pixels than a 1080p screen has are drawn, whatever the screen and its shape', () => {
  for (const [w, h] of [[800, 600], [1302, 882], [1920, 1080], [2560, 1440], [3440, 1440], [3840, 2160], [7680, 4320], [1080, 1920]]) {
    const own = (w * h) / 1e6
    for (const { sharp } of LEVELS) assert.ok(own * fineness(own, sharp) ** 2 <= 2.0737, `${w}x${h}`)
    assert.ok(own * shownOf(own) ** 2 <= 8.3, 'nor a canvas larger than a 4K screen')
  }
  assert.equal(fineness(1, 1.25), 1.25, 'a small window has some to spare')
  assert.equal(shownOf(8.2944), 1)
})

test('explicit supersampling keeps its requested scale and is included in memory estimates', () => {
  const own = 1920 * 1080 / 1e6
  assert.equal(fineness(own, 1.25, true), 1.25)
  assert.equal(fineness(own, 1.5, true), 1.5)
  assert.equal(fineness(own, 1.5), 1)
  const [high, ultra] = needs(1920, 1080, 1, [{ sharp: 1.25, samples: 8, fullSize: true }, { sharp: 1.5, samples: 8, fullSize: true }])
  assert.ok(ultra > high)
})

test('a telephone starts low, goes up with good pictures and down with slow ones', () => {
  const q = createQuality(LIGHT.length, 2)
  assert.equal(q.level(), 2)
  for (let i = 0; i < 1200; i++) q.frame(16.7, i * 16.7)
  assert.ok(q.level() < 2)
  const slow = createQuality(LIGHT.length, 2)
  for (let i = 0; i < 60; i++) slow.frame(slow.level() === 2 ? 40 : 18, i * 40)
  assert.equal(slow.level(), 3, 'one step is enough when it keeps up there')
  const slower = createQuality(LIGHT.length, 2)
  for (let i = 0; i < 60; i++) slower.frame([18, 18, 40, 40, 18][slower.level()], i * 40)
  assert.equal(slower.level(), LIGHT.length - 1, 'and the last one is for a card that does not keep up with the one before')
})

test('a laptop with no card of its own is told from one that has it', () => {
  const name = (/** @type {string} */ who, /** @type {string} */ what) => `ANGLE (${who}, ${what} (0x00001234) Direct3D11 vs_5_0 ps_5_0, D3D11)`
  for (const [who, what] of [
    ['Intel', 'Intel(R) UHD Graphics'], ['Intel', 'Intel(R) HD Graphics 520'], ['Intel', 'Intel(R) Iris(R) Xe Graphics'], ['Intel', 'Intel(R) Arc(TM) Graphics'], ['Intel', 'Intel(R) Arc(TM) 140V GPU (16GB)'],
    ['AMD', 'AMD Radeon(TM) Graphics'], ['AMD', 'AMD Radeon(TM) Vega 8 Graphics'], ['AMD', 'AMD Radeon(TM) RX Vega 10 Graphics'], ['AMD', 'AMD Radeon 780M Graphics'], ['AMD', 'AMD Radeon(TM) 890M'],
    ['Qualcomm', 'Qualcomm(R) Adreno(TM) X1-85 GPU'], ['ARM', 'Mali-G715'], ['ARM', 'Immortalis-G720'], ['Samsung', 'Samsung Xclipse 940'], ['Imagination', 'PowerVR Rogue GE8320'], ['Apple', 'Apple GPU'], ['Microsoft', 'Microsoft Basic Render Driver'], ['Google', 'Vulkan 1.3.0 (SwiftShader Device (Subzero))']
  ]) assert.ok(isModest(name(who, what)), what)
  for (const [who, what] of [
    ['NVIDIA', 'NVIDIA GeForce RTX 3060 Laptop GPU'], ['NVIDIA', 'NVIDIA GeForce GTX 1650'], ['NVIDIA', 'NVIDIA T500'], ['AMD', 'AMD Radeon RX 6600M'], ['AMD', 'AMD Radeon RX 7700S'], ['AMD', 'AMD Radeon Pro 5500M'], ['Intel', 'Intel(R) Arc(TM) A370M Graphics'], ['Intel', 'Intel(R) Arc(TM) B580 Graphics']
  ]) assert.ok(!isModest(name(who, what)), what)
})

test('when coarser is no faster it does not go finer than it was', () => {
  // The light drawing starts low. Something that is not the drawing takes most of each picture.
  const [q, clock] = [createQuality(4, 1), start()]
  play(q, 120, (level) => [60, 45, 43, 42][level], clock)
  assert.equal(q.level(), 1)
})

test('a PC with no card of its own is not taken in by its first pictures: the finer level waits, and comes', () => {
  const [q, clock] = [createQuality(LIGHT.length, 3, true), start()]
  play(q, 2, () => 16.7, clock)
  assert.equal(q.level(), 3)
  play(q, 2, () => 16.7, clock)
  assert.equal(q.level(), 2, 'the lowest level is seen: not for long')
  play(q, 5, () => 16.7, clock)
  assert.equal(q.level(), 2, 'and the next waits, with more covers by then')
  play(q, 60, () => 16.7, clock)
  assert.equal(q.level(), 0)
})

test('a phone that needs the last level stays there, though it keeps up: the others stumble, and it tries them once in a while', () => {
  const pace = (/** @type {number} */ level) => (level === LIGHT.length - 1 ? 16.7 : 28)
  const [q, clock] = [createQuality(LIGHT.length, 3, true, true), start()]
  play(q, 2, pace, clock)
  assert.equal(q.level(), LIGHT.length - 1)
  const { changes } = clock
  play(q, 200, pace, clock)
  assert.equal(clock.changes, changes, 'three minutes of smooth pictures and not one that stumbles')
  play(q, 60, () => 16.7, clock)
  assert.ok(q.level() < LIGHT.length - 1, 'a card that was only busy is not left there')

  const [known, later] = [createQuality(LIGHT.length, LIGHT.length - 1, true, true), start()]
  play(known, 200, pace, later)
  assert.equal(later.changes, 0, 'and the next day it starts there')
})

test('on a screen of 144 a second it is sharp again once it moves evenly, though it does not fill the screen', () => {
  const [q, clock] = [createQuality(LIGHT.length, 3, true), start()]
  q.screen(1000 / 144)
  play(q, 60, (level) => [40, 15, 12, 9][level], clock)
  assert.equal(q.level(), 1)
  const { changes } = clock
  play(q, 600, (level) => [40, 15, 12, 9][level], clock)
  assert.ok(clock.changes - changes < 12, `${clock.changes - changes} changes in ten minutes`)
})

test('a phone draws sharper than before at every step, and never more than the budget', () => {
  const ratio = 2.75
  const own = (393 * 851 * ratio * ratio) / 1e6
  PHONE.forEach(({ sharp }, i) => {
    const [is, was] = [ratio * fineness(own, sharp), 2 * fineness(own * (2 / ratio) ** 2, (LIGHT[i] ?? LIGHT[LIGHT.length - 1]).sharp)]
    assert.ok(is > was, `step ${i}: ${is} for each of the page's pixels, and it was ${was}`)
    assert.ok((is / ratio) ** 2 * own < 2.08)
  })
})

test('the volumes that stay made go by what the device has', () => {
  const pc = (/** @type {number | null} */ free) => volumesKept({ handheld: false, modest: false, free })
  assert.deepEqual([null, 0, 700, 1500, 3000, 24000].map(pc), [12, 6, 6, 10, 24, 24])
  assert.equal(volumesKept({ handheld: false, modest: true, free: 24000 }), 12)
  // An old telephone of 4 GB or one that does not say it, and a new one.
  assert.deepEqual([undefined, 4, 8].map((memory) => volumesKept({ handheld: true, modest: true, free: null, memory })), [3, 3, 6])
})

test('only a PowerVR is drawn without the light format, however its name comes', () => {
  for (const name of ['PowerVR Rogue GE8320', 'ANGLE (Imagination Technologies, PowerVR Rogue GE8320, OpenGL ES 3.2)']) assert.ok(mixesBadly(name), name)
  for (const name of ['', 'null', 'WebKit WebGL', 'Adreno (TM) 610', 'Mali-G52 MC2', 'Xclipse 540', 'Apple GPU', 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)']) assert.ok(!mixesBadly(name), name)
})

test('what stands still is drawn finer only where the card has room for it', () => {
  assert.deepEqual([null, 0, 600, 700].map((free) => canRest(200, free)), [true, false, false, true])
})

test('one slow start does not hold a telephone at the lowest level for ever', () => {
  let kept = 'Mali-G57'
  const store = { read: () => kept, write: (/** @type {string} */ card) => void (kept = card) }
  assert.deepEqual([startsLast(store, 'Mali-G57'), startsLast(store, 'Mali-G57')], [true, false])
  // Another card, as after the phone is changed, was never marked.
  kept = 'Adreno (TM) 610'
  assert.equal(startsLast(store, 'Mali-G57'), false)
})

test('what was slow while things were still arriving is forgotten once they have', () => {
  const [q, clock] = [createQuality(PHONE.length, 3, true, true), start()]
  q.screen(1000 / 60)
  play(q, 3, () => 80, clock)
  assert.ok(q.level() > 3, 'it draws coarser while it loads, as before')
  assert.equal(q.afresh(), true)
  assert.equal(q.level(), 3)
  play(q, 2, () => 1000 / 60, clock)
  assert.equal(q.level(), 3)
  // And a card that cannot do it still ends where it can.
  play(q, 30, (level) => (level < PHONE.length - 1 ? 40 + (PHONE.length - level) * 10 : 1000 / 60), clock)
  assert.equal(q.level(), PHONE.length - 1)
})
