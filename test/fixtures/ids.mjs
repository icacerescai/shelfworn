// A collection by its paths alone, on each kind of place there is, and the ids that its discs, tracks and volumes get.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'

const ROOTS = ['C:\\Users\\Íñigo\\Music', 'D:\\', 'e:\\Música & más', '\\\\nas\\music', '/storage/emulated/0/Music']
const COMICS = ['C:\\Comics', 'D:\\', '\\\\nas\\comics', '/storage/emulated/0/Comics']
/** @param {string} root @param {string} rest */
const under = (root, rest) => (root.startsWith('/') ? `${root}/${rest}` : `${root.replace(/\\$/, '')}\\${rest.replaceAll('/', '\\')}`)

/** @param {{ buildModel: (files: any[]) => any[], openComics: (how: any) => Promise<any>, reader: number }} code of a version; `reader`: the number its index of comics has */
export async function idsOf({ buildModel, openComics, reader }) {
  const tags = { artist: 'Nadie', album: 'Canción', title: 'Uno', number: 1, seconds: 200, codec: 'FLAC' }
  const files = ROOTS.flatMap((root) => [
    { path: under(root, 'Nadie/1999 - Canción/01 - Uno.flac'), root, size: 1, mtime: 1, kind: 'audio', tags },
    { path: under(root, 'NADIE/Sin tags/CD2/02 Dos.mp3'), root, size: 1, mtime: 1, kind: 'audio', tags: { seconds: 100, codec: 'MP3' } },
    { path: under(root, 'Entero/disco.flac'), root, size: 1, mtime: 1, kind: 'audio', tags: { seconds: 600, codec: 'FLAC' } },
    { path: under(root, 'Entero/disco.cue'), root, size: 1, mtime: 1, kind: 'cue', sheet: { performer: 'Otro', title: 'Entero', year: 2001, files: [{ name: 'disco.flac', tracks: [{ number: 1, title: 'A', performer: '', from: 0 }, { number: 2, title: 'B', performer: '', from: 300 }] }] } }
  ])
  const discs = buildModel(files).map((/** @type {any} */ d) => [d.id, ...d.tracks.map((/** @type {any} */ t) => t.id)].join(' ')).sort()

  // What was read of the comics is said to it as already known, so that none has to be there.
  /** @type {Record<string, string>} */
  const volumes = {}
  for (const root of COMICS) {
    if (!isAbsolute(root)) continue // a folder of Windows cannot be chosen anywhere else
    const data = await mkdtemp(join(tmpdir(), 'shelfworn-ids-'))
    try {
      const path = under(root, 'Serie Ñ/Tomo 01.cbz')
      await writeFile(join(data, 'comics.json'), JSON.stringify({ folders: [root] }))
      await writeFile(join(data, 'comics-index.json'), JSON.stringify({ reader, files: { [path]: { size: 5, mtime: 7, series: 'Serie Ñ', number: 1, title: '', pages: 3, rtl: null, kind: 'comic' } } }))
      const comics = await openComics({ data, scan: async () => ({ files: [{ path, root, size: 5, mtime: 7, kind: 'audio' }], closed: [], skipped: [] }) })
      await comics.refresh()
      await comics.settled()
      volumes[root] = comics.volumes[0]?.id
    } finally {
      await rm(data, { recursive: true, force: true })
    }
  }
  return { discs, volumes }
}
