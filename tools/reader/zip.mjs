// A CBZ made up for the checks: the files as they are, not pressed.
import { Buffer } from 'node:buffer'
import { crc32 } from 'node:zlib'

/** @param {[string, Buffer][]} files */
export function zipOf(files) {
  const parts = /** @type {Buffer[]} */ ([])
  const listed = /** @type {Buffer[]} */ ([])
  let at = 0
  for (const [name, body] of files) {
    const own = Buffer.alloc(30)
    own.writeUInt32LE(0x04034b50, 0)
    own.writeUInt16LE(20, 4)
    own.writeUInt16LE(0x0800, 6) // its name is in UTF-8
    own.writeUInt32LE(crc32(body), 14)
    own.writeUInt32LE(body.length, 18)
    own.writeUInt32LE(body.length, 22)
    own.writeUInt16LE(Buffer.byteLength(name), 26)
    const line = Buffer.alloc(46)
    line.writeUInt32LE(0x02014b50, 0)
    own.copy(line, 6, 4, 30)
    line.writeUInt32LE(at, 42)
    listed.push(line, Buffer.from(name))
    parts.push(own, Buffer.from(name), body)
    at += 30 + Buffer.byteLength(name) + body.length
  }
  const directory = Buffer.concat(listed)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, directory, end])
}
