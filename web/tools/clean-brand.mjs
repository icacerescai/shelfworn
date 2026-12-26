// node web/tools/clean-brand.mjs [--only=a,b,c] [--covers] [--check] [--gpu]
// Renders clean 0.5.0 brand share cards (1200x630) and social covers into dist/marca/clean/
// using Shelfworn's real 3D stage (src/stage.js), real CD jewel case model (/models/case.glb),
// real 3D volumes (src/volume/), real wear (src/worn.js), made-up covers, and real vector wordmark.
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import puppeteer from 'puppeteer-core'
import sharp from 'sharp'

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const OUT_DIR = join(ROOT, 'dist', 'marca', 'clean')
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const TAGLINE = 'Your collection, back on the shelf'

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.json': 'application/json'
}

/** Made-up CD albums using Shelfworn's own original covers in web/discs/covers/. */
const DISCS = {
  'take-one-out': {
    id: 'take-one-out',
    title: 'Take One Out',
    artist: 'Various Artists',
    year: 2026,
    tracks: 4,
    cover: '/covers/take-one-out.webp'
  },
  recordable: {
    id: 'recordable',
    title: 'Summer, Burned at Home',
    artist: 'Your Handwriting',
    year: 2026,
    tracks: 3,
    cover: '/covers/recordable.webp'
  },
  'rain-skylight': {
    id: 'rain-skylight',
    title: 'Rain on the Skylight',
    artist: 'Nobody in Particular',
    year: 2026,
    tracks: 3,
    cover: '/covers/rain-skylight.webp'
  }
}

/**
 * Curated directions and social cover layouts.
 * Every object is rendered in real world centimetres by src/stage.js:
 * - CD jewel case: 14.2 x 12.4 x 1.25 cm
 * - Manga volume: ~11.5 x 17.5 x 1.7–2.7 cm (from real page count)
 * - Comic issue: 17.0 x 26.0 x 0.35 cm (stapled)
 */
