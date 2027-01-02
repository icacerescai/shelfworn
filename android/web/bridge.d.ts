// What the page and the Android half say to each other. docs/android.md explains it; this is what both are checked against.

// --- Files, over GET: from the page and from its workers -------------------------------------------------

/** The body of an answer that is not 2xx. gone 404, closed 403, away 503, bad 400, failed 500, and slow 504, only of a lookup */
export type FileTrouble = { error: 'gone' | 'closed' | 'away' | 'bad' | 'failed' | 'slow' }
/** GET /native/stat?path= · `size` in bytes and `mtime` in milliseconds, both 0 for a folder */
export type Stat = { dir: boolean, size: number, mtime: number }
/** GET /native/list?path= */
export type Listing = { entries: (Stat & { name: string })[] }

// --- Messages, only with the page itself ------------------------------------------------------------------

export type Song = {
  id: string
  title: string
  path: string
  seconds: number
  /** The disc it is of, where a line goes from disc to disc: without them it is the one of `play` */
  albumId?: string
  album?: string
  artist?: string
  /** Seconds: its part of a file that holds a whole disc; `to` is missing in the last */
  from?: number
  to?: number
}
/** The truth and not the wish: `playing` is sound coming out. `at` and `of` are seconds of the track, when it was sent */
/** `ended`: the queue ran out, and its last song is still the one named */
export type Now = { playing: boolean, loading: boolean, ended?: boolean, albumId: string | null, trackId: string | null, at: number, of: number }
export type Hello = {
  version: string
  /** As a report of a problem says it: "15 (API 35)" */
  android: string
  stillAvailable: boolean
  stillOn: boolean
  /** Of those in PLAYS (server/library/same.mjs), the ones this phone has a decoder for */
  formats: string[]
  now: Now
  /** Of the phone's own music volume, from 0 to 1 */
  volume: number
  /** Whether the phone is dark now */
  night: boolean
  /** Whether it takes the whole screen, as it was left the last time; null on a television, which has no bars to take away */
  full: boolean | null
  /** What moves it: `strength`, a motor that can be told how strong; `length`, one that is only told how long; null, none */
  motor: 'strength' | 'length' | null
  /** A folder chosen while Android had ended the app behind the picker: nobody was there to hear it */
  chosen: string | null
  /** Whether Android ended the page before this one, or the app with it, and not the person */
  returned: boolean
}

/** What the page asks for, by name: what goes with it, and what comes back */
export type Orders = {
  hello: [{}, Hello]
  /** `at`: the folder it opens at, by its path, to choose it again. `refuses`: this Android gives nobody the whole of Download, nor of a storage */
  choose: [{ at?: string }, { path: string | null, picker?: false, refuses?: boolean }]
  roots: [{}, { paths: string[] }]
  keep: [{ paths: string[] }, {}]
  play: [{ album: { id: string, title: string, artist: string }, tracks: Song[], index: number, at: number, paused: boolean }, {}]
  /** What is held around the song that sounds, `tracks[index]`, which goes on. `failed` when another one sounds by now */
  line: [{ tracks: Song[], index: number }, {}]
  /** Cancels pending changes to the line. */
  cancelLine: [{}, {}]
  /** Adds a small piece at either edge, if that edge is still present. */
  extend: [{ before: boolean, edge: string, tracks: Song[] }, {}]
  artwork: [{ albumId: string, jpeg: string | null }, {}]
  pause: [{}, {}]
  resume: [{}, {}]
  skip: [{ by: 1 | -1 }, {}]
  seek: [{ at: number }, {}]
  /** The disc can be reached by a hand, or no longer: with the music around it at hand, a grab is heard at once */
  ready: [{ on: boolean }, {}]
  /** `failed` if nothing plays. The disc stops under the hand */
  grab: [{}, {}]
  /** `by`: seconds of music, signed; a whole turn is 1.8. `at`: when the hand did it, the `timeStamp` of the event */
  turn: [{ by: number, at: number }, {}]
  /** The disc speeds up again from where it is, and the music goes on */
  release: [{ still: boolean, rate?: number }, {}]
  volume: [{ level: number }, {}]
  open: [{ url: string }, {}]
  /** The theme that was chosen: for the bars, and for the picture of the next start */
  theme: [{ theme: import('../../src/theme.js').Theme }, {}]
  /** The whole screen, without Android's bars and under the camera, or not. It is kept for the next start. `bad` on a television */
  full: [{ on: boolean }, {}]
  /** What keeps the screen on while the app is seen: something being read, or a disc that sounds, once asked for in Settings */
  awake: [{ reading: boolean, disc: boolean }, {}]
  stillBook: [{ on: boolean }, {}]
  still: [{ on: boolean }, { on: boolean }]
  /** One vibration of so many milliseconds, from 1 to 100. `strength`: from 1 to 255; without it, the phone's own */
  vibrate: [{ ms: number, strength?: number }, {}]
  /** Whether the Back button vibrates, which Android does by itself. It does until it is told */
  backVibrates: [{ on: boolean }, {}]
  leave: [{}, {}]
  /** One step of an update, by its name in src/updates.js. `bad` where the app has none */
  update: [{ what: import('../../src/updates.js').Step }, import('../../src/updates.js').State]
  /** The numbers of how it is used. `bad` where they have nowhere to go. `country`: of the phone's settings, looked at and not sent; `fell`: the page before this one did, by itself; `away`: it did not leave */
  usage: [{ what: 'hello' | 'stop' } | { what: 'send', notices: import('../../src/usage-list.js').Notice[] }, { country: string, fell: boolean } | { how: 'sent' | 'away' } | {}]
}
export type Order = keyof Orders
export type Answer = { id: number, ok: unknown } | { id: number, error: 'bad' | 'failed' }

/** What the Android half says without being asked */
export type Told =
  | { event: 'still', on: boolean }
  | ({ event: 'now' } & Now)
  | { event: 'trouble', what: 'format' | 'unreadable' | 'file_gone' | 'away' | 'closed' | 'empty_file' | 'failed', trackId: string }
  | { event: 'volume', level: number }
  /** The disc while a hand has it and until the music is as before: `at` seconds of the track, `rate` seconds of music per second, signed. `on: false` is the last, whoever ended it */
  | { event: 'scratch', trackId: string, at: number, tape: number | null, rate: number, held: boolean, on: boolean }
  | { event: 'back' }
  /** The phone went dark, or light */
  | { event: 'night', on: boolean }
  /** As `chosen` of Hello, when the page came before it */
  | { event: 'chosen', path: string }
  /** A remote's menu key, or its OK held down */
  | { event: 'menu' }
  /** There is a connection to the internet, and there was none, or another */
  | { event: 'connected' }
  /** How the update goes, and nobody asked */
  | ({ event: 'update' } & import('../../src/updates.js').State)
