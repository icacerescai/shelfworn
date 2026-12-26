// SPDX-License-Identifier: GPL-3.0-or-later
// Ambient host typings for Orca sidebar panel globals.

interface OrcaPluginBridge {
  request(method: string, input?: unknown, options?: { signal?: AbortSignal, timeoutMs?: number }): Promise<unknown>
}

interface OrcaHost {
  plugin?: OrcaPluginBridge
}

interface Window {
  orca?: OrcaHost
  __shelfwornLocal?: unknown
  __shelfwornNowPlaying?: unknown
}