const SHOTS = {
  // Direction A: Dark studio split — brand + one quiet line on the left, paired CD + thick manga on the right.
  a: {
    file: 'a.jpg',
    width: 1200,
    height: 630,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0016, 0.0012, 0.0026],
      pool: [0.71, 0.50],
      radius: [0.54, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.79, y: 0.57, rx: 0.14, ry: 0.29, strength: 0.45 },
        { x: 0.61, y: 0.62, rx: 0.15, ry: 0.21, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [13.2, 0.3, -49.8],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [3.2, -1.35, -44.2],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 66,
      y: 238,
      logoWidth: 344,
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 22.5
    }
  },

  // Direction B: Dark macro still life — open jewel case + open manga catching studio light, logo alone (no tagline).
  b: {
    file: 'b.jpg',
    width: 1200,
    height: 630,
    fov: 27,
    close: 0.44,
    bend: 1.0,
    backdrop: {
      center: [0.0085, 0.0068, 0.0130],
      edge: [0.0012, 0.0010, 0.0020],
      pool: [0.53, 0.46],
      radius: [0.58, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.39, y: 0.53, rx: 0.17, ry: 0.21, strength: 0.42 },
        { x: 0.70, y: 0.54, rx: 0.15, ry: 0.26, strength: 0.44 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-kiri-01',
        pos: [8.8, -0.1, -54.0],
        rot: [-0.07, 0.24, -0.015],
        wear: 0.28,
        open: 0.56
      },
      {
        kind: 'cd',
        id: 'recordable',
        pos: [-4.4, 0.6, -49.2],
        rot: [-0.06, 0.24, 0.02],
        wear: 0.48,
        open: 0.20,
        spin: -0.06
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'bottom-left',
      x: 64,
      y: 518,
      logoWidth: 272,
      tagline: null
    }
  },

  // Direction C: Warm daylight paper studio — clear CD refracting warm paper + dark manga with page block, dark ink & pink mark.
  c: {
    file: 'c.jpg',
    width: 1200,
    height: 630,
    fov: 27,
    close: 0.40,
    bend: 1.0,
    castVolumeShadow: false,
    backdrop: {
      center: [0.82, 0.77, 0.69],
      edge: [0.66, 0.61, 0.54],
      pool: [0.38, 0.30],
      radius: [0.80, 0.90],
      grain: 0.007,
      shadows: [
        { x: 0.37, y: 0.66, rx: 0.16, ry: 0.21, strength: 0.14 },
        { x: 0.69, y: 0.64, rx: 0.13, ry: 0.26, strength: 0.16 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-kiri-01',
        pos: [7.8, -1.25, -50.6],
        rot: [-0.03, 0.44, -0.02],
        wear: 0.26,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [-6.6, -1.65, -47.4],
        rot: [-0.07, 0.20, 0.025],
        wear: 0.42,
        open: 0,
        spin: 0.06
      }
    ],
    overlay: {
      theme: 'light',
      align: 'top-bar',
      x: 72,
      y: 38,
      logoWidth: 280,
      tagline: TAGLINE,
      taglineRightX: 72,
      taglineSize: 22
    }
  },

  // --- Best direction (A) adapted as social covers ---

  // X (Twitter) header 1500x500: logo & tagline clear of bottom-left avatar (x < 240, y > 300).
  x: {
    file: 'x.jpg',
    width: 1500,
    height: 500,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.71, 0.50],
      radius: [0.48, 0.72],
      grain: 0.003,
      shadows: [
        { x: 0.78, y: 0.56, rx: 0.11, ry: 0.32, strength: 0.45 },
        { x: 0.64, y: 0.62, rx: 0.12, ry: 0.24, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [20.5, 0.25, -51.8],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [10.6, -1.35, -46.2],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 274,
      y: 170,
      logoWidth: 368,
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 23
    }
  },

  // YouTube banner 2560x1440: logo, tagline AND both objects inside central 1546x423 (x 507..2053, y 509..931),
  // with soft studio falloff and a calm, dark lower third for full-bleed channel views.
  youtube: {
    file: 'youtube.jpg',
    width: 2560,
    height: 1440,
    fov: 26,
    close: 0.36,
    bend: 1.0,
    backdropZ: -215,
    backdropSize: [720, 440],
    backdrop: {
      center: [0.0115, 0.0090, 0.0175],
      edge: [0.0012, 0.0009, 0.0020],
      pool: [0.54, 0.44],
      radius: [0.54, 0.36],
      grain: 0.0025,
      lowerDark: 0.64,
      shadows: [
        { x: 0.68, y: 0.51, rx: 0.08, ry: 0.12, strength: 0.45 },
        { x: 0.58, y: 0.53, rx: 0.09, ry: 0.09, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [22.8, 0.2, -145.5],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [12.9, -1.25, -139.2],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0.0001,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 562,
      y: 632,
      logoWidth: 468,
      tagline: TAGLINE,
      taglineGap: 20,
      taglineSize: 28.5
    }
  },

  // Facebook cover 1640x624: logo and objects clear of desktop bottom-left avatar, mobile bottom-center avatar, and mobile crop.
  facebook: {
    file: 'facebook.jpg',
    width: 1640,
    height: 624,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.69, 0.46],
      radius: [0.46, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.75, y: 0.51, rx: 0.11, ry: 0.27, strength: 0.45 },
        { x: 0.62, y: 0.56, rx: 0.12, ry: 0.20, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [17.4, 1.15, -53.8],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [7.8, -0.35, -48.0],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 278,
      y: 198,
      logoWidth: 368,
      tagline: TAGLINE,
      taglineGap: 18,
      taglineSize: 23.5
    }
  },

  // TikTok cover 1920x960 (2:1): balanced split with generous margins clear of avatar overlays.
  tiktok: {
    file: 'tiktok.jpg',
    width: 1920,
    height: 960,
    fov: 28,
    close: 0.36,
    bend: 1.0,
    backdrop: {
      center: [0.0095, 0.0075, 0.0145],
      edge: [0.0014, 0.0011, 0.0024],
      pool: [0.70, 0.50],
      radius: [0.54, 0.68],
      grain: 0.003,
      shadows: [
        { x: 0.79, y: 0.56, rx: 0.13, ry: 0.29, strength: 0.45 },
        { x: 0.61, y: 0.62, rx: 0.15, ry: 0.21, strength: 0.48 }
      ]
    },
    items: [
      {
        kind: 'volume',
        id: 'manga-solar-07',
        pos: [14.2, 0.3, -50.2],
        rot: [-0.07, -0.46, -0.02],
        wear: 0.48,
        open: 0
      },
      {
        kind: 'cd',
        id: 'take-one-out',
        pos: [4.2, -1.35, -44.6],
        rot: [-0.05, 0.24, 0.025],
        wear: 0.48,
        open: 0,
        spin: 0.08
      }
    ],
    overlay: {
      theme: 'dark',
      align: 'left',
      x: 158,
      y: 368,
      logoWidth: 500,
      tagline: TAGLINE,
      taglineGap: 26,
      taglineSize: 32
    }
  }
}

/** Reads the exact real wordmark SVG and adjusts only its cream fill for light paper when needed. @param {'dark' | 'light'} theme */
async function loadWordmark(theme) {
  const raw = await readFile(join(ROOT, 'web', 'static', 'wordmark.svg'), 'utf8')
  if (theme === 'light') return raw.replaceAll('#F5EBDD', '#18131E')
  return raw
}

function buildStudioHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Shelfworn Clean Brand Studio</title>
<link rel="icon" href="data:," />
<script type="importmap">
{
  "imports": {
    "three": "/vendor/three/build/three.module.js",
    "three/addons/": "/vendor/three/examples/jsm/"
  }
}
</script>
<style>
  @font-face {
    font-family: "Schibsted Grotesk";
    src: url("/font/schibsted-grotesk.woff2") format("woff2");
    font-weight: 400 900;
    font-display: block;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
    background: #000;
    font-family: "Schibsted Grotesk", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  #stage {
    position: fixed; inset: 0; width: 100%; height: 100%; display: block;
  }
  #overlay {
    position: fixed; inset: 0; pointer-events: none;
  }
  .brand-lockup {
    position: absolute;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
  }
  .brand-lockup.center {
    align-items: center;
    text-align: center;
  }
  .brand-lockup svg, .brand-bar svg {
    display: block;
    height: auto;
  }
  .tagline {
    margin: 0;
    font-weight: 400;
    letter-spacing: -0.012em;
    line-height: 1.25;
    white-space: nowrap;
  }
  .theme-dark .tagline {
    color: rgba(245, 235, 221, 0.78);
  }
  .theme-light .tagline {
    color: rgba(24, 19, 30, 0.78);
  }
  .brand-bar {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
</style>
</head>
<body>
<canvas id="stage"></canvas>
<div id="overlay"></div>
<script type="module">
import {
  Box3, Euler, Mesh, PlaneGeometry, Quaternion, Scene, ShaderMaterial, Vector2, Vector3
} from 'three'
import { createStage, skinTexture } from '/src/stage.js'
import { discPrint, spineLabel } from '/src/art.js'
import { loadFaces } from '/src/lettering.js'
import { volumeWear, wearSeed } from '/src/worn.js'
import { createVolumeObject } from '/src/volume/volume.js'
import { halfExtentsOf, metricsOf } from '/src/volume/metrics.js'
import { SAMPLE_VOLUMES, madeUp } from '/tools/volume/artwork.js'

const canvas = document.getElementById('stage')
const overlay = document.getElementById('overlay')

await Promise.all([document.fonts.ready, loadFaces()])
const stage = await createStage(canvas, { light: () => false })
stage.look({ shine: 'full', shadows: 'off', detail: 0 })

/** Cache loaded CD skins and 3D volumes across shots in one browser session. */
const cdCache = new Map()
const volCache = new Map()

function pixelsOf(c) {
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height)
  return { data, width, height }
}

async function getCdSkin(disc) {
  if (cdCache.has(disc.id)) return cdCache.get(disc.id)
  const res = await fetch(disc.cover)
  const bmp = await createImageBitmap(await res.blob())
  const printCanvas = discPrint(bmp, disc, 1024)
  const labelCanvas = spineLabel(bmp, disc, 256)
  bmp.close()
  const skin = {
    print: skinTexture(pixelsOf(printCanvas), stage.anisotropy),
    label: skinTexture(pixelsOf(labelCanvas), stage.anisotropy),
    native: 1024
  }
  cdCache.set(disc.id, skin)
  return skin
}

function getVolume(id) {
  if (volCache.has(id)) return volCache.get(id)
  const vol = SAMPLE_VOLUMES.find((v) => v.id === id)
  if (!vol) throw new Error('Unknown sample volume: ' + id)
  const art = madeUp(vol, 1024)
  const marks = volumeWear(vol.id, 1, { width: 256, height: 384, rtl: vol.rtl })
  const obj = createVolumeObject(vol, {
    room: stage.room,
    anisotropy: stage.anisotropy,
    fine: true,
    screen: stage.size,
    wearPixels: marks,
    frontCover: art.frontCover,
    dress: art.dress
  })
  const [scene, shadow] = [obj.group, obj.shadow].map((thing) => {
    const alone = new Scene()
    alone.matrixWorldAutoUpdate = false
    thing.matrixAutoUpdate = false
    thing.traverse((o) => { o.frustumCulled = false })
    return alone.add(thing)
  })
  const size = metricsOf(vol)
  const [x, y, z] = halfExtentsOf(size)
  const closedBox = new Box3(new Vector3(-x, -y, -z), new Vector3(x, y, z))
  const openBox = new Box3(new Vector3(-3 * x, -y, -z), new Vector3(3 * x, y, z + 2 * x))
  const emptyShadow = new Scene()
  emptyShadow.matrixWorldAutoUpdate = false
  const dummyShade = new Mesh()
  dummyShade.matrixAutoUpdate = false
  const entry = { obj, scene, shadow, emptyShadow, dummyShade, closedBox, openBox, rtl: vol.rtl }
  volCache.set(id, entry)
  return entry
}

/**
 * Builds a studio backdrop sweep rendered INSIDE src/stage.js behind all objects
 * so the real clear plastic CD case genuinely refracts the studio tone and light falloff.
 */
function makeBackdrop(cfg, z = -145, size = [460, 260]) {
  const shadows = (cfg.shadows ?? []).slice(0, 4)
  while (shadows.length < 4) shadows.push({ x: -10, y: -10, rx: 1, ry: 1, strength: 0 })
  const mat = new ShaderMaterial({
    vertexShader: \`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    \`,
    fragmentShader: \`
      varying vec2 vUv;
      uniform vec3 uCenter;
      uniform vec3 uEdge;
      uniform vec2 uPool;
      uniform vec2 uRadius;
      uniform float uGrain;
      uniform float uLowerDark;
      uniform vec4 uS0, uS1, uS2, uS3;
      uniform float uA0, uA1, uA2, uA3;
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123) - 0.5;
      }
      float sh(vec2 uv, vec4 s, float a) {
        vec2 d = (uv - s.xy) / s.zw;
        return a * exp(-dot(d, d) * 2.2);
      }
      void main() {
        vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
        vec2 q = (uv - uPool) / uRadius;
        float fall = exp(-dot(q, q) * 1.15);
        vec3 col = mix(uEdge, uCenter, fall);
        if (uLowerDark > 0.0) {
          float low = smoothstep(uLowerDark, 0.96, uv.y);
          col = mix(col, uEdge * 0.55, low);
        }
        float occ = sh(uv, uS0, uA0) + sh(uv, uS1, uA1) + sh(uv, uS2, uA2) + sh(uv, uS3, uA3);
        col *= max(0.0, 1.0 - min(0.72, occ));
        col += hash(gl_FragCoord.xy) * uGrain;
        gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);
      }
    \`,
    uniforms: {
      uCenter: { value: new Vector3(...cfg.center) },
      uEdge: { value: new Vector3(...cfg.edge) },
      uPool: { value: new Vector2(...cfg.pool) },
      uRadius: { value: new Vector2(...cfg.radius) },
      uGrain: { value: cfg.grain ?? 0.004 },
      uLowerDark: { value: cfg.lowerDark ?? 0.0 },
      uS0: { value: [shadows[0].x, shadows[0].y, shadows[0].rx, shadows[0].ry] },
      uS1: { value: [shadows[1].x, shadows[1].y, shadows[1].rx, shadows[1].ry] },
      uS2: { value: [shadows[2].x, shadows[2].y, shadows[2].rx, shadows[2].ry] },
      uS3: { value: [shadows[3].x, shadows[3].y, shadows[3].rx, shadows[3].ry] },
      uA0: { value: shadows[0].strength },
      uA1: { value: shadows[1].strength },
      uA2: { value: shadows[2].strength },
      uA3: { value: shadows[3].strength }
    },
    depthTest: true,
    depthWrite: true
  })
  const geo = new PlaneGeometry(size[0], size[1])
  const mesh = new Mesh(geo, mat)
  mesh.matrixAutoUpdate = false
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.matrixWorldAutoUpdate = false
  scene.add(mesh)
  const emptyShadow = new Scene()
  emptyShadow.matrixWorldAutoUpdate = false
  const dummyShade = new Mesh()
  dummyShade.matrixAutoUpdate = false
  return {
    placed: {
      position: new Vector3(0, 0, z),
      quaternion: new Quaternion(),
      skin: { print: null, label: null, native: 1 },
      open: 0,
      spin: 0,
      wear: 0,
      book: {
        scene,
        group: mesh,
        shadow: emptyShadow,
        shade: dummyShade,
        box: new Box3(new Vector3(-size[0] / 2, -size[1] / 2, -1), new Vector3(size[0] / 2, size[1] / 2, 1)),
        top: 0,
        out: false,
        setWear() {},
        setFocus() {}
      }
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    }
  }
}

let activeBackdrop = null

window.renderShot = async function (shot, discs, wordmarkSvg) {
  if (activeBackdrop) {
    activeBackdrop.dispose()
    activeBackdrop = null
  }
  stage.resize({ sharp: 1.25, samples: 4, clear: false, fullSize: true })
  await stage.prepareWear()

  const placed = []
  if (shot.backdrop) {
    activeBackdrop = makeBackdrop(shot.backdrop, shot.backdropZ ?? -145, shot.backdropSize ?? [460, 260])
    placed.push(activeBackdrop.placed)
  }

  for (const item of shot.items) {
    const q = new Quaternion().setFromEuler(new Euler(...item.rot, 'YXZ'))
    const scale = item.scale ? new Vector3(item.scale, item.scale, item.scale) : new Vector3(1, 1, 1)
    if (item.kind === 'cd') {
      const disc = discs[item.id]
      const skin = await getCdSkin(disc)
      placed.push({
        position: new Vector3(...item.pos),
        quaternion: q,
        scale,
        skin,
        open: item.open ?? 0,
        spin: item.spin ?? 0,
        wear: item.wear ?? 0,
        wearSeed: wearSeed(disc.id),
        focus: 0
      })
    } else if (item.kind === 'volume') {
      const entry = getVolume(item.id)
      const angle = (item.open ?? 0) * (entry.rtl ? 1 : -1)
      entry.obj.setOpen(angle, item.flex ?? 0.04, 0)
      entry.obj.setHeld(true)
      placed.push({
        position: new Vector3(...item.pos),
        quaternion: q,
        scale,
        skin: { print: null, label: null, native: 1 },
        open: 0,
        spin: 0,
        wear: item.wear ?? 0,
        focus: 0,
        book: {
          scene: entry.scene,
          group: entry.obj.group,
          shadow: shot.castVolumeShadow === false ? entry.emptyShadow : entry.shadow,
          shade: shot.castVolumeShadow === false ? entry.dummyShade : entry.obj.shadow,
          box: Math.abs(angle) > 0.01 ? entry.openBox : entry.closedBox,
          top: 0,
          out: false,
          setWear: (much) => entry.obj.setWear(much),
          setView: (eye, pad) => entry.obj.setView(eye, pad),
          setFocus: (much) => entry.obj.setFocus(much)
        }
      })
    }
  }

  stage.draw(placed, {
    fov: shot.fov,
    wide: 1.0,
    fade: 1,
    close: shot.close ?? 0.4,
    bend: shot.bend ?? 1,
    dim: 0,
    flat: 1,
    zoom: { z: 1, x: 0, y: 0 },
    slide: 0
  })

  // Render crisp vector wordmark & optional single tagline on top
  const ov = shot.overlay
  overlay.className = ov.theme === 'light' ? 'theme-light' : 'theme-dark'
  if (ov.align === 'top-bar') {
    overlay.innerHTML = \`
      <div class="brand-bar" style="left:\${ov.x}px;right:\${ov.taglineRightX ?? ov.x}px;top:\${ov.y}px;">
        <div style="width:\${ov.logoWidth}px;">\${wordmarkSvg}</div>
        \${ov.tagline ? \`<p class="tagline" style="font-size:\${ov.taglineSize}px;">\${ov.tagline}</p>\` : ''}
      </div>
    \`
    overlay.querySelector('svg').style.width = ov.logoWidth + 'px'
  } else {
    const isCenter = ov.align === 'center'
    overlay.innerHTML = \`
      <div class="brand-lockup \${isCenter ? 'center' : ''}" style="left:\${ov.x}px;top:\${ov.y}px;\${isCenter ? 'transform:translateX(-50%);' : ''}">
        <div style="width:\${ov.logoWidth}px;">\${wordmarkSvg}</div>
        \${ov.tagline ? \`<p class="tagline" style="margin-top:\${ov.taglineGap ?? 18}px;font-size:\${ov.taglineSize ?? 22}px;">\${ov.tagline}</p>\` : ''}
      </div>
    \`
    overlay.querySelector('svg').style.width = ov.logoWidth + 'px'
  }

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))))
  return { drawn: stage.drawn(), video: stage.videoState() }
}

window.studioReady = true
</script>
</body>
</html>`
}

function startServer() {
  const html = buildStudioHtml()
  return createServer(async (req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname
    if (pathname === '/' || pathname === '/studio') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(html)
      return
    }
    let filePath = ''
    if (pathname.startsWith('/vendor/three/')) filePath = join(ROOT, 'node_modules', 'three', pathname.slice('/vendor/three/'.length))
    else if (pathname.startsWith('/models/') || pathname.startsWith('/font/')) filePath = join(ROOT, 'public', pathname.slice(1))
    else if (pathname.startsWith('/covers/')) filePath = join(ROOT, 'web', 'discs', 'covers', pathname.slice('/covers/'.length))
    else if (pathname.startsWith('/static/')) filePath = join(ROOT, 'web', 'static', pathname.slice('/static/'.length))
    else filePath = join(ROOT, pathname.slice(1))

    const safe = resolve(filePath)
    if (!safe.startsWith(ROOT)) {
      res.writeHead(403).end()
      return
    }
    try {
      const data = await readFile(safe)
      res.writeHead(200, { 'Content-Type': MIME[extname(safe)] ?? 'application/octet-stream' })
      res.end(data)
    } catch {
      res.writeHead(404).end('not found')
    }
  })
}

const args = process.argv.slice(2)
const onlyArg = args.find((a) => a.startsWith('--only='))
const requested = onlyArg
  ? onlyArg.slice('--only='.length).split(',').filter(Boolean)
  : ['a', 'b', 'c', 'x', 'youtube', 'facebook', 'tiktok']
const makeThumbs = args.includes('--thumbs')
const useGpu = args.includes('--gpu')

await mkdir(OUT_DIR, { recursive: true })
const thumbDir = join(OUT_DIR, '_thumbs')
if (makeThumbs) await mkdir(thumbDir, { recursive: true })

const server = startServer()
await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)))
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port
const profile = await mkdtemp(join(tmpdir(), 'shelfworn-clean-brand-'))

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  userDataDir: profile,
  args: [
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    '--no-first-run',
    '--mute-audio',
    '--disable-dev-shm-usage',
    ...(useGpu
      ? ['--use-angle=d3d11', '--force_high_performance_gpu', '--enable-gpu', '--ignore-gpu-blocklist']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-compositing'])
  ]
})

