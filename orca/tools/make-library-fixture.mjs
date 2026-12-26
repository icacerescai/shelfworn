// Deterministic synthetic multi-album, multi-disc local library fixture generator.
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Creates:
//   <root>/library/
//     Aurelia Quartet/2021 - Glass Harbor/       (1 disc, 2 tracks, cover.png)
//     Kestrel Ensemble/2023 - Twin Horizons/     (2 discs: CD 1 + CD 2, 5 tracks, cover.png)
//     Solstice Trio/2024 - Bare Sleeve/          (1 disc, 2 tracks, no cover)
//     escaped-link -> ../outside-secret          (junction escaping library root)
//   <root>/outside-secret/
//     Forbidden Artist/Escaped Album/            (must never be indexed or served)
//   <root>/empty-library/                        (empty directory for empty-state checks)
//
// Usage: node orca/tools/make-library-fixture.mjs <output-root>

import { mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { coverPng, wavBytes } from './make-fixture.mjs'

/** @param {string} root */
export async function makeMultiAlbumFixture(root) {
  const base = resolve(root)
  const libraryRoot = join(base, 'library')
  const outsideRoot = join(base, 'outside-secret')
  const emptyRoot = join(base, 'empty-library')

  await rm(base, { recursive: true, force: true })
  await mkdir(libraryRoot, { recursive: true })
  await mkdir(outsideRoot, { recursive: true })
  await mkdir(emptyRoot, { recursive: true })

  // Album 1: single disc with cover art
  const album1 = join(libraryRoot, 'Aurelia Quartet', '2021 - Glass Harbor')
  await mkdir(album1, { recursive: true })
  await writeFile(join(album1, '01 - Morning Tide.wav'), wavBytes(1.5, 11))
  await writeFile(join(album1, '02 - Lantern Drift.wav'), wavBytes(1.2, 12))
  await writeFile(join(album1, 'cover.png'), coverPng(256))

  // Album 2: 2-disc album with cover art
  const album2 = join(libraryRoot, 'Kestrel Ensemble', '2023 - Twin Horizons')
  const album2Cd1 = join(album2, 'CD 1')
  const album2Cd2 = join(album2, 'CD 2')
  await mkdir(album2Cd1, { recursive: true })
  await mkdir(album2Cd2, { recursive: true })
  await writeFile(join(album2Cd1, '01 - First Crossing.wav'), wavBytes(1.4, 21))
  await writeFile(join(album2Cd1, '02 - Ridge Signal.wav'), wavBytes(1.1, 22))
  await writeFile(join(album2Cd2, '01 - Return Echo.wav'), wavBytes(1.3, 23))
  await writeFile(join(album2Cd2, '02 - Night Beacon.wav'), wavBytes(1.0, 24))
  await writeFile(join(album2Cd2, '03 - Harbour Bell.wav'), wavBytes(0.8, 25))
  await writeFile(join(album2, 'cover.png'), coverPng(192))

  // Album 3: single disc without cover art (blankCover fallback)
  const album3 = join(libraryRoot, 'Solstice Trio', '2024 - Bare Sleeve')
  await mkdir(album3, { recursive: true })
  await writeFile(join(album3, '01 - Dry Wood.wav'), wavBytes(1.0, 31))
  await writeFile(join(album3, '02 - Paper Spine.wav'), wavBytes(0.9, 32))

  // Outside secret album + escaping junction/symlink
  const secretAlbum = join(outsideRoot, 'Forbidden Artist', 'Escaped Album')
  await mkdir(secretAlbum, { recursive: true })
  const secretWav = join(secretAlbum, '01 - Do Not Index.wav')
  const secretCover = join(secretAlbum, 'cover.png')
  await writeFile(secretWav, wavBytes(1.0, 99))
  await writeFile(secretCover, coverPng(128))

  const escapeJunction = join(libraryRoot, 'escaped-link')
  await symlink(outsideRoot, escapeJunction, process.platform === 'win32' ? 'junction' : 'dir')

  let fileSymlinkCreated = false
  try {
    await symlink(secretWav, join(album3, '99 - Escaped Track.wav'))
    await symlink(secretCover, join(album3, 'cover.png'))
    fileSymlinkCreated = true
  } catch {
    // Creating file symlinks may require elevation on Windows; junction test always applies.
  }

  return {
    root: base,
    libraryRoot,
    outsideRoot,
    emptyRoot,
    escapeJunction,
    secretWav,
    secretCover,
    fileSymlinkCreated
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const out = process.argv[2]
  if (!out) throw new Error('usage: node orca/tools/make-library-fixture.mjs <output-root>')
  const made = await makeMultiAlbumFixture(out)
  console.log(JSON.stringify(made, null, 2))
}
