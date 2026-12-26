import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clearedState,
  formatTimeMs,
  MAX_ARTWORK_DATA_URL_BYTES,
  normalizeState,
  projectPosition,
  validateArtworkResponse
} from '../../panel/src/now-playing/state-model.js'

const VALID_PNG_B64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
]).toString('base64')

const VALID_JPEG_B64 = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01
]).toString('base64')

test('normalizeState validates valid playing payload and sanitizes control chars without HTML escaping', () => {
  const state = normalizeState({
    revision: 'rev-1',
    sequence: 1,
    epoch: 'fixture-worker',
    status: 'playing',
    sourceId: 'sess-a',
    manual: true,
    sources: [
      { id: 'sess-a', label: 'Player\tAlpha\n' },
      { id: 'sess-a', label: 'Duplicate ignored' },
      { id: 'sess-b', label: '<script>alert(1)</script>' }
    ],
    title: '  <img src=x onerror=alert(1)> Track\u0007One  ',
    artist: 'Artist Name',
    album: 'Album Title',
    positionMs: 42_500.9,
    durationMs: 180_000,
    hasArt: true,
    artRevision: 'art-1'
  })

  assert.equal(state.revision, 'rev-1')
  assert.equal(state.status, 'playing')
  assert.equal(state.sourceId, 'sess-a')
  assert.equal(state.manual, true)
  assert.deepEqual(state.sources, [
    { id: 'sess-a', label: 'Player Alpha' },
    { id: 'sess-b', label: '<script>alert(1)</script>' }
  ])
  assert.equal(state.title, '<img src=x onerror=alert(1)> Track One')
  assert.equal(state.positionMs, 42_500)
  assert.equal(state.durationMs, 180_000)
  assert.equal(state.hasArt, true)
  assert.equal(state.artRevision, 'art-1')
})

test('normalizeState clears stale track data on idle, denied, and unavailable statuses', () => {
  for (const status of /** @type {const} */ (['idle', 'denied', 'unavailable'])) {
    const state = normalizeState({
      revision: `rev-${status}`,
      sequence: 1,
      epoch: 'fixture-worker',
      status,
      sourceId: 'sess-stale',
      manual: true,
      sources: [{ id: 'sess-stale', label: 'Stale Player' }],
      title: 'Stale Title',
      artist: 'Stale Artist',
      album: 'Stale Album',
      positionMs: 10_000,
      durationMs: 100_000,
      hasArt: true
    })
    assert.equal(state.title, '')
    assert.equal(state.artist, '')
    assert.equal(state.album, '')
    assert.equal(state.positionMs, null)
    assert.equal(state.durationMs, null)
    assert.equal(state.hasArt, false)
    if (status === 'denied' || status === 'unavailable') {
      assert.equal(state.sourceId, null)
      assert.deepEqual(state.sources, [])
    }
  }
})

test('normalizeState rejects malformed payloads', () => {
  assert.throws(() => normalizeState(null), TypeError)
  assert.throws(() => normalizeState({ revision: 123, status: 'playing' }), TypeError)
  assert.throws(() => normalizeState({ revision: '1', status: 'bogus' }), TypeError)
})

test('validateArtworkResponse accepts valid PNG and JPEG under 512 KiB and rejects stale/corrupt/oversized/SVG', () => {
  const pngRes = validateArtworkResponse(
    { revision: 'r1', dataUrl: `data:image/png;base64,${VALID_PNG_B64}` },
    'r1'
  )
  assert.equal(pngRes.ok, true)
  if (pngRes.ok) assert.equal(pngRes.mime, 'image/png')

  const jpegRes = validateArtworkResponse(
    { revision: 'r1', dataUrl: `data:image/jpeg;base64,${VALID_JPEG_B64}` },
    'r1'
  )
  assert.equal(jpegRes.ok, true)
  if (jpegRes.ok) assert.equal(jpegRes.mime, 'image/jpeg')

  const nullRes = validateArtworkResponse({ revision: 'r1', dataUrl: null }, 'r1')
  assert.equal(nullRes.ok, true)
  if (nullRes.ok) assert.equal(nullRes.dataUrl, null)

  // Stale revision rejected
  assert.equal(
    validateArtworkResponse({ revision: 'r0', dataUrl: `data:image/png;base64,${VALID_PNG_B64}` }, 'r1').ok,
    false
  )

  // SVG / external URL rejected
  assert.equal(
    validateArtworkResponse({ revision: 'r1', dataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, 'r1').ok,
    false
  )
  assert.equal(
    validateArtworkResponse({ revision: 'r1', dataUrl: 'https://example.com/cover.png' }, 'r1').ok,
    false
  )

  // Spoofed PNG magic rejected
  assert.equal(
    validateArtworkResponse({ revision: 'r1', dataUrl: `data:image/png;base64,${VALID_JPEG_B64}` }, 'r1').ok,
    false
  )

  // Oversized (>= 512 KiB encoded) rejected
  const hugePayload = VALID_PNG_B64 + 'A'.repeat(MAX_ARTWORK_DATA_URL_BYTES)
  assert.equal(
    validateArtworkResponse({ revision: 'r1', dataUrl: `data:image/png;base64,${hugePayload}` }, 'r1').ok,
    false
  )
})

test('projectPosition projects only while playing, freezes on pause, clamps bounds, and hides invalid', () => {
  const playing = { status: 'playing', positionMs: 10_000, durationMs: 20_000 }
  assert.deepEqual(projectPosition(playing, 1000, 6000), { positionMs: 15_000, durationMs: 20_000, fraction: 0.75 })
  assert.deepEqual(projectPosition(playing, 1000, 50_000), { positionMs: 20_000, durationMs: 20_000, fraction: 1 })

  const paused = { status: 'paused', positionMs: 10_000, durationMs: 20_000 }
  assert.deepEqual(projectPosition(paused, 1000, 6000), { positionMs: 10_000, durationMs: 20_000, fraction: 0.5 })

  assert.equal(projectPosition({ status: 'playing', positionMs: null, durationMs: 20_000 }, 1000, 2000), null)
  assert.equal(projectPosition({ status: 'playing', positionMs: 0, durationMs: 0 }, 1000, 2000), null)
  assert.equal(projectPosition(clearedState('idle'), 1000, 2000), null)
})

test('formatTimeMs formats minutes and hours cleanly', () => {
  assert.equal(formatTimeMs(0), '0:00')
  assert.equal(formatTimeMs(65_000), '1:05')
  assert.equal(formatTimeMs(3_661_000), '1:01:01')
})
