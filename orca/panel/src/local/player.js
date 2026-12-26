// SPDX-License-Identifier: GPL-3.0-or-later
// Host-injected local audio player adapter for the Shelfworn Orca panel.
// Leaves globalThis.fetch, globalThis.Worker and AudioWorklet.prototype.addModule
// untouched so the Three.js stage loads relative GLB models normally.

import { createLocalFeederWorkerClass } from './feeder-worker-client.js'
import { localDirectPlayer } from './direct.js'

export const LOCAL_FEEDER_URL = '/src/players/feeder.js'

/**
 * @param {{ bridge: any, workerUrl: string, reelUrl: string, listener: any, WorkerImpl?: any }} options
 */
export function createLocalPlayer({ bridge, workerUrl, reelUrl, listener, WorkerImpl = globalThis.Worker }) {
  const LocalFeederWorker = createLocalFeederWorkerClass({ bridge, workerUrl, WorkerImpl })
  const player = localDirectPlayer(listener, {
    createFeeder: () => new LocalFeederWorker(LOCAL_FEEDER_URL, { type: 'module' }),
    localFetch: (url, init) => bridge.localFetch(url, init),
    reelUrl
  })
  return {
    player,
    dispose: () => player.dispose()
  }
}
