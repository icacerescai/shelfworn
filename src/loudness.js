// How loud it is, said for a moment over the picture: where the volume changes and no control of it is in sight, as over the shelf,
// with a comic in the hand, or with the bar away. What is in sight already, the bar or the menu, says it by itself.
import { icon, make, mark, pct, say } from './parts.js'

const STAYS = 1200 // milliseconds after the last change

/** @returns {{ show: (level: number, language: string) => void, hide: () => void }} `level`: from 0, silence, to 1 */
export function createLoudness() {
  /** @type {{ all: HTMLElement, sign: HTMLElement, line: HTMLElement, says: HTMLElement } | null} */
  let made = null
  let timer = 0
  let shape = ''

  function build() {
    const [sign, says] = [make('span', 'loud-sign'), make('span', 'time')]
    const line = make('span', 'loud-line')
    const all = make('p', '', sign, line, says)
    all.id = 'loudness'
    all.setAttribute('role', 'status')
    document.body.append(all)
    return { all, sign, line, says }
  }
  function hide() {
    clearTimeout(timer)
    made?.all.classList.remove('on')
  }
  return {
    show(level, language) {
      const { all, sign, line, says } = made ??= build()
      const to = level ? 'loud' : 'mute'
      if (shape !== to) sign.replaceChildren(icon(shape = to))
      line.style.setProperty('--part', `${level * 100}%`)
      say(says, pct(level, language))
      // Over a panel or a page that is read there is no picture under it: it goes on top of all, with a ground of its own.
      const covered = document.body.classList.contains('reading') || document.querySelector('dialog:modal') !== null
      if (covered && 'showPopover' in all) {
        mark(all, 'popover', 'manual')
        if (!all.matches(':popover-open')) all.showPopover()
      } else all.removeAttribute('popover')
      all.classList.add('on')
      clearTimeout(timer)
      timer = window.setTimeout(hide, STAYS)
    },
    hide
  }
}
