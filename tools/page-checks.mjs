// The checks of the page that check.yml runs, in parts that each take a runner of their own. To add one, write its command
// in a part: one that is not too long, as what takes longest is what a pull request waits for. They run one after another
// and stop at the first that fails.
//
//   node tools/page-checks.mjs keys
import './own-folder.mjs'
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** @type {Record<string, string[]>} */
export const PARTS = {
  keys: [
    'node tools/search-flow.mjs',
    'node tools/keyboard-flow.mjs',
    'node tools/controller-flow.mjs',
    'node tools/menu-controller.mjs --shots',
    'node tools/help-fits.mjs',
    'node tools/double-motion.mjs',
    // The question of a newer version, over the shelf.
    'node tools/update-card.mjs'
  ],
  // Every sign of the app, on every screen: it takes long enough for a part of its own.
  symbols: ['node tools/symbols.mjs'],
  looks: [
    // The cover on a spine keeps its shape, with one disc and with more.
    'node tools/spine-art.mjs',
    'node tools/menu-live-video.mjs',
    'node tools/clearance.mjs',
    // One margin round every screen, and on a telephone the two rows begin and end together.
    'node tools/margins.mjs',
    'node tools/still.mjs',
    'node tools/full-screen.mjs',
    'node tools/contrast.mjs',
    'node tools/sliders.mjs',
    'node tools/fling.mjs',
    'node tools/fling.mjs --discs 500 --skin classic',
    // The disc of 0.3.2 is made from its own source.
    'git fetch --depth 1 origin tag v0.3.2',
    'node tools/rim.mjs'
  ],
  // The rule of docs/look.md, on every screen there is: PC, telephone, telephone on its side, the page of the Android app, and with large letters.
  rule: [
    'node tools/look.mjs --only pc --shots shots/look',
    'node tools/look.mjs --only side --lang en --scenes shelf,menu,settings-appearance,comic,first',
    'node tools/look.mjs --only tv --scenes shelf,menu,pad --shots shots/look',
    'node tools/look.mjs --only android --shots shots/look'
  ],
  'rule-phone': [
    'node tools/look.mjs --only phone --shots shots/look',
    'node tools/look.mjs --only phone --letters 1.3 --scenes shelf,menu,settings,question,first',
    'node tools/look.mjs --only phone --letters 2 --scenes shelf,menu,settings-appearance',
    // Where the bar hides once nothing is touched, and where it stays.
    'node tools/bar-hides.mjs',
    // What is heard as somebody goes about the app: it is here because this part is short.
    'node tools/touches.mjs'
  ],
  hand: [
    'node tools/scratch.mjs',
    'node tools/swipe.mjs',
    'node tools/opening.mjs',
    'node tools/signature-skip.mjs',
    'node tools/signature-return.mjs',
    'node tools/android-remote.mjs',
    // The telemetry: who is asked, its switch, and that nothing leaves before a yes where it starts off. It is here because this part is short.
    'node tools/usage.mjs',
    // What is found of the music wears its cover there, where no server answers a picture.
    'node tools/search-covers.mjs --shots shots/search-covers'
  ],
  // More songs than the lid has room for, with a finger, the wheel, the keys and a controller.
  list: ['node tools/long-list.mjs --only finger,small,large,side,tablet,still'],
  // And how the list reads, on the records of every colour.
  ink: ['node tools/long-list.mjs --only reads,colours,bars,pc,guide'],
  zoom: [
    // Nothing brings a view closer or farther, and in every shape of window the chosen thing is clear of the buttons.
    'node tools/framing.mjs',
    'node tools/zoom.mjs',
    'node tools/letters.mjs',
    // The plastic of a case: the colours under it are those of the files, and one window crosses it as it turns.
    'node tools/cases.mjs --phone --only flat --at hand,open --turn 0.35,-0.8 --theme dark,light --check',
    // Which colour format each card is given.
    'node tools/card-formats.mjs',
    // The app for Android, in a browser: it is here because this part is short.
    'node tools/android.mjs --shots',
    // What that page asks of the screen.
    'node tools/awake.mjs'
  ],
  // A mouse, with the music in AIMP, and in the menu. And what there is to see while the shelf comes: it is here because this part is short.
  mouse: ['node tools/try.mjs', 'node tools/menu.mjs', 'node tools/covers-come.mjs'],
  // The signature over the shelf that comes, in the app and at the door of the site: it takes long enough for a part of its own.
  signature: ['node tools/signature.mjs'],
  // The window goes to another screen or loses its card, and a telephone comes from outside: the music goes on.
  // And a book opens where it was shut, and says so when it takes long: those are here because this part is short.
  away: [
    'node tools/screens.mjs',
    'node tools/phone.mjs',
    'node tools/returns.mjs',
    // Started again, the disc that was left halfway is offered in the bar, and goes on with one tap.
    'node tools/resume.mjs',
    // A telephone's page that started out of sight has its shelf once it is seen.
    'node tools/black-return.mjs',
    'node tools/comics/epub-place.mjs',
    'node tools/comics/slow-book.mjs'
  ],
  // What goes wrong is said, and nothing important goes by unseen. It waits out real seconds, so it has a part of its own.
  // The music's button in the bar of a comic and of a book follows the press and the music: here because this part is short.
  trouble: ['node tools/trouble.mjs', 'node tools/sound-lost.mjs', 'node tools/comics/play.mjs'],
  more: [
    'node tools/first-covers.mjs --lookups',
    'node tools/lyrics-finger.mjs',
    'node tools/lyrics.mjs',
    // And its button, in the bar and in the menu: its word is read on its pill after a finger.
    'node tools/pills.mjs --shots shots/pills'
  ],
  // Everything there is to set: found, set, kept, and nothing of it cut.
  // And what is over a case that is out, as this part is short.
  settings: ['node tools/settings.mjs', 'node tools/over-case.mjs', 'node tools/together.mjs'],
  // The bar of what plays, its groups, and the menu on every screen.
  bar: ['node tools/menu-everywhere.mjs', 'node tools/bar.mjs', 'node tools/bar-groups.mjs'],
  // Music, comics and books on one shelf, and somebody who has them all in one folder.
  // And few of them, a series in its parts, and a jacket that is one picture.
  shelves: ['node tools/media.mjs --only covers,looks,new', 'node tools/comics/series.mjs'],
  // On the Shelf nothing goes into anything else: standing, going along, and as one is taken out and put back.
  // And the one in front has its name under it, clear of the bar; and one that is taken out keeps its edges.
  touching: [
    'node tools/comics/touching.mjs pc', 'node tools/comics/touching.mjs phone', 'node tools/comics/name.mjs', 'node tools/comics/whole.mjs',
    // Started again, the comic or the book that was being read is offered in the bar, or the next of its series: it is here because this part is short.
    'node tools/comics/go-on.mjs pc',
    'node tools/comics/go-on.mjs phone'
  ],
  // Somebody with a folder of each, somebody who comes from 0.5.0, and somebody whose settings of comics were damaged.
  folders: [
    'node tools/first-language.mjs', 'node tools/media.mjs --only three,old', 'node tools/one-screen.mjs', 'node tools/comics/shown.mjs', 'node tools/comics/damaged.mjs',
    // Floor goes both ways, with whatever takes it: it is here because this part is short.
    'node tools/floor.mjs'
  ],
  // What is taken at random.
  shuffle: [
    'node tools/shuffle.mjs',
    // What was counted of the person's use is deleted when they ask, and nothing else: it is here because this part is short.
    'node tools/comics/forget-uses.mjs pc',
    'node tools/comics/forget-uses.mjs phone',
    // And the pictures of the discs, once all the music is taken out.
    'node tools/comics/forget-discs.mjs'
  ],
  // A volume taken out, read and put back, and the trial page of each way of reading.
  reading: [
    'node tools/comics/walk.mjs',
    'node tools/comics/late.mjs',
    'node tools/comics/clear.mjs',
    'node tools/comics/epub-pictures.mjs',
    'node tools/reader/check.mjs'
  ],
  // What the volumes take of the card and of the memory.
  memory: [
    'node tools/comics/kept.mjs',
    'node tools/comics/rest.mjs',
    'node tools/comics/apart.mjs',
    // What a cover shows is what was printed on it.
    'node tools/comics/print.mjs',
    // The one the keys are on is lit along its edge, and with the mouse it is as it was.
    'node tools/comics/lit.mjs',
    // On the light page, the shadow of one that shuts goes in with its cover.
    'node tools/comics/shade.mjs',
    'node tools/bare-prints.mjs',
    // It is here because this part is short.
    'node tools/signature-short.mjs'
  ],
  // The shelf is there though the telephone was asleep while it was made, and whole though its volumes came in parts.
  asleep: [
    'node tools/comics/asleep.mjs',
    'node tools/comics/parts.mjs',
    // The light of a page as the reader takes it from the volume: it is here because this part is short, and that of the memory was full.
    'node tools/comics/soft.mjs light soft --only comic,novel',
    // By night the ground is the same with a volume in the hand, open and shut again: here for the same reason.
    'node tools/comics/ground.mjs'
  ]
}

