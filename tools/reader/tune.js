// A quiet tune, made up here, to hear the paper over something. It is worked out once, and goes round.

/** @returns {import('../../src/reader/reader.js').Music & { stop: () => void }} */
export function createTune() {
  /** @type {AudioContext | null} */
  let context = null
  let on = false
  function begin() {
    const made = new AudioContext()
    const { sampleRate } = made
    const long = 16
    const buffer = made.createBuffer(2, long * sampleRate, sampleRate)
    const chords = [[57, 64, 67, 72], [53, 60, 64, 69], [48, 60, 64, 67], [55, 62, 65, 71]]
    for (let ear = 0; ear < 2; ear++) {
      const data = buffer.getChannelData(ear)
      const strike = (/** @type {number} */ note, /** @type {number} */ at, /** @type {number} */ loud, /** @type {number} */ falls) => {
        const hz = 440 * 2 ** ((note - 69) / 12) * (1 + (ear ? 0.0006 : -0.0006))
        for (let i = 0; i < 4 * sampleRate; i++) {
          const t = i / sampleRate
          data[Math.floor(at * sampleRate + i) % data.length] += loud * Math.min(1, t * 60) * Math.exp(-t * falls) * (Math.sin(2 * Math.PI * hz * t) + 0.25 * Math.sin(4 * Math.PI * hz * t))
        }
      }
      chords.forEach((chord, bar) => {
        strike(chord[0] - 12, bar * 4, 0.12, 0.7)
        for (let k = 0; k < 8; k++) strike(chord[(k * 3 + bar) % 4] + (k % 4 === 3 ? 12 : 0), bar * 4 + k * 0.5, k % 2 === ear ? 0.07 : 0.045, 1.9)
      })
    }
    const source = new AudioBufferSourceNode(made, { buffer, loop: true })
    source.connect(made.destination)
    source.start()
    return made
  }
  return {
    playing: () => on,
    title: () => 'Lamplight, a made-up tune',
    toggle() {
      on = !on
      context ??= begin()
      void (on ? context.resume() : context.suspend())
    },
    stop() {
      on = false
      void context?.suspend()
    }
  }
}
