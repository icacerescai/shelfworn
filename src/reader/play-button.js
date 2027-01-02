// The music's button in the bar of a comic and in that of a book: it says what a press will do.
import { musicSign } from '../parts.js'

/** @param {import('./reader.js').Music} music @param {{ play: string, pause: string, stop: string }} words @returns {{ button: HTMLButtonElement, sing: () => void }} `sing`: the music is another, or in another state */
export function createPlayButton(music, words) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'reader-music'
  const sign = musicSign()
  button.append(sign.svg)
  function sing() {
    const does = music.playing() ? 'pause' : 'play'
    sign.does(does)
    button.ariaLabel = button.title = `${words[does]}${words.stop}${music.title()}`
  }
  button.addEventListener('click', () => {
    music.toggle()
    sing()
  })
  sing()
  return { button, sing }
}
