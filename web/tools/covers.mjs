// node web/tools/covers.mjs [id ...]: draws the samples' covers. Original artwork, all of it made here by
// code. The app prints a cover on the disc, cut to a circle with a hole of 0.3 of its radius, so each one is
// composed as a ring: nothing that matters in the middle or the corners.
import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import { seeded } from '../../src/art.js'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../discs/covers')
const S = 900
const C = S / 2
const times = (/** @type {number} */ n, /** @type {(i: number) => string} */ draw) => Array.from({ length: n }, (_, i) => draw(i)).join('')
const polar = (/** @type {number} */ r, /** @type {number} */ deg) => [C + r * Math.cos((deg * Math.PI) / 180), C + r * Math.sin((deg * Math.PI) / 180)].map((v) => v.toFixed(1)).join(' ')
const ground = (/** @type {string} */ fill) => `<rect width="${S}" height="${S}" fill="${fill}"/>`
const ramp = (/** @type {string} */ id, /** @type {string[]} */ stops, at = 'x1="0" y1="0" x2="0" y2="1"') =>
  `<linearGradient id="${id}" ${at}>${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`

/** @type {Record<string, (random: () => number) => string>} */
const COVERS = {
  // A shelf of lying boxes, and the one somebody has just lifted.
  'take-one-out': () => `${ground('#E0568F')}${times(13, (i) => {
    const y = 40 + i * 66
    const x = [-60, 120, 30, -20, 180][i % 5]
    return i === 3 ? '' : `<rect x="${x}" y="${y}" width="${[620, 760, 560, 840, 700][i % 5]}" height="50" rx="6" fill="#C43E77"/>`
  })}<rect x="150" y="150" width="640" height="62" rx="7" fill="#F5EBDD" transform="rotate(-7 470 181)"/>`,
  // Thirty-two bars, as the piece has: the aria, thirty variations, the aria again.
  'open-goldberg': () => `${ground('#EFE7D8')}${times(32, (i) => {
    const a = -90 + (i * 360) / 32
    const long = 175 + 105 * Math.abs(Math.sin(i * 0.9)) + (i % 3 === 2 ? 50 : 0)
    return `<path d="M${polar(172, a)}L${polar(172 + long, a)}" stroke="${i === 0 || i === 31 ? '#B5372B' : '#211C1A'}" stroke-width="${i % 3 === 2 ? 30 : 17}"/>`
  })}`,
  // One lit window in a block that sleeps.
  'stay-awake': (random) => `<defs>${ramp('n', ['#0E1B33', '#1C2F4F', '#31405C'])}</defs>${ground('url(#n)')}${times(7, (c) => times(8, (r) => {
    const lit = c === 5 && r === 2
    return `<rect x="${52 + c * 116}" y="${38 + r * 108}" width="84" height="74" fill="${lit ? '#FFC65C' : ['#16253F', '#1A2B48', '#13203A'][Math.floor(random() * 3)]}"/>${lit ? `<path d="M${52 + c * 116} ${38 + r * 108 + 74}v-24q42 -22 84 0v24z" fill="#8C4A1E"/>` : ''}`
  }))}`,
  'rain-skylight': (random) => `<defs>${ramp('r', ['#5E7C86', '#86A09F', '#B9C4B6'])}</defs>${ground('url(#r)')}${times(210, () => {
    const [x, y, l] = [random() * 980 - 40, random() * 900, 20 + random() ** 3 * 190]
    return `<path d="M${x.toFixed(0)} ${y.toFixed(0)}l${(-l * 0.16).toFixed(0)} ${l.toFixed(0)}" stroke="#F3F1E4" stroke-opacity="${(0.15 + random() * 0.6).toFixed(2)}" stroke-width="${(1 + random() * 4).toFixed(1)}" stroke-linecap="round"/>`
  })}<path d="M0 300H900M300 0V900" stroke="#263A40" stroke-width="22"/>`,
  // A door in a door in a door.
  tale: () => `${ground('#1F4D3F')}${times(6, (i) => {
    const w = 800 - i * 118
    const h = 860 - i * 112
    return `<path d="M${C - w / 2} 900V${900 - h + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0V900z" fill="${['#2C6A50', '#E9B44C', '#D8653B', '#8E2F3C', '#3C1B33', '#F3E3C3'][i]}"/>`
  })}`,
  waltz: () => `${ground('#1B2A6B')}${times(26, (i) => `<path d="M${-60 + i * 9} ${930 - i * 6}C${180 + i * 14} ${420 - i * 22} ${420 + i * 6} ${980 - i * 30} ${960} ${60 + i * 21}" fill="none" stroke="${i % 13 === 6 ? '#F2B8A0' : '#C9D3F5'}" stroke-opacity="${0.25 + i * 0.028}" stroke-width="3.2"/>`)}`,
  // The road's lamps going by, longer the nearer they are.
  'night-bus': (random) => `${ground('#120D1C')}${times(46, (i) => {
    const y = 60 + i * 17.4
    const k = Math.abs(i - 22) / 22
    return `<rect x="${(random() * 500 - 120).toFixed(0)}" y="${y.toFixed(0)}" width="${(160 + random() * 620).toFixed(0)}" height="${(2 + k * 11).toFixed(1)}" rx="5" fill="${['#FF8A3D', '#FFD08A', '#E0568F', '#5B4B8A', '#B23A48'][Math.floor(random() * 5)]}" opacity="${(0.35 + 0.65 * random()).toFixed(2)}"/>`
  })}`,
  'ambient-bounce': () => `${ground('#F2C230')}${times(9, (i) => {
    const x = 40 + i * 103
    return `<circle cx="${x}" cy="${(780 - Math.abs(Math.sin(i * 0.62 + 0.5)) * 640).toFixed(0)}" r="58" fill="${i === 6 ? '#D63A2F' : '#1D1B1A'}"/>`
  })}<rect y="842" width="900" height="58" fill="#1D1B1A"/>`,
  'salt-road': () => `<defs>${ramp('s', ['#D9C7B8', '#F1E6DA', '#FBF7F0'])}</defs>${ground('url(#s)')}<circle cx="640" cy="236" r="98" fill="#E4572E"/><path d="M0 470L900 430V900H0z" fill="#EDE4DA"/>${times(15, (i) => `<path d="M0 ${486 + i * i * 2.3}L900 ${448 + i * i * 2.5}" stroke="#B9A692" stroke-width="${1.5 + i * 0.75}"/>`)}<path d="M446 452L120 900H560z" fill="#8F7C6B"/>`,
  'cliff-road': () => `<defs>${ramp('k', ['#F6A66B', '#F27D72', '#A44C7B', '#40305F'])}</defs>${ground('url(#k)')}<circle cx="300" cy="300" r="150" fill="#FFE3A6"/><path d="M900 120C760 190 700 300 640 420S430 620 470 900H900z" fill="#2A1F45"/><path d="M900 420C770 440 690 520 640 620S600 800 640 900H780C740 800 760 700 800 640S860 560 900 540z" fill="#F3D9B1"/><path d="M0 620Q240 590 470 640V900H0z" fill="#33477A"/>${times(6, (i) => `<path d="M${40 + i * 34} ${680 + i * 32}h${190 - i * 12}" stroke="#F9C58F" stroke-opacity=".55" stroke-width="5"/>`)}`,
  // A recordable disc, with somebody's marker on it.
  recordable: () => `${ground('#E7E9EA')}${times(5, (i) => `<circle cx="${C}" cy="${C}" r="${190 + i * 56}" fill="none" stroke="#D5D8DA" stroke-width="2"/>`)}<g fill="none" stroke="#1F3FA8" stroke-width="17" stroke-linecap="round" stroke-linejoin="round"><path d="M196 248c-44-30-92 4-62 36s78 30 58 66-74 22-88 2"/><path d="M236 262c-8 46-6 92 26 88s38-50 40-84c-2 34 0 62 14 80"/><path d="M350 350c4-40 4-60 2-82 20-18 40-8 38 18v54c2-40 10-74 36-72s22 44 22 76"/><path d="M486 350c4-40 4-60 2-82 20-18 40-8 38 18v54c2-40 10-74 36-72s22 44 22 76"/><path d="M622 306c40 6 62-12 52-32s-54-8-54 34 44 50 72 24"/><path d="M732 262c4 30 4 60 2 88 2-52 18-82 54-80"/><path d="M150 640c180-40 420-44 600-8" stroke="#D9343A"/><path d="M170 700c140-24 300-30 420-16" stroke="#D9343A"/></g>`,
  'roller-disco': () => `${ground('#3A1C71')}${times(8, (i) => `<circle cx="${C}" cy="1010" r="${980 - i * 104}" fill="${['#FF5E5B', '#FFB347', '#FFE066', '#3DCCC7', '#3A1C71', '#FF5E5B', '#FFB347', '#FFE066'][i]}"/>`)}`,
  'static-garden': (random) => `${ground('#0F3B2E')}${times(64, () => {
    const [x, h] = [random() * 900, 120 + random() * 660]
    const c = ['#7BC47F', '#2E7D5B', '#E8E6A1', '#F08A5D', '#BFE3C0'][Math.floor(random() * 5)]
    return `<path d="M${x.toFixed(0)} 900q${(random() * 80 - 40).toFixed(0)} ${(-h / 2).toFixed(0)} ${(random() * 60 - 30).toFixed(0)} ${(-h).toFixed(0)}" fill="none" stroke="${c}" stroke-width="${(5 + random() * 12).toFixed(0)}" stroke-dasharray="${(6 + random() * 40).toFixed(0)} ${(4 + random() * 12).toFixed(0)}"/>`
  })}`,
  // Four things that work today (CDs, comics, books, Android), three next, and two further on.
  support: () => `${ground('#F5EBDD')}${times(9, (i) => {
    const [a, b] = [-87 + i * 40, -87 + i * 40 + 34]
    const far = i >= 7
    const arc = (/** @type {number} */ r, /** @type {number} */ w, /** @type {string} */ c) => `<path d="M${polar(r, a)}A${r} ${r} 0 0 1 ${polar(r, b)}" fill="none" stroke="${c}" stroke-width="${w}"/>`
    return i < 4 ? arc(300, 190, '#241A30') : `<g${far ? ' opacity=".45" stroke-dasharray="5 13"' : ''}>${arc(210, far ? 4 : 7, '#241A30')}${arc(390, far ? 4 : 7, '#241A30')}<path d="M${polar(210, a)}L${polar(390, a)}M${polar(210, b)}L${polar(390, b)}" stroke="#241A30" stroke-width="${far ? 4 : 7}"/></g>`
  })}`,
  download: () => `${ground('#B9AFA6')}${times(5, (i) => `<rect y="${90 + i * 160}" width="900" height="64" fill="#A0958C"/>`)}`,
  meditation: () => `${ground('#C9D6DF')}${times(16, (i) => `<circle cx="${C}" cy="${C}" r="${640 - i * 32}" fill="hsl(${206 + i * 9} ${34 + i * 1.6}% ${84 - i * 3.1}%)"/>`)}`
}

const wanted = process.argv.slice(2)
await mkdir(OUT, { recursive: true })
const browser = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--disable-gpu', '--hide-scrollbars', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] })
try {
  await Promise.all(Object.entries(COVERS).filter(([id]) => !wanted.length || wanted.includes(id)).map(async ([id, draw]) => {
    const page = await browser.newPage()
    await page.setViewport({ width: S, height: S })
    // Ink on paper is never quite even.
    const paper = '<filter id="paper" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency=".011" numOctaves="3" seed="4"/><feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 .9 0 0 0 -.28"/></filter>'
    await page.setContent(`<style>body{margin:0}svg{display:block}</style><svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">${draw(seeded(id))}${paper}<rect width="${S}" height="${S}" filter="url(#paper)" opacity=".2" style="mix-blend-mode:multiply"/></svg>`)
    await page.screenshot({ path: /** @type {`${string}.webp`} */ (join(OUT, `${id}.webp`)), type: 'webp', quality: 84 })
    await page.close()
  }))
} finally {
  await browser.close()
}
