/* global process, console */
// Compare complete JSONL matrices from cover-speed.mjs; values are milliseconds unless stated.
import { readFile } from 'node:fs/promises'

async function records(path) {
  const bytes = await readFile(path)
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8')
  return text.replace(/^\ufeff/, '').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
}
const median = values => {
  const a = [...values].sort((x, y) => x - y)
  return a.length % 2 ? a[Math.floor(a.length / 2)] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2
}
const pair = values => values.length ? `${Math.round(median(values))}/${Math.round(Math.max(...values))}` : '—'
const ratio = (a, b, field) => `${(median(a.map(x => x[field])) / median(b.map(x => x[field]))).toFixed(2)}×`
const key = r => `${r.n}|${r.image}|${r.slow}|${r.opening}`
const values = (group, period, field) => group.flatMap(r => r[period].map(job => job[field]).filter(value => Number.isFinite(value)))
const select = (all, item) => all.filter(r => key(r) === key(item))
const [before, first, ...refinements] = await Promise.all(process.argv.slice(2).map(records))
let after = first
for (const refined of refinements) {
  const keys = new Set(refined.map(key))
  after = [...after.filter(r => !keys.has(key(r))), ...refined]
}
const cases = before.filter((r, i) => before.findIndex(x => key(x) === key(r)) === i)

console.log('| Albums | JPEG | CPU | Opening | Before open | After open | Open speedup | Before swipe | After swipe | Swipe speedup |')
console.log('|---:|---|---:|---|---:|---:|---:|---:|---:|---:|')
for (const item of cases) {
  const a = select(before, item), b = select(after, item)
  if (a.length !== 5 || b.length !== 5) throw new Error(`Expected five runs for ${key(item)}, got ${a.length}/${b.length}`)
  console.log(`| ${item.n} | ${item.image} | ${item.slow}× | ${item.opening} | ${pair(a.map(x => x.opened))} | ${pair(b.map(x => x.opened))} | ${ratio(a, b, 'opened')} | ${pair(a.map(x => x.swipe))} | ${pair(b.map(x => x.swipe))} | ${ratio(a, b, 'swipe')} |`)
}
for (const period of ['openingSteps', 'swipeSteps']) {
  console.log(`\n${period}: per completed job, before → after median/worst ms; overlapping work is not additive.`)
  console.log('| Albums | JPEG | CPU | Opening | Scheduling | Worker queue | Read | Decode | Resize | Paint | Upload |')
  console.log('|---:|---|---:|---|---:|---:|---:|---:|---:|---:|---:|')
  for (const item of cases) {
    const a = select(before, item), b = select(after, item)
    const cells = ['schedule', 'queue', 'read', 'decode', 'resize', 'paint', 'upload'].map(field => `${pair(values(a, period, field))} → ${pair(values(b, period, field))}`)
    console.log(`| ${item.n} | ${item.image} | ${item.slow}× | ${item.opening} | ${cells.join(' | ')} |`)
  }
}
console.log('\nMemory MiB and disk KiB, median/worst snapshots, before → after:')
console.log('| Albums | JPEG | CPU | Opening | Browser memory | Mock cache disk |')
console.log('|---:|---|---:|---|---:|---:|')
for (const item of cases) {
  const a = select(before, item), b = select(after, item)
  const memory = `${pair(a.map(r => r.memoryMiB))} → ${pair(b.map(r => r.memoryMiB))}`
  const disk = `${pair(a.map(r => r.diskBytes / 1024))} → ${pair(b.map(r => r.diskBytes / 1024))}`
  console.log(`| ${item.n} | ${item.image} | ${item.slow}× | ${item.opening} | ${memory} | ${disk} |`)
}
const slowFps = record => {
  const frames = [...record.motion.frames].sort((a, b) => b - a)
  const slow = frames.slice(0, Math.max(1, Math.ceil(frames.length / 100)))
  return 1000 / (slow.reduce((a, b) => a + b, 0) / slow.length)
}
const fps = group => {
  const all = group.map(slowFps).filter(Number.isFinite)
  return all.length ? `${median(all).toFixed(1)}/${Math.min(...all).toFixed(1)}` : '—'
}
console.log('\nMovement worst 1% FPS, median/worst across runs:')
console.log('| Albums | JPEG | CPU | Opening | Before | After |')
console.log('|---:|---|---:|---|---:|---:|')
for (const item of cases) {
  console.log(`| ${item.n} | ${item.image} | ${item.slow}× | ${item.opening} | ${fps(select(before, item))} | ${fps(select(after, item))} |`)
}
const server = after.flatMap(record => record.serverSteps)
const hits = server.filter(step => step.hit).map(step => step.read)
const misses = server.filter(step => !step.hit && !step.bypass).map(step => step.transform)
const bypasses = server.filter(step => step.bypass).length
console.log(`\nMock cache: ${hits.length} hits, disk-read median/worst ${pair(hits)} ms; ${misses.length} misses, resize/encode median/worst ${pair(misses)} ms; ${bypasses} already-small images returned directly.`)
