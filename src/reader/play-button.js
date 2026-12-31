// The music's button in the bar of a comic and in that of a book: it says what a press will do.
const SIGNS = { play: 'M8 5.5v13l10.5-6.5z', pause: 'M8 5.5v13M16 5.5v13' }

/** @param {import('./reader.js').Music} music @param {{ play: string, pause: string }} words @returns {{ button: HTMLButtonElement, sing: () => void }} `sing`: the music is another, or in another state */
export function createPlayButton(music, words) {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'reader-music'
  button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg>'
  const path = /** @type {SVGPathElement} */ (button.querySelector('path'))
  // Only what it says changes, and never the drawing itself: a finger may be on it, and one taken away under it is no press.
  function sing() {
    const does = music.playing() ? 'pause' : 'play'
    path.setAttribute('d', SIGNS[does])
    button.ariaLabel = button.title = `${words[does]}. ${music.title()}`
  }
  button.addEventListener('click', () => {
    music.toggle()
    sing()
  })
  sing()
  return { button, sing }
}