// The short cases that a request into the version runs, by the areas of tools/what-changed.mjs: parts of the checks above,
// which stay whole for the run after the merge. The first four are the engine's set: on the PC and on a telephone the shelf
// comes, a disc opens and sounds, a comic opens and turns its pages, a book opens, and the menu changes what is set.
/** @type {Record<string, string[]>} */
export const WORKING = {
  'working-pc': ['node tools/comics/walk.mjs pc comic'],
  'working-phone': ['node tools/comics/walk.mjs phone comic'],
  'working-menu-pc': ['node tools/menu-everywhere.mjs --only pc'],
  'working-menu-phone': ['node tools/menu-everywhere.mjs --only phone'],
  'working-keys': ['node tools/keyboard-flow.mjs', 'node tools/controller-flow.mjs'],
  'working-look-pc': ['node tools/look.mjs --only pc --shots shots/look', 'node tools/contrast.mjs'],
  'working-look-phone': ['node tools/look.mjs --only phone --shots shots/look'],
  'working-settings-pc': ['node tools/settings.mjs --only pc'],
  'working-settings-phone': ['node tools/settings.mjs --only phone'],
  'working-bar-pc': ['node tools/bar.mjs --only pc'],
  'working-bar-phone': ['node tools/bar.mjs --only phone'],
  'working-framing-pc': ['node tools/framing.mjs --only monitor'],
  'working-framing-phone': ['node tools/framing.mjs --only phone'],
  'working-shelf': ['node tools/comics/name.mjs phone', 'node tools/comics/touching.mjs phone along'],
  'working-reading': ['node tools/comics/late.mjs', 'node tools/comics/epub-pictures.mjs'],
  'working-reader': ['node tools/reader/check.mjs'],
  'working-start': ['node tools/signature-short.mjs', 'node tools/signature-skip.mjs', 'node tools/signature-return.mjs'],
  'working-library': ['node tools/first-language.mjs', 'node tools/one-screen.mjs', 'node tools/returns.mjs'],
  'working-usage': ['node tools/usage.mjs'],
  'working-sound': ['node tools/touches.mjs', 'node tools/lyrics.mjs', 'node tools/scratch.mjs', 'node tools/sound-lost.mjs'],
  'working-shuffle': ['node tools/shuffle.mjs --only pc,phone'],
  'working-site': ['node web/build.mjs', 'node web/tools/smoke.mjs'],
  'working-mine': ['node web/build.mjs', 'node web/mine/check.mjs'],
  'working-android': ['node tools/android.mjs --shots'],
  'working-search': ['node tools/search-flow.mjs', 'node tools/search-covers.mjs --shots shots/search-covers']
}

