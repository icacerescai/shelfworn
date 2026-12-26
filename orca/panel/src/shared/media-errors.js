// SPDX-License-Identifier: GPL-3.0-or-later
// User-facing audio format and local library error copy shared across Orca panels.

/**
 * Map a Shelfworn playback trouble code into a clear, honest sidebar message.
 * Explicitly notes when the host Electron/Chromium WebCodecs runtime lacks a
 * codec such as Ogg/Vorbis or an unsupported container such as WMA.
 * @param {string} what
 * @param {string} [about]
 * @param {string} [codec]
 */
export function mapMediaTrouble(what, about, codec) {
  const label = codec ? String(codec) : ''
  let said
  if (what === 'format') {
    if (/vorbis/i.test(label)) {
      said = 'Ogg/Vorbis decoding is not supported by this host WebCodecs runtime (FLAC, ALAC, AAC, MP3, Opus, WAV and AIFF are supported)'
    } else if (label) {
      said = `${label} is not supported by this host runtime`
    } else {
      said = 'this audio format is not supported by this host runtime'
    }
  } else {
    const words = {
      no_tracks: 'no playable tracks',
      unreadable: 'the file could not be read',
      empty_file: 'the file is empty',
      away_wait: 'the library folder went away',
      away: 'the library folder is gone',
      cloud_only: 'the file is online only',
      partly: 'only part of the file could be read'
    }
    said = words[/** @type {keyof typeof words} */ (what)] ?? String(what)
  }
  return about ? `${about}: ${said}` : said
}

/**
 * Map a folder validation or configuration error code into actionable user copy.
 * @param {unknown} error
 */
export function mapFolderError(error) {
  const reason = String(/** @type {{ message?: string }} */ (error)?.message ?? error ?? 'folder_unreadable')
  const words = {
    folder_invalid: 'Enter a valid local folder path.',
    folder_not_absolute: 'Enter an absolute folder path (for example, C:\\Music).',
    path_traversal: 'Folder path must not contain relative ".." or "." segments.',
    remote_folder_unsupported: 'Network/UNC paths are not supported; choose a local drive folder.',
    folder_missing: 'That folder does not exist.',
    folder_not_directory: 'That path is a file, not a folder.',
    folder_unreadable: 'That folder could not be read.',
    folder_overlaps_data_dir: 'Cannot select the plugin data directory as a music library.',
    picker_unsupported: 'Native folder picker is only available on Windows; enter a local folder path instead.',
    picker_busy: 'A folder picker window is already open.',
    storage_unavailable: 'Folder configuration is not available in this session.'
  }
  return words[/** @type {keyof typeof words} */ (reason)] ?? `Could not open folder: ${reason}`
}
