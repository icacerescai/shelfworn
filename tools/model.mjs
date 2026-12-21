// Rebuilds public/models/case.glb and double.glb from blender/case.py, with the installed Blender and no window.
// double.glb is the case of two discs: the same parts, deeper, and a second tray that hangs from the spine (the names ending in _a).
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const blender = process.env.BLENDER || join(process.env.LOCALAPPDATA ?? '', 'Programs/Blender/blender.exe')
let failed = 0
for (const [out, ...more] of [['public/models/case.glb'], ['public/models/double.glb', '--double']]) {
  const { stdout, stderr, status, error } = spawnSync(blender, ['--background', '--factory-startup', '--python-exit-code', '1', '--python', 'blender/case.py', '--', out, ...more], { encoding: 'utf8', windowsHide: true })
  if (error) throw error
  console.log(`${out}\n${stdout.split('\n').filter((l) => /^PART/.test(l)).join('\n') || stdout + stderr}`)
  failed ||= status ?? 1
}
process.exit(failed)