try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error('PAGEERROR:', String(e)))
  page.on('console', (m) => { if (m.type() === 'error') console.error('CONSOLE:', m.text()) })

  await page.setViewport({ width: 1200, height: 630, deviceScaleFactor: 1 })
  await page.goto(`http://127.0.0.1:${port}/studio`, { waitUntil: 'networkidle0', timeout: 60000 })
  await page.waitForFunction(() => Boolean(/** @type {any} */ (window).studioReady), { timeout: 30000 })

  const wordmarks = {
    dark: await loadWordmark('dark'),
    light: await loadWordmark('light')
  }

  for (const key of requested) {
    const shot = SHOTS[/** @type {keyof typeof SHOTS} */ (key)]
    if (!shot) throw new Error(`Unknown shot: ${key}`)
    await page.setViewport({ width: shot.width, height: shot.height, deviceScaleFactor: 1 })
    const theme = shot.overlay.theme === 'light' ? 'light' : 'dark'
    const info = await page.evaluate(
      (s, d, wm) => /** @type {any} */ (window).renderShot(s, d, wm),
      shot,
      DISCS,
      wordmarks[theme]
    )
    const png = await page.screenshot({ type: 'png' })
    const outPath = join(OUT_DIR, shot.file)
    await sharp(png).jpeg({ quality: 92, mozjpeg: true }).toFile(outPath)
    if (makeThumbs) {
      await sharp(png).resize(400).jpeg({ quality: 88, mozjpeg: true }).toFile(join(thumbDir, shot.file))
      if (key === 'youtube') {
        // Central 1546x423 safe-area crop + guide preview showing safe band and lower-third UI area
        await sharp(png)
          .extract({ left: 507, top: 509, width: 1546, height: 423 })
          .jpeg({ quality: 90, mozjpeg: true })
          .toFile(join(thumbDir, 'youtube-crop-1546x423.jpg'))
        const guide = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 2560 1440">
          <rect x="507" y="509" width="1546" height="423" fill="none" stroke="#e0568f" stroke-width="5" stroke-dasharray="16 10"/>
          <line x1="0" y1="960" x2="2560" y2="960" stroke="#7dd3fc" stroke-width="4" stroke-dasharray="12 12"/>
          <circle cx="290" cy="1120" r="95" fill="rgba(125,211,252,0.22)" stroke="#7dd3fc" stroke-width="4"/>
        </svg>`)
        await sharp(png).resize(960, 540).composite([{ input: guide }]).jpeg({ quality: 85 }).toFile(join(thumbDir, 'youtube-guide.jpg'))
      }
      if (key === 'x') {
        const guide = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="750" height="250" viewBox="0 0 1500 500">
          <circle cx="128" cy="440" r="115" fill="rgba(125,211,252,0.25)" stroke="#7dd3fc" stroke-width="4"/>
        </svg>`)
        await sharp(png).resize(750, 250).composite([{ input: guide }]).jpeg({ quality: 85 }).toFile(join(thumbDir, 'x-guide.jpg'))
      }
      if (key === 'facebook') {
        const guide = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="820" height="312" viewBox="0 0 1640 624">
          <circle cx="122" cy="540" r="105" fill="rgba(125,211,252,0.25)" stroke="#7dd3fc" stroke-width="4"/>
          <circle cx="820" cy="560" r="115" fill="rgba(224,86,143,0.22)" stroke="#e0568f" stroke-width="4"/>
          <rect x="240" y="0" width="1160" height="624" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="3" stroke-dasharray="12 10"/>
        </svg>`)
        await sharp(png).resize(820, 312).composite([{ input: guide }]).jpeg({ quality: 85 }).toFile(join(thumbDir, 'facebook-guide.jpg'))
      }
    }
    console.log(`${shot.file} (${shot.width}x${shot.height}) drawn=${info.drawn} samples=${info.video.samples}`)
  }
} finally {
  await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 3000))])
  browser.process()?.kill()
  server.close()
  server.closeAllConnections()
  await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }).catch(() => {})
}
