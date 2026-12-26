// What a page's picture will take once decoded, told from its bytes before anything decodes it. Made here, small.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import sharp from 'sharp'
import { imageDimensions } from '../server/images.mjs'
import { pictureInfo } from '../server/library/comics/picture.mjs'

const le16 = (/** @type {number} */ n) => [n & 255, n >> 8]
/** A GIF whose screen is `screen` and whose frames are where and as large as said: its headers, with no pixels to speak of. @param {[number, number]} screen @param {[number, number, number, number][]} frames */
const gif = (screen, frames) => Buffer.from([
  ...Buffer.from('GIF89a'), ...le16(screen[0]), ...le16(screen[1]), 0x80, 0, 0, 0, 0, 0, 255, 255, 255,
  ...frames.flatMap(([x, y, w, h]) => [0x21, 0xf9, 4, 0, 0, 0, 0, 0, 0x2c, ...le16(x), ...le16(y), ...le16(w), ...le16(h), 0, 2, 2, 0x44, 0x01, 0]),
  0x3b
])

test('a GIF is as large as its screen or its frames reach, whichever is more', () => {
  const size = (/** @type {Buffer} */ b) => [pictureInfo(b).width, pictureInfo(b).height]
  assert.deepEqual(size(gif([40, 60], [[0, 0, 40, 60]])), [40, 60])
  assert.deepEqual(size(gif([1, 1], [[100, 50, 30, 20]])), [130, 70])
  assert.deepEqual(size(gif([100, 100], [[0, 0, 100, 100], [50, 50, 100, 100]])), [150, 150])
  for (const [what, bytes] of /** @type {const} */ ([
    ['a first frame wider than allowed', gif([1, 1], [[0, 0, 20000, 100]])],
    ['a frame of too many pixels', gif([1, 1], [[0, 0, 16000, 16000]])],
    ['one pushed out by its place', gif([100, 100], [[16000, 0, 1000, 10]])],
    ['a later frame', gif([10, 10], [[0, 0, 10, 10], [0, 0, 20000, 10]])],
    ['no frame at all', gif([10, 10], [])],
    ['something else before the first frame', Buffer.concat([gif([10, 10], []).subarray(0, -1), Buffer.from([0x7f]), gif([10, 10], [[0, 0, 10, 10]]).subarray(19)])]
  ])) assert.throws(() => pictureInfo(bytes), { code: 'invalid_image' }, what)
})

/** A box of an ISO file. @param {string} type @param {...(Buffer | number[])} inside */
function box(type, ...inside) {
  const body = Buffer.concat(inside.map((part) => Buffer.from(part))), head = Buffer.alloc(8)
  head.writeUInt32BE(8 + body.length)
  head.write(type, 4, 'latin1')
  return Buffer.concat([head, body])
}
const u16 = (/** @type {number} */ n) => [n >> 8, n & 255]
const u32 = (/** @type {number} */ n) => [...u16(n >>> 16), ...u16(n & 0xffff)]
/** An AV1 sequence header: the whole of one for a still picture, or the longer kind that lets a frame have a size of its own. @param {number} width @param {number} height @param {{ still?: boolean, bits?: number }} [how] */
function sequence(width, height, { still = true, bits } = {}) {
  let text = ''
  const put = (/** @type {number} */ value, /** @type {number} */ n) => { text += value.toString(2).padStart(n, '0') }
  const need = (/** @type {number} */ n) => bits ?? Math.max(1, (n - 1).toString(2).length)
  put(0, 3) // profile
  put(Number(still), 1)
  put(Number(still), 1) // reduced header
  if (still) put(0, 5)
  else {
    put(0, 1) // no timing
    put(0, 1) // no display delay
    put(0, 5) // one operating point
    put(0, 12)
    put(8, 5) // a level high enough to say a tier
    put(0, 1)
  }
  put(need(width) - 1, 4)
  put(need(height) - 1, 4)
  put(width - 1, need(width))
  put(height - 1, need(height))
  if (!still) {
    put(0, 1) // no frame ids
    put(0, 3)
    put(0, 4)
    put(0, 1) // no order hint
    put(0, 2) // no screen content tools
  }
  put(0, 3)
  const bytes = text.padEnd(Math.ceil(text.length / 8) * 8, '0').match(/.{8}/g)?.map((byte) => parseInt(byte, 2)) ?? []
  return Buffer.from([0x0a, bytes.length, ...bytes])
}
/** The start of a shown key frame after a `still: false` header, saying whether it has a size of its own. @param {boolean} own */
const frame = (own) => Buffer.from([0x32, 1, own ? 0x14 : 0x10])
/**
 * An AVIF of one item that says it is 1x1, whatever its AV1 data says.
 * @param {Buffer} data @param {{ type?: string, idat?: boolean, more?: Buffer[] }} [how]
 */
