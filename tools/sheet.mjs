// Puts pictures side by side in one sheet to look at them together: node tools/sheet.mjs out.png cols scale a.png b.png …
import sharp from 'sharp'
const [out, cols, scale, ...files] = process.argv.slice(2)
const meta = await sharp(files[0]).metadata()
const w = Math.round(meta.width * Number(scale)), h = Math.round(meta.height * Number(scale))
const tiles = await Promise.all(files.map(async (f, i) => ({ input: await sharp(f).resize(w, h).toBuffer(), left: (i % Number(cols)) * w, top: Math.floor(i / Number(cols)) * h })))
const rows = Math.ceil(files.length / Number(cols))
await sharp({ create: { width: w * Number(cols), height: h * rows, channels: 3, background: '#222' } }).composite(tiles).png().toFile(out)
