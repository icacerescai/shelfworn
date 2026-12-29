import assert from 'node:assert/strict'
import { test } from 'node:test'

test('the page turns the disc on a telephone as it does on the PC', async () => {
  /** @type {any[]} */
  const asked = []
  /** @type {any} */
  const android = { postMessage: (/** @type {string} */ text) => void asked.push(JSON.parse(text)) }
  Object.assign(globalThis, { android })
  const { createScratch } = await import('../android/web/scratch.js')
  const says = async (/** @type {object} */ what) => {
    android.onmessage({ data: JSON.stringify(what) })
    await new Promise((resolve) => setTimeout(resolve))
  }
  let playing = false
  const disc = createScratch(() => playing, () => 7)
  assert.equal(disc.grab(), false)
  playing = true
  disc.turn(1, 1)
  disc.release()
  assert.equal(asked.length, 0, 'nobody holds it')

  assert.equal(disc.grab(), true)
  assert.equal(disc.grab(), false, 'it is held already')
  assert.deepEqual(disc.place(), { at: 7, tapeAt: NaN, rate: 0, scratching: true, session: 0 })
  disc.turn(-0.02, 1234.5)
  disc.turn(NaN, 1240)
  await says({ event: 'scratch', trackId: 'a', at: 6.5, tape: 106.5, rate: -2, held: true, on: true })
  const place = disc.place()
  assert.ok(place && place.rate === -2 && place.at <= 6.5 && place.at > 6.2)
  disc.release(true)
  assert.equal(asked.at(-1).still, true, 'the app is told that nobody threw it')
  assert.ok(disc.place(), 'the disc is still on its way back')
  assert.equal(disc.grab(), true, 'and can be taken again')
  for (const { id } of asked.filter((what) => what.do === 'grab')) await says({ id, ok: {} })
  disc.release()
  await says({ event: 'scratch', trackId: 'a', at: 6.7, tape: null, rate: 1, held: false, on: false })
  assert.deepEqual(disc.place(), { session: 0 })
  disc.turn(1, 1)
  assert.deepEqual(asked.map((what) => [what.do, what.by, what.at]), [['grab', undefined, undefined], ['turn', -0.02, 1234.5], ['release', undefined, undefined], ['grab', undefined, undefined], ['release', undefined, undefined]])

  // The app may say no: the music had just stopped.
  assert.equal(disc.grab(), true)
  await says({ id: asked[asked.length - 1].id, error: 'failed' })
  assert.deepEqual(disc.place(), { session: 1 }, 'the hand has lost it')
  // A call takes the disc out of the hand.
  disc.grab()
  await says({ id: asked[asked.length - 1].id, ok: {} })
  await says({ event: 'scratch', trackId: 'a', at: 3, tape: null, rate: 1, held: false, on: false })
  const before = asked.length
  disc.turn(1, 1)
  disc.release()
  assert.equal(asked.length, before)
})

/**
 * Android's half as Deck.kt is, with nothing but who holds the disc, and with messages that take their time both ways, always in
 * their order. A page that is busy hears nothing until it is done.
 * @param {(ms: number) => number} [late] what a message takes
 */
async function slowPhone(late = (ms) => ms) {
  // The page listens to the one it found first.
  /** @type {any} */
  const android = Reflect.get(globalThis, 'android') ?? {}
  Object.assign(globalThis, { android })
  const { createScratch } = await import('../android/web/scratch.js')
  let now = 0
  let state = 'warm'
  let since = 0
  /** @type {{ at: number, to: 'phone' | 'page', what: any }[]} */
  const way = []
  const last = { phone: 0, page: 0 }
  const send = (/** @type {'phone' | 'page'} */ to, /** @type {any} */ what) => way.push({ at: (last[to] = Math.max(last[to], now + late(10))), to, what })
  const say = (/** @type {boolean} */ on) => send('page', { event: 'scratch', trackId: 'a', at: 5, tape: null, rate: 1, held: state === 'held' || state === 'waiting', on })
  const become = (/** @type {string} */ next) => { state = next; since = now }
  const does = {
    grab: () => become(state === 'loose' ? 'held' : state === 'warm' ? 'waiting' : state),
    turn() {},
    release() {
      if (state === 'waiting') { become('warm'); say(false) } else if (state === 'held') become('loose')
    }
  }
  android.postMessage = (/** @type {string} */ text) => send('phone', JSON.parse(text))
  /** @param {number} ms */
  async function goOn(ms) {
    for (const end = now + ms; now < end; now += 4) {
      if (state === 'waiting' && now - since > 8) become('held')
      if (state === 'loose' && now - since > 3000) { become('warm'); say(false) } else if (state !== 'warm' && now % 16 === 0) say(true)
      const due = way.filter((m) => m.at <= now)
      way.splice(0, way.length, ...way.filter((m) => m.at > now))
      for (const { to, what } of due) {
        if (to === 'page') {
          android.onmessage({ data: JSON.stringify(what) })
          // Each message is a turn of its own, and what waited for it goes on before the next one.
          await null
          await null
        } else {
          does[/** @type {'grab' | 'turn' | 'release'} */ (what.do)]()
          send('page', { id: what.id, ok: {} })
        }
      }
    }
  }
  return { disc: createScratch(() => true, () => 5), goOn, get state() { return state } }
}

test('a hand that takes the disc again as it is being given back can let go of it', async () => {
  const phone = await slowPhone()
  assert.equal(phone.disc.grab(), true)
  await phone.goOn(200)
  phone.disc.release()
  while (phone.state !== 'warm') await phone.goOn(4)
  // Android has just given it back, and what it says of that is on its way.
  assert.equal(phone.disc.grab(), true)
  await phone.goOn(300)
  assert.equal(phone.state, 'held')
  phone.disc.release()
  await phone.goOn(4000)
  assert.equal(phone.state, 'warm', 'Android goes on holding the disc still, in silence, with nobody there')
})

test('two short touches, one after the other, leave nobody holding the disc', async () => {
  const phone = await slowPhone()
  phone.disc.grab()
  await phone.goOn(4)
  phone.disc.release()
  await phone.goOn(4)
  assert.equal(phone.disc.grab(), true)
  await phone.goOn(200)
  phone.disc.release()
  await phone.goOn(4000)
  assert.equal(phone.state, 'warm', 'Android goes on holding the disc still, in silence, with nobody there')
})

test('however slow the page and Android are to hear each other, no letting go is lost', async () => {
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  let lost = 0
  for (let n = 0; n < 60; n++) {
    const phone = await slowPhone(() => 2 + random() ** 3 * 400)
    for (let touch = 0; touch < 6; touch++) {
      phone.disc.grab()
      await phone.goOn(4 + random() ** 2 * 500)
      phone.disc.turn(-0.1, 1)
      phone.disc.release()
      await phone.goOn(random() < 0.5 ? 2900 + random() * 400 : random() * 300)
    }
    await phone.goOn(5000)
    if (phone.state !== 'warm') lost++
    assert.equal(phone.disc.place().scratching, undefined, 'the page knows that it is over')
  }
  assert.equal(lost, 0, `${lost} times of 60 Android was left holding the disc`)
})