function avif(data, { type = 'av01', idat = false, more = [] } = {}) {
  const ftyp = box('ftyp', Buffer.from('avif'), u32(0), Buffer.from('avifmif1'))
  const iinf = box('iinf', u32(0), u16(1), box('infe', [2, 0, 0, 0], u16(1), u16(0), Buffer.from(type), [0]))
  const iprp = box('iprp', box('ipco', box('ispe', u32(0), u32(1), u32(1))))
  const meta = (/** @type {number} */ at) => box('meta', u32(0), iinf,
    box('iloc', [1, 0, 0, 0], [0x44, 0], u16(1), u16(1), u16(Number(idat)), u16(0), u16(1), u32(at), u32(data.length)),
    iprp, ...(idat ? [box('idat', data)] : []))
  const at = idat ? 0 : ftyp.length + meta(0).length + 8
  return Buffer.concat([ftyp, meta(at), ...(idat ? [] : [box('mdat', data)]), ...more])
}

test('an AVIF is bounded by what its AV1 data will be decoded to, not by the size it declares', () => {
  const delimiter = Buffer.from([0x12, 0])
  assert.equal(pictureInfo(avif(sequence(300, 200))).type, 'image/avif')
  assert.equal(pictureInfo(avif(Buffer.concat([delimiter, sequence(4000, 6000)]))).type, 'image/avif')
  assert.equal(pictureInfo(avif(Buffer.concat([sequence(5000, 7000, { still: false, bits: 16 }), frame(false)]))).height, 7000)
  assert.equal(pictureInfo(avif(sequence(300, 200))).width, 300, 'what it declares is not believed')
  // A grid's own item says what its tiles are put together into.
  const grid = (/** @type {number} */ w, /** @type {number} */ h) => Buffer.from([0, 1, 0, 0, ...u32(w), ...u32(h)])
  for (const [what, bytes] of /** @type {const} */ ([
    ['wider than allowed', avif(sequence(20000, 100))],
    ['too many pixels', avif(sequence(9000, 6000))],
    ['behind a delimiter', avif(Buffer.concat([delimiter, sequence(20000, 100)]))],
    ['a second header', avif(Buffer.concat([sequence(10, 10), sequence(20000, 100)]))],
    ['kept inside meta', avif(sequence(20000, 100), { idat: true })],
    ['a frame with a size of its own', avif(Buffer.concat([sequence(100, 100, { still: false, bits: 16 }), frame(true)]))],
    ['a frame before any header', avif(Buffer.concat([frame(false), sequence(100, 100, { still: false })]))],
    ['no sequence header', avif(delimiter)],
    ['no AV1 item', avif(sequence(10, 10), { type: 'mime' })],
    ['a grid too large', avif(grid(20000, 20000), { type: 'grid' })],
    ['moving pictures', avif(sequence(10, 10), { more: [box('moov')] })],
    ['moving pictures after a box with a long size', avif(sequence(10, 10), { more: [Buffer.from([0, 0, 0, 1, ...Buffer.from('free'), ...u32(0), ...u32(16)]), box('moov')] })]
  ])) assert.throws(() => pictureInfo(bytes), { code: 'invalid_image' }, what)
})

test('the size in an AV1 header is read as the encoder wrote it, whatever the file says beside it', async () => {
  for (const [width, height] of [[1, 1], [40, 60], [1000, 1500], [2481, 63]]) {
    const bytes = await sharp({ create: { width, height, channels: 3, background: '#e8e0cc' } }).avif({ effort: 0 }).toBuffer()
    assert.deepEqual(pictureInfo(bytes), { type: 'image/avif', width, height })
    const ispe = bytes.indexOf('ispe')
    bytes.writeUInt32BE(1, ispe + 8)
    bytes.writeUInt32BE(1, ispe + 12)
    assert.deepEqual(pictureInfo(bytes), { type: 'image/avif', width, height })
  }
})

test('a JPEG with stray bytes between its segments is read as browsers read it, and is as bounded', async () => {
  const jpg = await sharp({ create: { width: 40, height: 60, channels: 3, background: '#e8e0cc' } }).jpeg().toBuffer()
  const cut = 4 + jpg.readUInt16BE(4)
  const stray = (/** @type {number[] | Buffer} */ bytes, from = jpg) => Buffer.concat([from.subarray(0, cut), Buffer.from(bytes), from.subarray(cut)])
  for (const bytes of [[0, 0], [0xff, 0], [0x12, 0xff, 0, 0x34], Buffer.alloc(100000, 0x55)]) {
    assert.deepEqual(imageDimensions(stray(bytes)), { width: 40, height: 60 })
    assert.equal(pictureInfo(stray(bytes)).height, 60)
  }
  const huge = Buffer.from(jpg)
  huge.writeUInt16BE(60000, huge.indexOf(Buffer.from([0xff, 0xc0])) + 5)
  assert.throws(() => pictureInfo(stray([0, 0], huge)), { code: 'invalid_image' })
  assert.equal(imageDimensions(Buffer.concat([jpg.subarray(0, cut), Buffer.alloc(4 << 20)])), null)
  assert.equal(imageDimensions(Buffer.concat([jpg.subarray(0, 4), Buffer.from([0, 1]), Buffer.alloc(100, 0xff)])), null)
})
