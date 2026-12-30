// Four-step teach-by-doing tutorial: runs once for a new user after discs appear, never over setup
// dialogs, never forced on existing users, skippable with every input, and repeatable from Help.
// Pure (no DOM globals): node --test checks every state transition.

/** @typedef {'browse' | 'open' | 'play' | 'menu'} TutorialStep */
/** @type {readonly TutorialStep[]} */
export const STEPS = ['browse', 'open', 'play', 'menu']

export const STORAGE_KEY = 'tutorial'

/** Any persisted preference key from earlier versions identifies an existing user (excluding language, which first-run setup may write before folders are chosen). */
export const EXISTING_KEYS = [
  'seen', 'volume', 'order', 'skin', 'video', 'guides', 'touches', 'touch-volume', 'opening-sound', 'hint', 'lyrics'
]

/** @param {(key: string) => string | null} read */
export const isExistingUser = (read) => EXISTING_KEYS.some((key) => read(key) !== null)

/**
 * @param {{
 *   read: (key: string) => string | null,
 *   write: (key: string, value: string) => void,
 *   changed: (step: number | null) => void,
 *   existing?: boolean
 * }} io
 */
export function createTutorial({ read, write, changed, existing }) {
  /** @type {number | null} */
  let current = null

  /** @param {number | null} next */
  function set(next) {
    if (current === next) return
    current = next
    changed(next)
  }

  return {
    active: () => current !== null,
    step: () => current,
    /**
     * Starts the tutorial. Automatic first-run starts only when the user is genuinely new, has discs,
     * and no setup dialog is open. Manual replay from Help always restarts at step 0.
     * @param {{ manual: boolean, hasDiscs: boolean, blocked: boolean }} how
     * @returns {boolean}
     */
    start({ manual, hasDiscs, blocked }) {
      if (!hasDiscs || blocked) return false
      if (!manual) {
        const kept = read(STORAGE_KEY)
        if (kept !== null) return false
        if (existing ?? isExistingUser(read)) {
          write(STORAGE_KEY, 'existing')
          return false
        }
      }
      set(0)
      return true
    },
    /**
     * Records a real user action. Advancing is monotonic for browse/open/play; opening the menu
     * finishes the tutorial only on the final step so checking settings early does not dismiss it.
     * @param {TutorialStep} action
     * @returns {boolean} whether the tutorial advanced or finished
     */
    done(action) {
      if (current === null) return false
      const index = STEPS.indexOf(action)
      if (index < 0) return false
      if (action === 'menu' && current < STEPS.length - 1) return false
      if (index < current) return false
      if (index + 1 >= STEPS.length) {
        write(STORAGE_KEY, 'done')
        set(null)
      } else {
        set(index + 1)
      }
      return true
    },
    /** Ends the tutorial immediately and marks it skipped so it never auto-opens again. */
    skip() {
      if (current === null) return false
      write(STORAGE_KEY, 'skipped')
      set(null)
      return true
    }
  }
}
