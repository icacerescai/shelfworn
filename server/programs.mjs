// Windows' own programs and the card's, by their whole path: asked for by name alone, Windows runs the first
// one of that name in the folder it was started from, or in any of the PATH's.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

/** @param {Record<string, string | undefined>} [env] */
export function programs(env = process.env) {
  const windows = env.SystemRoot || 'C:\\Windows'
  return {
    powershell: join(windows, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    taskkill: join(windows, 'System32', 'taskkill.exe'),
    /** Where its driver puts it, now and years ago; null without one. */
    nvidia: (process.platform === 'linux' ? ['/usr/bin/nvidia-smi'] : [join(windows, 'System32', 'nvidia-smi.exe'), join(env.ProgramFiles || 'C:\\Program Files', 'NVIDIA Corporation', 'NVSMI', 'nvidia-smi.exe')]).find((path) => existsSync(path)) ?? null
  }
}
export const PROGRAMS = programs()
