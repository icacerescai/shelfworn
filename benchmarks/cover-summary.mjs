/* global process, console */
// Summarize one or more JSONL files produced by cover-speed.mjs.
import { readFile } from 'node:fs/promises'

const median = values => {
  const sorted = [...values].sort((a, b) => a - b)
  const i = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2
}
const pair = values => values.length ? `${Math.round(median(values))}/${Math.round(Math.max(...values))}` : '-'

for (const path of process.argv.slice(2)) {
  const bytes = await readFile(path)
  // Windows PowerShell 5 writes redirected output as UTF-16LE; newer shells use UTF-8.
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? bytes.toString('utf16le') : bytes.toString('utf8')
  const records = text.replace(/^\ufeff/, '').trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
  console.log(`\n${path}: median/worst ms; memory MiB; disk KiB`)
  console.log('| Albums | Image | Slow | Opening | Open | Swipe | Memory | Disk |')
  console.log('|---:|---|---:|---|---:|---:|---:|---:|')
  for (const n of [40, 500]) for (const image of ['small', 'large']) for (const slow of [4, 6]) for (const opening of ['cold', 'second']) {
    const group = records.filter(r => r.n === n && r.image === image && r.slow === slow && r.opening === opening)
    if (!group.length) continue
    console.log(`| ${n} | ${image} | ${slow} | ${opening} (${group.length}) | ${pair(group.map(r => r.opened))} | ${pair(group.map(r => r.swipe))} | ${pair(group.map(r => r.memoryMiB))} | ${pair(group.map(r => r.diskBytes / 1024))} |`)
    for (const period of ['openingSteps', 'swipeSteps']) {
      const jobs = group.flatMap(r => r[period])
      const fields = ['schedule', 'queue', 'read', 'decode', 'resize', 'paint', 'upload']
      const stats = fields.map(name => `${name} ${pair(jobs.map(job => job[name]).filter(value => Number.isFinite(value)))}`)
      console.log(`  ${period} per completed job, median/worst ms (${jobs.length} jobs; stages may overlap): ${stats.join(', ')}`)
    }
  }
}
