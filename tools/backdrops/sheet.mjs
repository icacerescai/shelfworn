// node tools/backdrops/sheet.mjs <out> <columns> <width of each> <picture>...: pictures side by side, to look at them.
import sharp from 'sharp'
const [out, columns, wide, ...files] = process.argv.slice(2)
const [n, w] = [Number(columns), Number(wide)]
const all = await Promise.all(files.map((f) => sharp(f).resize(w).toBuffer({ resolveWithObject: true })))
const h = Math.max(...all.map((a) => a.info.height))
await sharp({ create: { width: n * (w + 6) - 6, height: Math.ceil(all.length / n) * (h + 6) - 6, channels: 3, background: '#555' } }).composite(all.map(({ data }, i) => ({ input: data, left: (i % n) * (w + 6), top: Math.floor(i / n) * (h + 6) }))).jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toFile(out)
