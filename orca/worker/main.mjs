// SPDX-License-Identifier: GPL-3.0-or-later
import { register } from './bridge.mjs'
import { launchHelper } from './helper.mjs'
import { libraryConfigFromEnv, localConfigDirFromEnv, registerLocal } from './local-bridge.mjs'

/** @type {(() => Promise<void>) | undefined} */
let close
/** @type {(() => Promise<void>) | undefined} */
let closeLocal

/** @param {any} orca */
export default function activate(orca) {
  close = register(orca, launchHelper)
  // The local library handlers never launch the native Windows-session helper;
  // it starts only on an explicit snapshot request from the Now Playing panel.
  closeLocal = registerLocal(orca, {
    ...libraryConfigFromEnv(),
    configDir: localConfigDirFromEnv()
  })
}

export async function deactivate() {
  await closeLocal?.()
  closeLocal = undefined
  await close?.()
  close = undefined
}
