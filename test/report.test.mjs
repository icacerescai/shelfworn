import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardIn, ISSUES, reportAddress } from '../src/report.js'
import { WORDS } from '../src/words.js'

const now = { version: '0.1.0', windows: 'Windows 11 Home 10.0.26300', card: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Laptop GPU (0x00002520) Direct3D11 vs_5_0 ps_5_0, D3D11)', light: false, discs: 250, track: { reason: 'format', codec: 'DSD' } }

test('a report has what helps, for the person to read before sending it', () => {
  for (const words of Object.values(WORDS)) {
    const to = new URL(reportAddress(now, words))
    assert.equal(to.origin + to.pathname, ISSUES)
    assert.deepEqual([...to.searchParams.keys()], ['title', 'body'])
    const body = to.searchParams.get('body') ?? ''
    for (const fact of ['Shelfworn 0.1.0', 'Windows 11 Home 10.0.26300', 'NVIDIA GeForce RTX 3060 Laptop GPU', 'Drawing: full', 'Discs: 250', 'Track: DSD, format']) assert.ok(body.includes(fact), fact)
    assert.ok(body.startsWith(words.report_what))
  }
})

test('nothing else gets into it, not even inside what it has', () => {
  const path = 'C:\\Users\\Somebody\\Music\\Artist - Disc\\01.flac'
  const body = new URL(reportAddress({ ...now, track: { reason: `${path} is broken`, codec: 'FLAC' } }, WORDS.en)).searchParams.get('body') ?? ''
  assert.ok(!/Somebody|Artist|Disc\\|[\\:]\\/.test(body.split('---')[1]), body)
  assert.ok(body.includes('Track: FLAC, failed'))
  assert.ok(!new URL(reportAddress({ ...now, track: null }, WORDS.en)).searchParams.get('body')?.includes('Track:'))
})

test('the card is told by its name', () => {
  for (const [said, name] of [
    ['ANGLE (Intel, Intel(R) UHD Graphics (0x00009A60) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel(R) UHD Graphics'],
    ['ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon(TM) Graphics'],
    ['Adreno (TM) 660', 'Adreno (TM) 660'], ['', '?']
  ]) assert.equal(cardIn(said), name)
})

test('a test build says which one it is, as About does', () => {
  const body = (/** @type {object} */ more) => new URL(reportAddress({ ...now, ...more }, WORDS.en)).searchParams.get('body') ?? ''
  assert.ok(body({ build: '0f432001d5a0' }).includes('- Shelfworn 0.1.0 (test build 0f432001d5a0)\n'))
  assert.ok(body({ build: null }).includes('- Shelfworn 0.1.0\n'))
  assert.ok(!body({ build: 'not a commit <b>' }).includes('test build'))
})