/**
 * The commands of a part: a whole one, a short case, or `one-<part>-<n>`, a single command of a part with the fetch that it
 * needs before it. @param {string} name @returns {string[] | undefined}
 */
export function commandsOf(name) {
  const [, part, n] = /^one-(.+)-(\d+)$/.exec(name) ?? []
  if (!part) return PARTS[name] ?? WORKING[name]
  const all = PARTS[part] ?? []
  const at = Number(n)
  return all[at] ? all.slice(all[at - 1]?.startsWith('git fetch ') ? at - 1 : at, at + 1) : undefined
}

/**
 * Runs one check. One that failed after GitHub's machine had no room to bring something of the page (browser.mjs) says nothing of the
 * page: it is run again whole, once, and it is said. Any other failure is one at once.
 * @param {string} command @param {(program: string, args: string[]) => number | null} [run] @returns {number | null}
 */
export function check(command, run = (program, args) => spawnSync(program, args, { stdio: 'inherit' }).status) {
  const [program, ...args] = command.split(' ')
  const seen = process.env.NO_ROOM_SEEN = join(tmpdir(), 'no-room')
  for (let time = 1; ; time++) {
    rmSync(seen, { force: true })
    const status = run(program === 'node' ? process.execPath : program, args)
    if (status === 0 || time === 2 || !existsSync(seen)) return status
    console.log(`run again, once, as the machine had no room to bring ${readFileSync(seen, 'utf8').trim().split('\n').join(', ')}: ${command}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const part = process.argv[2] ?? ''
  const commands = commandsOf(part)
  if (!commands) throw new Error(`no part is called '${part}': there are ${[...Object.keys(PARTS), ...Object.keys(WORKING)].join(', ')}`)
  // The site is drawn by the processor where there is no card.
  if (part === 'working-site' || part === 'working-mine') process.env.SOFT = '1'
  for (const command of commands) {
    console.log(`::group::${command}`)
    const from = performance.now()
    const status = check(command)
    console.log('::endgroup::')
    const line = `${status === 0 ? 'ok' : 'FAILED'} ${((performance.now() - from) / 1000).toFixed(0)} s: ${command}`
    console.log(line)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`)
    if (status !== 0) {
      console.log(`::error::${command} failed`)
      process.exit(1)
    }
  }
}
