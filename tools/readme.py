"""Draws the moving pictures of the README: python tools/readme.py [name ...]

Needs fonttools, brotli and uharfbuzz, and no graphics card: it draws vectors and runs the program for nothing. In a
virtual environment of the project, with uv, so that nothing is installed anywhere else:

    uv venv .venv
    uv pip install --python .venv/Scripts/python.exe -r tools/readme-requirements.txt
    .venv/Scripts/python.exe tools/readme.py          (or .venv/bin/python on Linux and macOS)

The names are hero, take, opened, lyrics, read, views, skins, double and back. Writes docs/readme/*.svg. All have the page
of the program behind them. The logo is on the light one, and so is the film under it. After them come dark and light in
turn (PAGES), and one for each language. Everything in them is invented: the discs, their names and
the verses. The letters become outlines, because a picture inside a README cannot bring its own font. Each begins at the
moment that explains it best, which is also the still for who asked for less motion.

A case is a box of 142 x 124 x 12.5 mm. The views take their numbers from src/views/, seen by the same lens,
and the words beside the case from src/verses.js: what the program does, the drawings do.
"""
import io
import math
import random
import sys
from pathlib import Path

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'docs' / 'readme'
PINK, CREAM = '#E0568F', '#F5EBDD'
# The colours of docs/look.md, and what a clear case lets through of each page.
THEMES = {
    'light': {'page': '#E6D6AB', 'ink': '#1C1722', 'soft': '#4D4146', 'line': '#C9B683', 'panel': '#F2E8CB', 'faint': .62,
              'tray': '#DDCDA3', 'seat': '#D3C393', 'hub': '#D9CBA4', 'hole': '#C6B687', 'mark': '#FFF', 'marks': .75, 'rim': '#8F815F', 'rims': .7,
              'side': '#CFC19A', 'lid': '#F0E7CD', 'foot': '#BBAC82', 'gloss': .22},
    'dark': {'page': '#3B3435', 'ink': CREAM, 'soft': '#CFC6BC', 'line': '#7E7272', 'panel': '#4A4242', 'faint': .46,
             'tray': '#494344', 'seat': '#524B4C', 'hub': '#575152', 'hole': '#40393A', 'mark': '#FFF', 'marks': .26, 'rim': '#FFF', 'rims': .42,
             'side': '#676263', 'lid': '#999596', 'foot': '#B7B3B4', 'gloss': .09},
}
PAGES = {'take': 'dark', 'opened': 'light', 'lyrics': 'dark', 'read': 'light', 'views': 'dark', 'skins': 'light', 'double': 'dark', 'back': 'light'}
W, H, D = 142, 124, 12.5
CX, CY = 78.3, 62  # the middle of the disc
TAU = 2 * math.pi


# ---------------------------------------------------------------- letters
class Font:
    def __init__(self, weight):
        tt = instantiateVariableFont(TTFont(ROOT / 'public/font/schibsted-grotesk.woff2'), {'wght': weight})
        tt.flavor = None
        raw = io.BytesIO()
        tt.save(raw)
        self.hb = hb.Font(hb.Face(raw.getvalue()))
        self.glyphs, self.names, self.em = tt.getGlyphSet(), tt.getGlyphOrder(), tt['head'].unitsPerEm

    def line(self, text):
        buf = hb.Buffer()
        buf.add_str(text)
        buf.guess_segment_properties()
        hb.shape(self.hb, buf)
        pen, x = SVGPathPen(self.glyphs, lambda v: str(round(v))), 0
        for info, at in zip(buf.glyph_infos, buf.glyph_positions):
            self.glyphs[self.names[info.codepoint]].draw(TransformPen(pen, (1, 0, 0, -1, x + at.x_offset, -at.y_offset)))
            x += at.x_advance
        return pen.getCommands(), x


FONTS = {}


def font(weight):
    if weight not in FONTS:
        FONTS[weight] = Font(weight)
    return FONTS[weight]


def width(s, size, weight=600):
    f = font(weight)
    return f.line(s)[1] * size / f.em


def text(s, x, y, size, weight=600, fill='#000', anchor='start'):
    f = font(weight)
    d, w = f.line(s)
    k = size / f.em
    x -= {'start': 0, 'middle': .5}[anchor] * w * k
    return f'<path transform="translate({x:.1f} {y:.1f}) scale({k:.4f})" d="{d}" fill="{fill}"/>'


# ---------------------------------------------------------------- movement
def clamp(x, a=0., b=1.):
    return max(a, min(b, x))


def ease(t, a, b):
    """0 before a, 1 after b, smooth between."""
    x = clamp((t - a) / (b - a))
    return x * x * x * (x * (6 * x - 15) + 10)


def mix(a, b, k):
    return a + (b - a) * k if isinstance(a, (int, float)) else tuple(mix(x, y, k) for x, y in zip(a, b))


def num(v, d):
    s = f'{v:.{d}f}'
    if '.' in s:
        s = s.rstrip('0').rstrip('.')
    if s in ('-0', ''):
        return '0'
    return s.replace('0.', '.', 1) if s.startswith(('0.', '-0.')) else s


KINDS = {  # the property, how its numbers are written, and how many pixels one unit of each is worth
    'matrix': ('transform', lambda v: f"matrix({','.join(num(x, 3) for x in v[:4])},{num(v[4], 1)},{num(v[5], 1)})", (142, 142, 124, 124, 1, 1)),
    'opacity': ('opacity', lambda v: num(v[0], 2), (40,)),
    'spin': ('transform', lambda v: f'rotate({num(v[0], 1)}deg)', (1,)),
    'dash': ('stroke-dashoffset', lambda v: num(v[0], 1), (4,)),
}


class Picture:
    def __init__(self, w, h, seconds, still, title, theme, screen=False):
        self.screen, self.light = screen, theme == 'light'  # what the program shows is seen on its own page, whatever is round it
        self.w, self.h, self.T, self.still, self.title, self.c = w, h, seconds, still, title, THEMES[theme]
        self.css, self.defs, self.body, self.seen = [], [], [], {}
        self.near = .4  # how many pixels what is written may be from what was asked

    def add(self, *parts):
        self.body += parts

    def define(self, name, make):
        if name not in self.seen:
            self.seen[name] = True
            self.defs.append(f'<g id="{name}">{make()}</g>')
        return f'<use href="#{name}"/>'

    def move(self, kind, fn, rate=24):
        """The attributes of something that follows fn(seconds) -> numbers. Only the moments that matter are written."""
        prop, write, worth = KINDS[kind]
        n = round(self.T * rate)
        v = [tuple(fn(i / rate)) for i in range(n)]
        v.append(v[0] if kind != 'spin' else tuple(fn(self.T)))
        keep = {0, n}

        def split(a, b):
            worst, at = self.near, None
            for i in range(a + 1, b):
                k = (i - a) / (b - a)
                far = max(abs(mix(p, q, k) - r) * s for p, q, r, s in zip(v[a], v[b], v[i], worth))
                if far > worst:
                    worst, at = far, i
            if at:
                keep.add(at)
                split(a, at)
                split(at, b)

        split(0, n)
        base = write(tuple(fn(self.still)))
        first = f' transform="{base.replace("deg", "")}"' if prop == 'transform' else f' {prop}="{base}"'
        if all(write(x) == write(v[0]) for x in v):
            return first
        rules = ''.join(f'{num(i / n * 100, 2)}%{{{prop}:{write(v[i])}}}' for i in sorted(keep))
        name = self.seen.get(rules)
        if not name:
            name = self.seen[rules] = f'k{len(self.css)}'
            self.css.append(f'@keyframes {name}{{{rules}}}.{name}{{animation:{name} {self.T}s linear -{self.still:g}s infinite}}')
        return f' class="{name}"{first}'

    def save(self, name):
        style = f'@media (prefers-reduced-motion:no-preference){{{"".join(self.css)}}}'
        if self.screen:
            self.defs.append(f'<clipPath id="screen"><rect width="{self.w}" height="{self.h}" rx="14"/></clipPath>')
            self.body = [f'<g clip-path="url(#screen)"><path d="M0 0h{self.w}v{self.h}H0z" fill="{self.c["page"]}"/>', *self.body, '</g>']
        s = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}" role="img" aria-labelledby="t">'
             f'<title id="t">{self.title}</title><style>{style}</style><defs>{"".join(self.defs)}</defs>{"".join(self.body)}</svg>\n')
        (OUT / f'{name}.svg').write_text(s, encoding='utf8', newline='\n')
        print(f'{name:24}{len(s) / 1024:6.0f} KB')


# ---------------------------------------------------------------- the discs, all of them invented
def bars(seed, n, colours, thick):
    r = random.Random(seed)
    return ''.join(f'<rect x="{r.uniform(-20, 60):.0f}" y="{4 + i * 113 / n:.1f}" width="{r.uniform(30, 80):.0f}" height="{thick}" rx="1" fill="{r.choice(colours)}"/>' for i in range(n))


def rain():
    r = random.Random(4)
    d = ''.join(f'M{r.uniform(0, 113):.0f} {r.uniform(-5, 105):.0f}l-1.6 {r.uniform(5, 16):.0f}' for _ in range(60))
    return f'<path d="M0 0h113v113H0z" fill="#7E9A9C"/><path d="{d}" stroke="#F3F1E4" stroke-opacity=".7"/><path d="M0 34H113M34 0V113" stroke="#263A40" stroke-width="4"/>'


def windows():
    out = '<path d="M0 0h113v113H0z" fill="#16233E"/>'
    for i in range(7):
        for j in range(7):
            lit = (i, j) == (5, 2)
            out += f'<rect x="{5 + i * 15.2:.0f}" y="{5 + j * 15.2:.0f}" width="11" height="11" fill="{"#FFC65C" if lit else "#25385C"}"/>'
    return out


def garden():
    r = random.Random(8)
    out = '<path d="M0 0h113v113H0z" fill="#0F3B2E"/>'
    for i in range(26):
        x, h = 2 + i * 4.4, r.uniform(30, 95)
        colour = r.choice(['#7BC47F', '#E8E6A1', '#F08A5D', '#BFE3C0'])
        out += f'<path d="M{x:.0f} 113q{r.uniform(-6, 6):.0f} {-h / 2:.0f} {r.uniform(-4, 4):.0f} {-h:.0f}" fill="none" stroke="{colour}" stroke-width="2" stroke-dasharray="4 2"/>'
    return out


def rink():
    colours = ['#FF5E5B', '#FFB347', '#FFE066', '#3DCCC7', '#3A1C71', '#FF5E5B', '#FFB347']
    return '<path d="M0 0h113v113H0z" fill="#3A1C71"/>' + ''.join(f'<circle cx="56" cy="126" r="{122 - i * 14}" fill="{c}"/>' for i, c in enumerate(colours))


def jumps():
    balls = ''.join(f'<circle cx="{5 + i * 13}" cy="{98 - abs(math.sin(i * .62 + .5)) * 80:.0f}" r="7.5" fill="{"#D63A2F" if i == 6 else "#1D1B1A"}"/>' for i in range(9))
    return f'<path d="M0 0h113v113H0z" fill="#F2C230"/>{balls}<path d="M0 106h113v7H0z" fill="#1D1B1A"/>'


LIGHTHOUSE = ('<path d="M0 0h113v113H0z" fill="#EF8A6F"/><path d="M0 46h113v67H0z" fill="#A44C7B"/><circle cx="38" cy="36" r="19" fill="#FFE3A6"/>'
              '<path d="M0 78q30-5 59 3v32H0z" fill="#33477A"/><path d="M113 14C95 24 88 37 80 52S54 78 59 113h54z" fill="#2A1F45"/>'
              '<path d="M113 52C97 55 86 65 80 78s-5 22 0 35h18c-5-12-3-25 2-33s8-10 13-12z" fill="#F3D9B1"/><path d="M6 86h24M11 91h22M16 96h20M21 101h18" stroke="#F9C58F"/>')
SALT = ('<path d="M0 0h113v113H0z" fill="#EDE4DA"/><circle cx="80" cy="30" r="13" fill="#E4572E"/>'
        '<path d="M0 60L113 55M0 66L113 61M0 74L113 68M0 84L113 78M0 96L113 90" stroke="#B9A692" stroke-width="1.6"/><path d="M56 57L15 113H70z" fill="#8F7C6B"/>')
SHELF = '<path d="M0 0h113v113H0z" fill="#E0568F"/>' + bars(6, 12, ['#C43E77'], 6) + '<rect x="14" y="20" width="84" height="8" rx="1" fill="#F5EBDD" transform="rotate(-7 56 24)"/>'
BUS = '<path d="M0 0h113v113H0z" fill="#120D1C"/>' + bars(2, 22, ['#FF8A3D', '#FFD08A', '#E0568F', '#5B4B8A', '#B23A48'], 2.2)
ALBUMS = {  # cover (113 x 113), paper and ink of the spine, who and what in each language
    'lighthouse': (LIGHTHOUSE, '#5B2F5E', '#FFE3A6', {'en': ('Marta and the Tides', 'The Long Way to the Lighthouse'), 'es': ('Marta y las mareas', 'El camino largo al faro')}),
    'bus': (BUS, '#2A2233', '#FFB36B', {'en': ('Night Shift Choir', 'Last Bus, Front Seat'), 'es': ('Coro del turno noche', 'Último bus, primer asiento')}),
    'rain': (rain(), '#B9C4B6', '#263A40', {'en': ('Nobody in Particular', 'Rain on the Skylight'), 'es': ('Nadie en particular', 'Lluvia en la claraboya')}),
    'rink': (rink(), '#E9A23B', '#3A1C71', {'en': ('The Left Skates', 'Roller Rink Geometry'), 'es': ('Los patines zurdos', 'Geometría de la pista')}),
    'salt': (SALT, '#D9CBBB', '#A8391B', {'en': ('Ada Quill', 'Postcards from the Salt Flat'), 'es': ('Ada Pluma', 'Postales del salar')}),
    'garden': (garden(), '#1B5A45', '#E8E6A1', {'en': ('Moss & Daughters', 'The Garden Hums Back'), 'es': ('Musgo e hijas', 'El jardín tararea')}),
    'window': (windows(), '#1C2F4F', '#FFC65C', {'en': ('Third Floor', 'One Window Still Lit'), 'es': ('Tercer piso', 'Una ventana encendida')}),
    'jumps': (jumps(), '#D9AA22', '#1D1B1A', {'en': ('Small Hours Club', 'Nine Small Jumps'), 'es': ('Club de la madrugada', 'Nueve saltitos')}),
    'shelf': (SHELF, '#B8396F', '#F5EBDD', {'en': ('The Borrowers’ Band', 'Somebody Took One Out'), 'es': ('La banda prestada', 'Alguien sacó uno')}),
}
ROW = ['rain', 'jumps', 'bus', 'salt', 'lighthouse', 'garden', 'rink', 'window', 'shelf']
SHEEN = ('<clipPath id="cd"><circle r="56.5"/></clipPath><linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset=".12" stop-color="#fff" stop-opacity="0"/>'
         '<stop offset=".3" stop-color="#fff" stop-opacity=".34"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/><stop offset=".62" stop-color="#fff" stop-opacity="0"/>'
         '<stop offset=".76" stop-color="#fff" stop-opacity=".2"/><stop offset=".9" stop-color="#fff" stop-opacity="0"/></linearGradient>')


def hub(p):
    """The middle of a disc, where the case is seen through it."""
    return (f'<circle r="15.7" fill="{p.c["hub"]}" stroke="{p.c["rim"]}" stroke-opacity=".5" stroke-width=".8"/><circle r="11.4" fill="none" stroke="{p.c["rim"]}" stroke-opacity=".3" stroke-width="1.6"/>'
            f'<circle r="6.6" fill="{p.c["hole"]}" stroke="{p.c["rim"]}" stroke-opacity=".6" stroke-width=".8"/>')


def disc(p, a, spin='', middle=True):
    """The disc on its tray, round (CX, CY). middle: with its hole."""
    if SHEEN not in p.defs:
        p.defs.append(SHEEN)
    art = p.define(f'a-{a}', lambda: ALBUMS[a][0])
    return (f'<g transform="translate({CX} {CY})"><g{spin}><g clip-path="url(#cd)"><g transform="translate(-56.5 -56.5)">{art}</g></g></g>'
            f'<circle r="56.5" fill="url(#sheen)" stroke="#fff" stroke-opacity=".35" stroke-width=".8"/>{hub(p) if middle else ""}</g>')


def spine(p, a, lang, w):
    """As the program prints it: a piece of the cover, the title and then who made it."""
    paper, ink, titles = ALBUMS[a][1:]
    if '<clipPath id="square">' not in p.defs:
        p.defs.append('<clipPath id="square">')
        p.defs.append('<path d="M0 0h113v113H0z"/></clipPath>')
    title = ''
    if lang:
        artist, name = titles[lang]
        size = min(8, 100 / (width(name, 1, 700) + width(artist, 1) + .6))
        title = (f'<g transform="translate({w / 2 - size * .35:.1f} {w + 4:.1f}) rotate(90)">{text(name, 0, 0, size, 700, ink)}'
                 f'{text(artist, (width(name, 1, 700) + .6) * size, 0, size, 600, ink)}</g>')
    art = p.define(f'a-{a}', lambda: ALBUMS[a][0])
    return f'<path d="M0 0h{w}v{H}H0z" fill="{paper}"/><g transform="scale({w / 113:.4f})"><g clip-path="url(#square)">{art}</g></g>{title}'


def rim(p, w=W):
    return f'<rect x=".9" y=".9" width="{w - 1.8}" height="{H - 1.8}" rx="2.5" fill="none" stroke="{p.c["rim"]}" stroke-opacity="{p.c["rims"]}" stroke-width="1.8"/>'


def corners(p, xs=(25, 131.5)):
    rings = ''.join(f'<circle cx="{x}" cy="{y}" r="9.5"/>' for x in xs for y in (11, 113))
    return f'<g fill="none" stroke="{p.c["mark"]}" stroke-opacity="{p.c["marks"]}" stroke-width="1.4">{rings}</g>'


def seat(p):
    return f'<circle r="59" fill="{p.c["seat"]}" stroke="{p.c["mark"]}" stroke-opacity="{p.c["marks"]}"/>'


def tray(p):
    return p.define('tray', lambda: f'<rect width="{W}" height="{H}" rx="2.5" fill="{p.c["tray"]}"/><g transform="translate({CX} {CY})">{seat(p)}</g>{corners(p)}')


def plastic(p):
    return p.define('plastic', lambda: f'<path d="M2 0H58L10 {H}H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2z" fill="#fff" opacity="{p.c["gloss"]}"/>{rim(p)}<path d="M14 2V{H - 2}" stroke="#fff" stroke-opacity=".3"/>')


def front(p, a, lang):
    return p.define(f'f-{a}', lambda: f'{tray(p)}<g transform="translate(1.5 0)">{spine(p, a, lang, 11.5)}</g>{disc(p, a)}{plastic(p)}')


def shade(p, w, h):
    """What a thing leaves on the light page, under it and a little lower."""
    return p.define(f'shade-{w}-{h}', lambda: ''.join(f'<rect x="{-i}" y="{6 - i}" width="{w + 2 * i}" height="{h + 2 * i}" rx="{3 + i}" fill="#5A4218" fill-opacity=".034"/>' for i in (0, 1, 2, 3, 4, 5, 6, 7)))


# ---------------------------------------------------------------- made-up manga & comics in the same hand-drawn style
# Physical sizes in mm (matching Shelfworn's ratios against the 142 x 124 x 12.5 mm CD case):
# Manga tankobon: narrower, taller, noticeably thicker (110 x 158 x 22 mm) with cream page block.
# Stapled comic: taller, slim glossy booklet (124 x 176 x 6.5 mm) with issue corner box & bold masthead.
MANGA_SIZE = (110, 158, 22)
COMIC_SIZE = (124, 176, 6.5)

BOOKS = {
    'lamp': {
        'kind': 'novel', 'size': (110, 158, 20), 'bg': '#1D3F3B', 'ink': '#D9BE84', 'names': {'en': 'THE LAMPLIGHTER', 'es': 'EL FAROLERO'},
        'art': ('<path d="M0 0h110v158H0z" fill="#1D3F3B"/><path d="M7 7h96v144H7z" fill="none" stroke="#D9BE84" stroke-width="1.6"/>'
                '<path d="M26 24h58v6H26zM36 36h38v4H36zM55 58L34 98H76zM52 98h6v30h-6zM38 128h34v5H38z" fill="#D9BE84"/>')
    },
    'moth': {
        'kind': 'novel', 'size': (110, 158, 20), 'bg': '#7A2F45', 'ink': '#F2E3C4', 'names': {'en': 'MOTH SEASON', 'es': 'ESTACIÓN DE POLILLAS'},
        'art': ('<path d="M0 0h110v158H0z" fill="#7A2F45"/><circle cx="55" cy="84" r="33" fill="#F2B45E"/><path d="M53 66C32 44 16 60 24 80c4 11 16 14 29 8zM57 66c21-22 37-6 29 14-4 11-16 14-29 8z" fill="#F2E3C4"/>'
                '<path d="M53 60h4v40h-4z" fill="#2E1220"/><path d="M20 20h70v6H20zM34 32h42v4H34zM38 138h34v4H38z" fill="#F2E3C4"/>')
    },
    'lantern': {
        'kind': 'manga', 'size': MANGA_SIZE, 'bg': '#19353C', 'ink': '#F6EFE0', 'accent': '#E8684A', 'paper': '#EFE8D8',
        'num': '1', 'names': {'en': 'KIRI NO MACHI', 'es': 'KIRI NO MACHI'},
        'art': ('<path d="M0 0h110v158H0z" fill="#19353C"/><ellipse cx="44" cy="76" rx="56" ry="12" fill="#95C5BF" opacity=".16"/>'
                '<ellipse cx="66" cy="96" rx="52" ry="11" fill="#95C5BF" opacity=".14"/><path d="M55 24v28" stroke="#F6EFE0" stroke-width="1.6"/>'
                '<circle cx="55" cy="78" r="34" fill="#E8684A" opacity=".2"/><ellipse cx="55" cy="78" rx="19" ry="23" fill="#E8684A"/>'
                '<ellipse cx="55" cy="78" rx="17" ry="4" fill="none" stroke="#251513" stroke-width="1.1"/>'
                '<path d="M0 158v-30l24-8 24 9 32-12 30 9v32z" fill="#0C161A"/>'
                '<rect x="82" y="10" width="18" height="18" rx="1.5" fill="#E8684A"/><rect x="10" y="12" width="54" height="5" rx="1" fill="#F6EFE0"/>'
                '<rect x="10" y="21" width="32" height="3.5" rx="1" fill="#E8684A"/>')
    },
    'kiln': {
        'kind': 'manga', 'size': MANGA_SIZE, 'bg': '#ECE2CE', 'ink': '#261D17', 'accent': '#C94A2B', 'paper': '#F4EBD9',
        'num': '7', 'names': {'en': 'SOLAR KILN', 'es': 'SOLAR KILN'},
        'art': ('<path d="M0 0h110v158H0z" fill="#ECE2CE"/><circle cx="55" cy="70" r="31" fill="#C94A2B"/><circle cx="62" cy="67" r="14" fill="#E2A23B"/>'
                '<rect x="12" y="96" width="86" height="62" fill="#3A2A22"/><path d="M35 110a20 20 0 0 1 40 0v48H35z" fill="#ECE2CE"/>'
                '<rect x="22" y="114" width="66" height="44" fill="#261D17"/><path d="M41 124a14 14 0 0 1 28 0v34H41z" fill="#ECE2CE"/>'
                '<rect x="82" y="10" width="18" height="18" rx="1.5" fill="#C94A2B"/><rect x="10" y="12" width="52" height="5" rx="1" fill="#261D17"/>'
                '<rect x="10" y="21" width="28" height="3.5" rx="1" fill="#C94A2B"/>')
    },
    'tram': {
        'kind': 'manga', 'size': (110, 158, 25), 'bg': '#1F1829', 'ink': '#F7ECDA', 'accent': '#F0A647', 'paper': '#EBE1D2',
        'num': '1', 'names': {'en': 'NIGHT TRAM 9', 'es': 'NIGHT TRAM 9'},
        'art': ('<path d="M0 0h110v158H0z" fill="#1F1829"/><rect x="24" y="54" width="62" height="62" rx="3" fill="#382A4A"/>'
                '<rect x="30" y="63" width="21" height="24" fill="#F0A647"/><rect x="59" y="63" width="21" height="24" fill="#F0A647"/>'
                '<circle cx="55" cy="101" r="6" fill="#F0A647"/><rect x="31" y="120" width="19" height="38" fill="#F0A647" opacity=".32"/>'
                '<rect x="60" y="120" width="19" height="38" fill="#F0A647" opacity=".32"/>'
                '<rect x="82" y="10" width="18" height="18" rx="1.5" fill="#F0A647"/><rect x="10" y="12" width="56" height="5" rx="1" fill="#F7ECDA"/>'
                '<rect x="10" y="21" width="30" height="3.5" rx="1" fill="#F0A647"/>')
    },
    'orbital': {
        'kind': 'comic', 'size': COMIC_SIZE, 'bg': '#132752', 'ink': '#FFF7E0', 'accent': '#F5B82E', 'paper': '#F6F2E8',
        'num': '#14', 'names': {'en': 'ORBITAL DRIFT', 'es': 'ORBITAL DRIFT'},
        'art': ('<path d="M0 0h124v176H0z" fill="#132752"/>'
                '<polygon points="62,36 70,66 96,46 82,76 112,72 86,92 110,112 80,108 90,138 66,118 58,148 50,118 26,136 38,108 10,110 34,90 12,70 42,74 30,44 54,66" fill="#F5B82E"/>'
                '<circle cx="62" cy="96" r="22" fill="#E6493E"/><ellipse cx="62" cy="96" rx="46" ry="12" transform="rotate(-18 62 96)" fill="none" stroke="#FFF7E0" stroke-width="3.2"/>'
                '<rect width="124" height="31" fill="#0C1018" opacity=".88"/><rect x="6" y="5" width="23" height="21" fill="#F6F2E8"/>'
                '<rect x="10" y="9" width="15" height="3.5" fill="#141418"/><rect x="10" y="16" width="15" height="6" fill="#E6493E"/>'
                '<rect x="35" y="10" width="76" height="10" rx="1" fill="#F5B82E"/><rect x="8" y="155" width="108" height="13" fill="#0C1018" opacity=".84"/>'
                '<rect x="26" y="160" width="72" height="3.5" fill="#FFF7E0"/>')
    },
    'canyon': {
        'kind': 'comic', 'size': COMIC_SIZE, 'bg': '#CF4E2B', 'ink': '#1C1410', 'accent': '#F3D166', 'paper': '#F5EFE0',
        'num': '#3', 'names': {'en': 'RED CANYON', 'es': 'RED CANYON'},
        'art': ('<path d="M0 0h124v176H0z" fill="#2D7D82"/><rect y="62" width="124" height="114" fill="#CF4E2B"/>'
                '<circle cx="82" cy="76" r="22" fill="#F3D166"/><path d="M0 176v-64l22-16h34l12 22 20-10h22l14 18v50z" fill="#331710"/>'
                '<rect width="124" height="31" fill="#141114" opacity=".85"/><rect x="6" y="5" width="23" height="21" fill="#F5EFE0"/>'
                '<rect x="10" y="9" width="15" height="3.5" fill="#141418"/><rect x="10" y="16" width="15" height="6" fill="#CF4E2B"/>'
                '<rect x="35" y="10" width="74" height="10" rx="1" fill="#F3D166"/><rect x="8" y="155" width="108" height="13" fill="#141114" opacity=".84"/>'
                '<rect x="28" y="160" width="68" height="3.5" fill="#F5EFE0"/>')
    }
}


def book_front(p, b):
    w, h, _ = BOOKS[b]['size']
    return p.define(f'art-{b}', lambda: f'<clipPath id="in-{b}"><path d="M0 0h{w}v{h}H0z"/></clipPath><g clip-path="url(#in-{b})">{BOOKS[b]["art"]}</g>')


def book_spine(b, lang):
    info = BOOKS[b]
    bw, bh, bd = info['size']
    if info['kind'] == 'comic':
        return (f'<path d="M0 0h{bd}v{bh}H0z" fill="{info["bg"]}"/><path d="M0 0h{bd}v24H0z" fill="{info["accent"]}"/>'
                f'<path d="M0 0h{bd}v{bh}H0z" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="1"/>')
    title = info['names'][lang or 'en']
    if info['kind'] == 'novel':
        sz = min(10, 112 / width(title, 1, 700))
        return (f'<path d="M0 0h{bd}v{bh}H0z" fill="{info["bg"]}"/><path d="M0 9h{bd}v2H0zM0 147h{bd}v2H0z" fill="{info["ink"]}"/>'
                f'<g transform="translate({bd / 2 - sz * .34:.1f} 20) rotate(90)">{text(title, 0, 0, sz, 700, info["ink"])}</g>'
                f'<path d="M0 0h{bd}v{bh}H0z" fill="none" stroke="#fff" stroke-opacity=".28"/>')
    sz = min(9.5, 68 / max(1, width(title, 1, 700)))
    return (f'<path d="M0 0h{bd}v{bh}H0z" fill="{info["paper"]}"/><path d="M0 0h{bd}v10H0z" fill="{info["accent"]}"/>'
            f'<rect x="2.4" y="15" width="{bd - 4.8:.1f}" height="14" rx="1" fill="{info["bg"]}"/>'
            f'{text(info["num"], bd / 2, 25.5, 9.5, 700, info["ink"], "middle")}'
            f'<g transform="translate({bd / 2 - sz * .34:.1f} 38) rotate(90)">{text(title, 0, 0, sz, 700, "#1B181D")}</g>'
            f'<rect x="2.6" y="114" width="{bd - 5.2:.1f}" height="18" fill="{info["bg"]}"/><circle cx="{bd / 2:.1f}" cy="123" r="4.8" fill="{info["accent"]}"/>'
            f'<path d="M0 0h{bd}v{bh}H0z" fill="none" stroke="#231A2E" stroke-opacity=".28" stroke-width="1.2"/>')


def book_pages(w, h, vertical=True):
    """Cream striated page block edge (right fore-edge or top/bottom edges)."""
    lines = ''.join(f'<path d="M{x:.1f} 1v{h - 2}" stroke="#C9BFA9" stroke-width=".8"/>' for x in [w * k / 6 for k in range(1, 6)]) if vertical else ''.join(
        f'<path d="M1 {y:.1f}h{w - 2}" stroke="#C9BFA9" stroke-width=".8"/>' for y in [h * k / 5 for k in range(1, 5)])
    return f'<path d="M0 0h{w}v{h}H0z" fill="#EAE2D1"/>{lines}<path d="M0 0h{w}v{h}H0z" fill="none" stroke="#231A2E" stroke-opacity=".24" stroke-width="1.2"/>'


def book_face(name, pose, dims, flat=False):
    x, y, k, r = pose
    corner, across, down = FACES[name]

    def see(v):
        return k * sum(r[0][i] * v[i] for i in range(3)), -k * sum(r[1][i] * v[i] for i in range(3))
    o, a, b = see([c * h / 2 for c, h in zip(corner, dims)]), see(across), see(down)
    if a[0] * b[1] - a[1] * b[0] < .012 * k * k:
        if not flat:
            return None
        a, b = ((0, 0), b) if math.hypot(*a) < math.hypot(*b) else (a, (0, 0))
    if name in ('left', 'right'):
        a, b = b, (-a[0], -a[1])
    return *a, *b, x + o[0], y + o[1]


def book_box(p, b, pose, lang=None, opacity=None):
    """A closed manga volume or stapled comic following pose(seconds), matching box()'s hand-drawn vector look."""
    info = BOOKS[b]
    bw, bh, bd = info['size']
    rim = f'<rect x=".8" y=".8" width="{bw - 1.6}" height="{bh - 1.6}" rx="1.6" fill="none" stroke="#fff" stroke-opacity=".34" stroke-width="1.6"/>'
    gloss = f'<path d="M2 0H{bw * .42:.1f}L10 {bh}H2z" fill="#fff" opacity="{.10 if info["kind"] == "comic" else .05}"/>'
    crease = f'<path d="M6.5 2V{bh - 2}" stroke="#000" stroke-opacity=".22" stroke-width="1.4"/>' if info['kind'] != 'comic' else ''
    looks = {
        'left': lambda: p.define(f'bs-{b}-{lang or "n"}', lambda: book_spine(b, lang)),
        'right': lambda: p.define(f'bp-r-{b}', lambda: book_pages(bd, bh, True)),
        'top': lambda: p.define(f'bp-t-{b}', lambda: book_pages(bw, bd, False)),
        'bottom': lambda: p.define(f'bp-b-{b}', lambda: book_pages(bw, bd, False)),
        'front': lambda: p.define(f'bf-{b}', lambda: f'{book_front(p, b)}{gloss}{crease}{rim}'),
        'back': lambda: p.define(f'bb-{b}', lambda: f'<path d="M0 0h{bw}v{bh}H0z" fill="{info["bg"]}"/>{rim}')
    }
    out = f'<g{p.move("matrix", lambda t: book_face("front", pose(t), info["size"], True))}>{shade(p, bw, bh)}</g>' if p.light and p.screen else ''
    for name in ('left', 'right', 'top', 'bottom', 'front'):
        if any(book_face(name, pose(i / 12), info['size']) for i in range(round(p.T * 12))):
            out += f'<g{p.move("matrix", lambda t, name=name: book_face(name, pose(t), info["size"], True))}>{f'<g transform="rotate(-90)">{looks[name]()}</g>' if name in ("left", "right") else looks[name]()}</g>'
    return f'<g{p.move("opacity", lambda t: (opacity(t),)) if opacity else ""}>{out}</g>'


# ---------------------------------------------------------------- a case in space: x right, y up, z to the viewer
def turn(x, y, z, order='XYZ'):
    x, y, z = (math.radians(v) for v in (x, y, z))
    one = {'X': [[1, 0, 0], [0, math.cos(x), -math.sin(x)], [0, math.sin(x), math.cos(x)]],
           'Y': [[math.cos(y), 0, math.sin(y)], [0, 1, 0], [-math.sin(y), 0, math.cos(y)]],
           'Z': [[math.cos(z), -math.sin(z), 0], [math.sin(z), math.cos(z), 0], [0, 0, 1]]}
    out = one[order[0]]
    for k in order[1:]:
        out = [[sum(out[i][n] * one[k][n][j] for n in range(3)) for j in range(3)] for i in range(3)]
    return out


# the corner each begins at, its direction across and its direction down, in halves of the case
FACES = {'left': ((-1, 1, -1), (0, 0, 1), (0, -1, 0)), 'right': ((1, 1, 1), (0, 0, -1), (0, -1, 0)), 'top': ((-1, 1, -1), (1, 0, 0), (0, 0, 1)),
         'bottom': ((-1, -1, 1), (1, 0, 0), (0, 0, -1)), 'front': ((-1, 1, 1), (1, 0, 0), (0, -1, 0)), 'back': ((1, 1, -1), (-1, 0, 0), (0, -1, 0))}


def face(name, pose, flat=False):
    """pose: x and y on the picture, pixels per millimetre, and the turn. When the face looks away: None, or folded where it is."""
    x, y, k, r = pose
    corner, across, down = FACES[name]

    def see(v):
        return k * sum(r[0][i] * v[i] for i in range(3)), -k * sum(r[1][i] * v[i] for i in range(3))
    o, a, b = see([c * h / 2 for c, h in zip(corner, (W, H, D))]), see(across), see(down)
    if a[0] * b[1] - a[1] * b[0] < .012 * k * k:
        if not flat:
            return None
        a, b = ((0, 0), b) if math.hypot(*a) < math.hypot(*b) else (a, (0, 0))
    if name in ('left', 'right'):  # browsers move between matrices by their first axis: let it be the long one, or thin sides fly off
        a, b = b, (-a[0], -a[1])
    return *a, *b, x + o[0], y + o[1]


def box(p, a, pose, lang=None, opacity=None, spin=None, skin=None):
    """A closed case that follows pose(seconds). Its faces hide one another as those of any box do. skin: translucent or classic, for the drawings that show its back."""
    looks = {
        'left': lambda: p.define(f's-{a}', lambda: spine(p, a, lang, D) + f'<path d="M0 0h{D}v{H}H0z" fill="none" stroke="#fff" stroke-opacity=".35"/>'),
        'right': lambda: p.define('edge', lambda: f'<path d="M0 0h{D}v{H}H0z" fill="{p.c["side"]}"/><path d="M{D / 2} 0v{H}" stroke="#fff" stroke-opacity=".3"/>'),
        'top': lambda: p.define('lid', lambda: f'<path d="M0 0h{W}v{D}H0z" fill="{p.c["lid"]}"/><path d="M0 {D / 2}h{W}" stroke="#fff" stroke-opacity=".4"/>'),
        'bottom': lambda: p.define('foot', lambda: f'<path d="M0 0h{W}v{D}H0z" fill="{p.c["foot"]}"/><path d="M0 {D / 2}h{W}" stroke="#fff" stroke-opacity=".5"/>'),
        'front': lambda: f'{tray(p)}<g transform="translate(1.5 0)">{spine(p, a, lang, 11.5)}</g>{disc(p, a, spin)}{plastic(p)}' if spin else front(p, a, lang),
        'back': lambda: classic_back(p) if skin == 'classic' else clear_back(p, a),
    }
    if skin == 'classic':
        looks['front'] = lambda: classic_front(p, a, lang)
    out = f'<g{p.move("matrix", lambda t: face("front", pose(t), True))}>{shade(p, W, H)}</g>' if p.light and p.screen and not skin else ''
    for name in FACES:
        if name == 'back' and skin is None:  # only the drawings that turn a case right round
            continue
        if any(face(name, pose(i / 12)) for i in range(round(p.T * 12))):
            out += f'<g{p.move("matrix", lambda t, name=name: face(name, pose(t), True))}>{f'<g transform="rotate(-90)">{looks[name]()}</g>' if name in ("left", "right") else looks[name]()}</g>'
    return f'<g{p.move("opacity", lambda t: (opacity(t),)) if opacity else ""}>{out}</g>'


def blend(a, b, k):
    return (*mix(a[:3], b[:3], k), [mix(tuple(u), tuple(v), k) for u, v in zip(a[3], b[3])])


# ---------------------------------------------------------------- 0. the name, and what it does
def hero():
    p = Picture(1000, 344, 16, 5.57, 'Shelfworn. FLAC and MP3 files turn into CDs, CBZ and CBR files into a comic and a manga, and EPUB and PDF files into books.', 'light', True)
    p.add('<g transform="translate(120 24)">')
    mark = (ROOT / 'web/static/wordmark.svg').read_text(encoding='utf8')
    paths = [line.strip() for line in mark.splitlines() if '<path' in line]

    def up(t):
        return ease(t, .4, 1.1) - ease(t, 1.5, 2.2)
    p.add('<g transform="translate(104 2) scale(.54)">')
    p.add(f'<g{p.move("matrix", lambda t: (1, 0, 0, 1, 10 * up(t), -14 * up(t)))}>{paths[0]}</g>')
    p.add(*(s.replace(CREAM, p.c['ink']) for s in paths[1:]), '</g>')
    # What it is for, two of each: music, comics and manga, books.
    hero_items = [('.flac', 'cd', 'jumps'), ('.mp3', 'cd', 'lighthouse'), ('.cbz', 'book', 'orbital'), ('.cbr', 'book', 'lantern'), ('.epub', 'book', 'lamp'), ('.pdf', 'book', 'moth')]
    for i, (kind, media, item_id) in enumerate(hero_items):
        x, y, go, home = -6 + i * 140 + i // 2 * 36, 222, 1.6 + i, 13.6 + i * .25  # one at a time, so that between two of them nothing is half turned

        def done(t, go=go, home=home):
            return ease(t, go, go + .95) - ease(t, home, home + 1.1)

        def page(t, done=done, x=x, y=y):
            return max(.002, math.cos(math.pi * min(.5, done(t)))), 0, 0, 1, x, y - 14 * math.sin(math.pi * done(t))

        def letters(t, done=done):  # gone before the sheet is narrow
            return clamp((math.cos(math.pi * min(.5, done(t))) - .84) / .13),

        scale_k = .72 if (media == 'book' and BOOKS[item_id]['kind'] == 'comic') else .78 if media == 'book' else .9
        base_y = 217 if media == 'book' else y

        def pose(t, done=done, x=x, base_y=base_y, scale_k=scale_k, i=i):
            s, snake, a = done(t), ease(t, 8, 9) - ease(t, 11.8, 12.8), (t - 8) * TAU / 2.4 - i * 1.1
            return (x, base_y - 14 * math.sin(math.pi * s) + 14 * snake * math.sin(a), scale_k, turn(12 - 8 * snake * math.cos(a), 28 + 62 * clamp(2 - 2 * s), -7 * snake * math.cos(a)))
        name = f'<g{p.move("opacity", letters)}>{text(kind, 0, 33, 31, 700, p.c["ink"], "middle")}</g>'
        if media == 'book' and BOOKS[item_id]['kind'] == 'novel':  # its file is a book already, shut, with its back at the left
            file = (f'<path d="M-40-62H42a6 6 0 0 1 6 6V62H-38a10 10 0 0 1-10-10V-54a8 8 0 0 1 8-8z" fill="{p.c["panel"]}" stroke="{p.c["soft"]}" stroke-width="2"/>'
                    f'<path d="M48 45H-38a8.5 8.5 0 0 0 0 17M-36-62V45" fill="none" stroke="{p.c["soft"]}" stroke-width="2"/><path d="M-20-38H32M-20-24H14" stroke="{p.c["line"]}" stroke-width="5" stroke-linecap="round"/>'
                    f'<g transform="translate(6 -8) scale(.86)">{name}</g>')
        else:
            file = (f'<path d="M-40-62H24L48-38V54a8 8 0 0 1-8 8H-40a8 8 0 0 1-8-8V-54a8 8 0 0 1 8-8z" fill="{p.c["panel"]}" stroke="{p.c["soft"]}" stroke-width="2"/>'
                    f'<path d="M24-62V-38H48" fill="none" stroke="{p.c["soft"]}" stroke-width="2"/><path d="M-28-28H6M-28-12H18" stroke="{p.c["line"]}" stroke-width="5" stroke-linecap="round"/>{name}')
        p.add(f'<g{p.move("opacity", lambda t, done=done: (1 if done(t) < .5 else 0,))}><g{p.move("matrix", page)}>{file}</g></g>')
        vis = lambda t, done=done: 1 if done(t) >= .5 else 0  # noqa: E731
        p.add(book_box(p, item_id, pose, None, vis) if media == 'book' else box(p, item_id, pose, None, vis))
    p.add('</g>')
    p.save('logo')


# ---------------------------------------------------------------- the views, as in src/views/
NAMES = {'en': ['Cascade', 'Wave', 'Shelf', 'Crate', 'Floor'], 'es': ['Cascada', 'Ola', 'Estante', 'Cajón', 'Suelto']}
WAVE = ([-20.5, -11.4, -6.6, -2.5, 1.6, 3.9, 7.4, 10.4, 13.2], [20.5, 13.6, 8.7, 5.2, 1.9, -4.4, -6.9, -10.2, -13.6], [-41, -42, -42.2, -42.9, -45.3, -49, -54, -58, -62],
        [-40, -39, -38, -36, -39, -44, -42, -40, -40], [-36, -36, -36, -36, -40, -42, -40, -38, -38], [-44, -28, -11, 5, 26, 46, 62, 76, 90])


def along(table, first, o):
    i = o - first
    a = int(clamp(math.floor(i), 0, len(table) - 2))
    return mix(table[a], table[a + 1], i - a)


def lens(at, r, fov=42.7):
    f = 185 / math.tan(math.radians(fov / 2))
    k = f / -at[2]
    return 380 + at[0] * k, 186 - at[1] * k, k / 10, r


def focus(o):
    t = max(0, 1 - abs(o))
    return t * t * (3 - 2 * t)


def seen(view, o):
    """Where the case o places from the one in focus is in a view, as in src/views/."""
    r = random.Random(round(o) * 7 + 100)
    a, b, c = (r.random() - .5 for _ in range(3))
    if view == 0:
        return lens((-.97 + 3.27 * o + 4 * focus(o), -.32 + 3.84 * o, -158.5 - 4.18 * o), turn(21.5, -24.6, -1.2), 11.2)
    if view == 1:
        v = [along(q, -4, o) for q in WAVE]
        way = turn(*v[3:], 'YXZ')
        return lens([q + 3.5 * focus(o) * way[i][0] for i, q in enumerate(v[:3])], way)  # the one in front goes a little out of the pile
    if view == 3:
        behind, loose, lean, above = o + 5, 1 if o > -5 else 0, math.radians(-8), math.radians(21)
        y, z = -6.2 + 6.2 * math.cos(lean), -4.1 * behind + 6.2 * math.sin(lean)
        return lens((a * .9 * loose, y * math.cos(above) - z * math.sin(above) - 3.4, y * math.sin(above) + z * math.cos(above) - 32.5), turn(13, b * 3 * loose, c * 1.6 * loose))
    i = o + 5
    row, x = (0, i - 1.5) if i < 4 else (1, i - 5) if i < 7 else (2, i - 8.5)
    held = focus(o)  # it lies straight, a little over the others
    return lens((x * 15.6 + a * 2, (1 - row) * 13.4 + b * 1.6, -44 + 7.5 * held), turn(b * 6 * (1 - held), a * 6 * (1 - held), c * 24 * (1 - held)))


# How tall each kind stands on the Shelf, in millimetres, as in src/volume/stand.js.
STANDS = {'manga': 138, 'novel': 150, 'comic': 160}


def standing(kinds, k, foot, over=0, middle=380.):
    """Spines side by side, one touching the next, all on their feet on one line, as in src/views/shelf.js. kinds: {place: (media, id)}, with 0 in front, in the middle; k: pixels per millimetre; over: degrees over the shelf the eye is."""
    def size(o):
        media, name = kinds[o]
        if media == 'cd':
            return W, H, D, k
        w, h, d = BOOKS[name]['size']
        return w, h, d, k * STANDS[BOOKS[name]['kind']] / h
    way, out, up = turn(over, 90, 0), {}, math.radians(over)
    for side in (-1, 1):
        x = 1.6 * k  # the ones beside it make it a little room
        for o in range(0, max(kinds) * side + side, side):
            w, h, d, own = size(o)
            x += d * own / 2 if o else 0
            # The front of its foot is what stands on the line.
            out[o] = middle + side * x * (1 if o else 0), foot - (h / 2 * math.cos(up) + w / 2 * math.sin(up)) * own, own, way
            x += d * own / 2
    x, y, k, way = out[0]
    out[0] = x, y - 4.5 * k, k * 1.03, way
    return out


# ---------------------------------------------------------------- 1. take one out
def close(yaw, pitch=0., back=0., x=380., y=185., k=2.35):
    """The case close up: `back`, how far it still is, as it comes."""
    return x, y, k * (1 - .21 * back), turn(pitch + .5, yaw + 6.2 - 9 * back, 0)


def out_quint(t, a, long):
    return 1 - (1 - clamp((t - a) / long)) ** 4


def take(theme, lang):
    p = Picture(760, 370, 12, 5.6, {'en': 'Cases go by in a pile. One is chosen: it comes close, alone, and is turned to see its spine.',
                                    'es': 'Las cajas pasan en una pila. Una es elegida: viene cerca, sola, y se gira para ver su lomo.'}[lang], theme, True)
    cut, home = 3.2, 8.9  # the picture goes dark for a moment between one thing and the next

    def scroll(t):
        return sum(ease(t, .4 + i * .75, 1.2 + i * .75) for i in range(3)) - 3 * ease(t, 9.7, 11.5)

    def row(t):
        return 1 - clamp((t - cut) / .16) if t < home else clamp((t - home - .16) / .1)

    def alone(t):
        return clamp((t - cut - .16) / .1) * (1 - clamp((t - home) / .16))

    def mine(t):
        hand = math.sin(clamp((t - 4.5) / 4) * TAU)
        return close(34 * hand, 9 * math.sin(clamp((t - 4.5) / 4) * math.pi), 1 - out_quint(t, cut + .16, .85))
    p.add(f'<g{p.move("opacity", lambda t: (row(t),))}>')
    for slot in range(8, -6, -1):
        p.add(box(p, ROW[(slot + 1) % 9], lambda t, slot=slot: seen(0, slot - scroll(t)), lang))
    p.add('</g>', box(p, 'lighthouse', mine, lang, alone))
    p.save(f'take-{lang}')


# ---------------------------------------------------------------- 2. the open case
TRACKS = {'en': ['Harbour Rain', 'A Name on the Bow', 'Every Lamp on the Hill', 'Low Tide, Loud Radio', 'The Long Way Round', 'The Keeper’s Light'],
          'es': ['Lluvia en el puerto', 'Un nombre en la proa', 'Cada lámpara de la loma', 'Marea baja, radio alta', 'El camino largo', 'La luz del farero']}
BIG, TOP = 2.5, 30
SHEET, FADED, SUNG = '#261A1B', '#E9A58C', '#FFF6E8'  # the paper inside the lid, its ink, and the track that plays


def listed(n, s, x, y, size, playing=False):
    """A line of the list: its number and its name, or the little bars and the name in full light."""
    if not playing:
        return text(str(n), x, y, size * .78, 600, FADED, 'middle') + text(s, x + 8, y, size, 600, FADED)
    bars_ = ''.join(f'<rect x="{x - 3.3 + i * 2.4:.1f}" y="{y - h:.1f}" width="1.7" height="{h}" fill="{SUNG}"/>' for i, h in enumerate((2.8, 5.6, 4.2)))
    return bars_ + text(s, x + 8, y, size, 700, SUNG)


def tracklist(p, lang, sounds, on):
    name = ALBUMS['lighthouse'][3][lang][1]
    out = f'<rect width="{W}" height="{H}" rx="2.5" fill="{SHEET}"/>{text(name, 9, 18, min(10.5, 124 / width(name, 1, 700)), 700, SUNG)}'
    for i, s in enumerate(TRACKS[lang]):
        y = 37 + i * 15.4
        if i == sounds:
            out += f'<g{p.move("opacity", lambda t: (1 - on(t),))}>{listed(i + 1, s, 14, y, 9.6)}</g><g{p.move("opacity", lambda t: (on(t),))}>{listed(i + 1, s, 14, y, 9.6, True)}</g>'
        else:
            out += listed(i + 1, s, 14, y, 9.6)
    return out + rim(p)


def lying(p, left, lid):
    """The shade of a case that opens, which grows with it once the lid is over."""
    def over(t):
        return max(0, -math.cos(math.pi * lid(t)))
    if p.light:
        p.add(f'<g{p.move("matrix", lambda t: (BIG * (1 + over(t)), 0, 0, BIG, left(t) - W * BIG * over(t), TOP))}>{shade(p, W, H)}</g>')


def opened(theme, lang):
    p = Picture(760, 446, 17, 8.8, {'en': 'The case opens like a book: its six tracks on the left, the disc on the right. A click on the second track lights it and the disc turns. The pointer goes down to the bar and moves the song along its line.',
                                    'es': 'La caja se abre como un libro: sus seis temas a la izquierda, el disco a la derecha. Un clic en el segundo tema lo enciende y el disco gira. El puntero baja a la barra y adelanta la canción por su línea.'}[lang], theme, True)
    click, grab, drop = 3.7, 6.2, 9.6

    def lid(t):
        return ease(t, .9, 2.4) - ease(t, 14.8, 16.2)

    def left(t):
        return mix(380 - W * BIG / 2, 380, lid(t))

    def share(t):
        return .012 * max(0, t - click) if t < grab else mix(.03, .58, ease(t, grab, drop)) + .012 * max(0, t - drop)

    def bar(t):  # with something in the hand there is one at the foot
        return clamp((t - .9) * 2) * (1 - clamp((t - 15.4) * 2))

    LEFT, ALONG, LINE, LOUD = 240, 256, 408, 540  # in it, the line of the song: where it begins, how long it is and how low, and where that of the volume begins

    def knob(t):
        return LEFT + ALONG * share(t), LINE

    def hand(t):
        song, rest = (238, TOP + 50 * BIG), (560, 500)
        if t < click:
            return mix(rest, song, ease(t, 2.3, 3.5))
        if t < grab:
            return mix(song, knob(grab), ease(t, 4.1, 5.8))
        return knob(t) if t < drop else mix(knob(drop), rest, ease(t, 10.2, 11.6))

    def shut(t):  # the lid's outside, from the hinge to the free edge
        c, d = max(.002, math.cos(math.pi * lid(t))), math.sin(math.pi * lid(t))
        return c * BIG, d * .16 * BIG, 0, BIG, left(t), TOP

    def wide(t):  # its inside, from the free edge to the hinge
        c, d = max(.002, -math.cos(math.pi * lid(t))), math.sin(math.pi * lid(t))
        return c * BIG, -d * .16 * BIG, 0, BIG, left(t) - c * W * BIG, TOP + d * .16 * BIG * W

    def lit(t):
        return clamp((t - click) * 5) * (1 - clamp((t - 14.4) * 4))
    lying(p, left, lid)
    p.add(f'<g{p.move("matrix", lambda t: (BIG, 0, 0, BIG, left(t), TOP))}>{tray(p)}<g transform="translate(1.5 0)">{spine(p, "lighthouse", lang, 11.5)}</g>'
          f'{disc(p, "lighthouse", p.move("spin", lambda t: (1800 * ease(t, click, 14.6),), 12))}{rim(p)}</g>')
    ink = p.c['ink']
    line = f'fill="none" stroke="{ink}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"'
    thick = 'fill="none" stroke-width="4" stroke-linecap="round"'
    song = f'{TRACKS[lang][1]} · {ALBUMS["lighthouse"][3][lang][0]}'
    p.add(f'<g{p.move("opacity", lambda t: (bar(t),))}><rect x="90" y="362" width="580" height="68" rx="28" fill="{p.c["panel"]}" stroke="{p.c["line"]}"/>'
          f'<g fill="{ink}" fill-opacity=".1"><circle cx="122" cy="396" r="17"/><circle cx="638" cy="396" r="17"/></g>'
          f'<path d="M129 396H115M120.5 390.5L115 396L120.5 401.5M631 391H645M631 396H645M631 401H645" {line}/>{text(song, 156, 387, 12.5, 540, ink)}'
          f'<path d="M171 402v12l-9-6zM205 402v12l9-6z" fill="{ink}"/><path d="M159 402v12M217 402v12M185 402v12M191 402v12" {line}/>'
          f'<path d="M{LEFT} {LINE}h{ALONG}M{LOUD} {LINE}h64" stroke="{ink}" stroke-opacity=".24" {thick}/>'
          f'<path d="M{LEFT} {LINE}h{ALONG}" fill="none" stroke="{ink}" stroke-width="4" stroke-dasharray="{ALONG} 999"{p.move("dash", lambda t: (ALONG - ALONG * share(t),), 12)}/>'
          f'<g{p.move("matrix", lambda t: (1, 0, 0, 1, *knob(t)))}><circle r="7" fill="{ink}"/></g>'
          f'<path transform="translate({LOUD - 30} {LINE - 12})" d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11" {line}/>'
          f'<path d="M{LOUD} {LINE}h38" stroke="{ink}" {thick}/><circle cx="{LOUD + 38}" cy="{LINE}" r="7" fill="{ink}"/></g>')
    p.add(f'<g{p.move("opacity", lambda t: (1 if lid(t) < .5 else 0,))}><g{p.move("matrix", shut)}><rect width="{W}" height="{H}" rx="2.5" fill="#fff" fill-opacity=".05"/>{plastic(p)}</g></g>')
    p.add(f'<g{p.move("opacity", lambda t: (1 if lid(t) >= .5 else 0,))}><g{p.move("matrix", wide)}>{tracklist(p, lang, 1, lit)}</g></g>')
    p.add(f'<g{p.move("matrix", lambda t: (1, 0, 0, 1, *hand(t)))}><path d="M0 0L0 25L6 19.5L10 29L15 27L11 17.5L19 17z" fill="#fff" stroke="#15111A" stroke-width="1.6" stroke-linejoin="round"/></g>')
    p.save(f'open-{lang}')


# ---------------------------------------------------------------- 3. the words beside the shut case: one object, that turns as one
VERSES = {'en': ['Paint a name on the bow,', 'leave the harbour to rain.', 'Every lamp on the hill', 'counts us home again.', '', 'Take the long way round', 'to the lighthouse, slow.', 'Someone left the light on', 'so the boats would know.'],
          'es': ['Píntale un nombre a la proa,', 'déjale el puerto a la lluvia.', 'Cada lámpara de la loma', 'nos cuenta a la vuelta.', '', 'Vamos por el camino largo', 'hasta el faro, despacio.', 'Alguien dejó la luz prendida', 'para que vuelvan los barcos.']}
ROOM = {'left': -276, 'top': 91, 'width': 184, 'height': 174}  # of src/verses.js, in millimetres from the middle of the case
PIVOT, NEAR = 102.5, 1.98


def lyrics(theme, lang):
    p = Picture(760, 370, 18, 6.6, {'en': 'A closed case with the words of the song floating at its left, with nothing behind them. The line that is sung is lit. The case and the words turn together, as one thing.',
                                    'es': 'Una caja cerrada, con la letra de la canción flotando a su izquierda, sin nada detrás. El verso que se canta está encendido. La caja y la letra giran juntas, como una sola cosa.'}[lang], theme, True)
    p.near = .6
    sung = [n for n, s in enumerate(VERSES[lang]) if s]
    size = min(13.6, (ROOM['width'] - 2) / max(width(s, 1) for s in VERSES[lang] if s))  # larger than the program's, to be read on a telephone
    long = [width(s, size) if s else 0 for s in VERSES[lang]]
    tops, y = [], 0
    for s in VERSES[lang]:
        tops.append(y)
        y += size * (1.5 if s else .75)

    def reading(t):  # L shows them, and L hides them
        return ease(t, .3, 1.2) - ease(t, 16.4, 17.3)

    def way(t):
        hand = math.cos((t - 1.2) / 15.2 * 2 * TAU) if 1.2 < t < 16.4 else 1
        return turn(.5 + 5 * math.sin(clamp((t - 1.2) / 15.2) * 2 * TAU), mix(6.2, 4 + 20 * hand, reading(t)), 0)

    def seat(t, u, v=0):
        x, y, near = loose(t, u, v)  # and the two together stay in the middle of the picture
        return x + reading(t) * (380 - (loose(t, ROOM['left'])[0] + loose(t, W / 2)[0]) / 2), y, near

    def loose(t, u, v=0):
        """A point of the plane they share, in millimetres from the middle of the case, and how large things are there."""
        m, k = way(t), reading(t)
        x = u + PIVOT * k
        near = mix(2.35, NEAR, k) / (1 - (m[2][0] * x + m[2][1] * v) / 480)
        return 380 + (m[0][0] * x + m[0][1] * v) * near, 185 - (m[1][0] * x + m[1][1] * v) * near, near

    def line(t, n):
        """The plane as it is at that line, so that the lines draw together where they are far."""
        u, v, half = ROOM['left'], ROOM['top'] + up(t) - tops[n] - size * 1.08, long[n] / 2
        (x0, y0, _), (x1, y1, _), (x2, y2, _), (x3, y3, _) = seat(t, u, v), seat(t, u + 2 * half, v), seat(t, u + half, v + 4), seat(t, u + half, v - 4)
        return (x1 - x0) / half / 2, (y1 - y0) / half / 2, (x3 - x2) / 8, (y3 - y2) / 8, x0, y0

    def at(n):
        return 1.9 + n * 1.72

    def up(t):
        """What is above the room: the line that is sung goes by its middle."""
        def stop(n):
            return tops[sung[n]] + size * .75 - ROOM['height'] * .44
        return stop(0) + sum((stop(n) - stop(n - 1)) * ease(t, at(n), at(n) + .6) for n in range(1, len(sung)))

    def edge(t, n):
        far = min(tops[n] - up(t), up(t) + ROOM['height'] - tops[n] - size * 1.5) / ROOM['height']
        x = clamp((far + .02) / .22)
        return x * x * (3 - 2 * x)
    p.add(box(p, 'lighthouse', lambda t: (*seat(t, 0), way(t)), lang, None, p.move('spin', lambda t: (72 * t,), 12)))
    p.add(f'<g{p.move("opacity", lambda t: (clamp(reading(t) * 5 - 4),))}>')
    for n, s in enumerate(VERSES[lang]):
        if s:
            begins = at(sung.index(n))

            def much(t, n=n, begins=begins):
                return (edge(t, n) * mix(p.c['faint'], 1, clamp((t - begins) * 3) - clamp((t - begins - 1.72) * 3)),)
            p.add(f'<g{p.move("opacity", much)}><g{p.move("matrix", lambda t, n=n: line(t, n))}>{text(s, 0, 0, size, 600, p.c["ink"])}</g></g>')
    p.add('</g>')
    p.save(f'lyrics-{lang}')


# ---------------------------------------------------------------- comics, manga and books: they open, and their pages turn
PW, PH, NEAR_PAGE = 110, 158, 2.1
INK, PAPER, NIGHT = '#1B181D', '#EDE3CF', '#453D3C'
CHAPTER = {'en': ('The Lamplighter', 'One'), 'es': ('El farolero', 'Uno')}


FOLD = ''.join(f'<linearGradient id="fold-{n}" x1="{a}" x2="{b}"><stop stop-color="#2A1E14" stop-opacity="0"/><stop offset="1" stop-color="#2A1E14" stop-opacity=".42"/></linearGradient>'
               for n, a, b in (('l', 0, 1), ('r', 1, 0)))  # what the light leaves dark by the spine


def robot(x, y, k=1., pole=True):
    """Who lights the lamps in the invented manga."""
    lamp = f'<path d="M13-34V0" stroke="{INK}" stroke-width="1.6"/><path d="M9.5-42h7l-1.5 8h-4z" fill="{INK}"/>' if pole else ''
    return (f'<g transform="translate({x} {y}) scale({k})">{lamp}<path d="M-4-12V0M4-12V0" stroke="{INK}" stroke-width="2.6"/><rect x="-8" y="-24" width="16" height="13" rx="3" fill="{PAPER}" stroke="{INK}" stroke-width="1.6"/>'
            f'<rect x="-9" y="-39" width="18" height="14" rx="5" fill="{PAPER}" stroke="{INK}" stroke-width="1.6"/><circle cx="-3.5" cy="-32" r="1.6" fill="{INK}"/><circle cx="3.5" cy="-32" r="1.6" fill="{INK}"/></g>')


def cat(x, y, k=1.):
    return f'<path transform="translate({x} {y}) scale({k})" d="M-7 0c-1-8 1-12 4-14l-1-9 4 3h4l4-3-1 9c3 3 4 8 3 14zM9-1c6 0 6-8 4-12" fill="{INK}" stroke="{INK}" stroke-width="1.2"/>'


def said(x, y, w):
    """What somebody says: a balloon, with its words as lines."""
    return (f'<rect x="{x}" y="{y}" width="{w}" height="14" rx="7" fill="{PAPER}" stroke="{INK}"/><path d="M{x + 7} {y + 5}h{w - 14}M{x + 10} {y + 9}h{w - 20}" stroke="{INK}" stroke-width="1.6"/>')


def scene(n, x, y, w, h):
    """A panel, x and y its corner: the rain, the hills, a start, the moon."""
    r = random.Random(n * 13 + round(w))
    if n % 4 == 0:
        fall = ''.join(f'M{r.uniform(0, w):.0f} {r.uniform(0, h - 12):.0f}l-1.5 7' for _ in range(round(w / 2.2)))
        inside = f'<path d="M0 0h{w}v{h}H0z" fill="#B9AF9F"/><path d="{fall}" stroke="{PAPER}"/><path d="M0 {h - 9}h{w}v9H0z" fill="{PAPER}"/>{robot(w * .68, h - 4, .82)}{cat(w * .3, h - 3, .6)}'
    elif n % 4 == 1:
        inside = f'<circle cx="{w * .72:.0f}" cy="13" r="8" fill="{PAPER}" stroke="{INK}"/><path d="M0 {h * .6:.0f}l{w * .3:.0f}-9 {w * .25:.0f} 7 {w * .45:.0f}-11V{h}H0z" fill="#8F877B"/>{robot(w * .4, h - 3, .8)}'
    elif n % 4 == 2:
        rays = ''.join(f'M{w / 2:.0f} {h / 2:.0f}L{w / 2 + 90 * math.cos(i * TAU / 22):.0f} {h / 2 + 90 * math.sin(i * TAU / 22):.0f}' for i in range(22))
        inside = f'<path d="{rays}" stroke="{INK}" stroke-width=".9"/><circle cx="{w / 2:.0f}" cy="{h / 2:.0f}" r="17" fill="{PAPER}"/>{cat(w / 2, h / 2 + 10, .95)}'
    else:
        inside = f'<path d="M0 0h{w}v{h}H0z" fill="{INK}"/><circle cx="{w * .25:.0f}" cy="14" r="8" fill="{PAPER}"/><path d="M0 {h - 8}h{w}v8H0z" fill="#8F877B"/>{robot(w * .7, h - 4, .82)}'
    clip = f'c{n}-{round(w)}-{round(h)}'
    return (f'<clipPath id="{clip}"><path d="M0 0h{w}v{h}H0z"/></clipPath><g transform="translate({x} {y})"><g clip-path="url(#{clip})">{inside}</g>'
            f'<path d="M0 0h{w}v{h}H0z" fill="none" stroke="{INK}" stroke-width="1.8"/></g>')


def drawn(n):
    """A page of the manga: three rows, one of them of two panels."""
    out, whole = '', n % 3
    for row in range(3):
        y = 9 + row * 48.5
        if row == whole:
            out += scene(n + row, 9, y, 92, 44) + said(14, y + 4, 34)
        else:
            out += scene(n + row + 1, 9, y, 42, 44) + scene(n + row + 2, 55, y, 46, 44)
    return out


def written(lang, first, night, large):
    """A page of a book: its lines, as they lie, and the head of the chapter."""
    ink, r = ('#DDD3C7' if night else '#4B423F'), random.Random(31 if first else 32)
    step, thick, y, out = (11.5, 3.6, 24, '') if large else (8, 2.4, 24, '')
    if first:
        out = text(CHAPTER[lang][1], PW / 2, 34, 15 if large else 12, 700, ink, 'middle')
        y = 54
    while y < PH - 16:
        short = r.random() < .16
        out += f'<rect x="16" y="{y:.1f}" width="{r.uniform(30, 55) if short else 78:.0f}" height="{thick}" rx="{thick / 2}" fill="{ink}" fill-opacity=".8"/>'
        y += step * (1.5 if short else 1)
    return out


def leafed(p, front_, back_, turned, fold, side, near, top):
    """A leaf or a cover, that goes over the fold: `turned` 0, on its side (-1 the left) with its front seen; 1, on the other with its back."""
    def lies(which):
        def at(t):
            a = turned(t)
            c, d = math.cos(math.pi * a), math.sin(math.pi * a) * .1
            c = max(.002, c if which == 'front' else -c) * near
            left_ = (side < 0) == (which == 'front')
            return (c, d * near, 0, near, fold(t) - PW * c, top - d * PW * near) if left_ else (c, -d * near, 0, near, fold(t), top)
        return at
    show = {'front': lambda t: (1 if turned(t) < .5 else 0,), 'back': lambda t: (1 if turned(t) >= .5 else 0,)}
    return [f'<g{p.move("opacity", show[w])}><g{p.move("matrix", lies(w))}>{what}</g></g>' for w, what in (('front', front_), ('back', back_))]


def volume(p, a, b, side, cover, pages, on, colour):
    """A volume that is in the hand from a to b: it opens, two leaves go over, and it shuts. pages: 0 is seen beside the cover, 1 on the first leaf."""
    near, top = NEAR_PAGE, (p.h - PH * NEAR_PAGE) / 2

    def lid(t):
        return ease(t, a + .9, a + 2.2) - ease(t, b - 2.1, b - .8)

    def fold(t):
        return 380 - side * PW * near / 2 * (1 - lid(t))

    def leaf(n):
        go = a + 3.3 + n * 1.9
        return lambda t: ease(t, go, go + 1.1) - ease(t, b - 2.1, b - .8)

    def page(n, left_):  # a hair inside the cover, and darker to the fold
        x = 1.6 if left_ else 0
        return (f'<path d="M{x} 1.6h{PW - 1.6}v{PH - 3.2}h-{PW - 1.6}z" fill="{PAPER}"/>{pages[n]}'
                f'<path d="M{PW - 16 if left_ else 0} 1.6h16v{PH - 3.2}h-16z" fill="url(#fold-{"l" if left_ else "r"})"/>')
    if FOLD not in p.defs:
        p.defs.append(FOLD)
    here = side < 0
    board = f'<rect width="{PW}" height="{PH}" rx="1.6" fill="{colour}"/>'
    still = p.move('matrix', lambda t: (near, 0, 0, near, fold(t) - (PW * near if here else 0), top))
    one = leafed(p, page(1, here), page(2, not here), leaf(0), fold, side, near, top)
    two = leafed(p, page(3, here), page(4, not here), leaf(1), fold, side, near, top)
    lid_ = leafed(p, cover, board + page(0, not here), lid, fold, side, near, top)
    p.add(f'<g{p.move("opacity", lambda t: (on(t),))}>')
    def over(t):
        return max(0, -math.cos(math.pi * lid(t)))
    if p.light:
        p.add(f'<g{p.move("matrix", lambda t: (near * (1 + over(t)), 0, 0, near, fold(t) - PW * near * (1 if here else over(t)), top))}>{shade(p, PW, PH)}</g>')
    p.add(f'<g{still}>{board}{page(5, here)}</g>', two[0], one[0], lid_[0], lid_[1], one[1], two[1], '</g>')


def read(theme, lang):
    p = Picture(760, 370, 19, 5.4, {'en': 'A manga opens from right to left, and its pages turn. Then a book opens from left to right, its pages turn, and it changes to larger letters on night paper.',
                                    'es': 'Un manga se abre de derecha a izquierda, y pasan sus páginas. Después un libro se abre de izquierda a derecha, pasan sus páginas, y cambia a letra más grande sobre papel nocturno.'}[lang], theme, True)
    half = 9.2

    def first(t):
        return clamp((t - .1) * 6) * (1 - clamp((t - half + .3) * 6))

    def second(t):
        return clamp((t - half - .1) * 6) * (1 - clamp((t - p.T + .3) * 6))
    volume(p, 0, half, -1, book_front(p, 'lantern'), [drawn(n) for n in range(6)], first, BOOKS['lantern']['bg'])

    def dusk(t):
        return ease(t, half + 6.2, half + 6.7)
    name = CHAPTER[lang][0].split(' ')
    cover = (f'<rect width="{PW}" height="{PH}" rx="1.6" fill="#1D3F3B"/><rect x="6" y="6" width="{PW - 12}" height="{PH - 12}" fill="none" stroke="#D9BE84" stroke-width="1.2"/>'
             f'{text(name[0], PW / 2, 34, 14, 700, "#D9BE84", "middle")}{text(name[1], PW / 2, 51, 14, 700, "#D9BE84", "middle")}<path d="M55 82L38 112H72zM53 112h4v26h-4zM42 138h26v4H42z" fill="#D9BE84"/>')

    def paper(first_, left_):
        """The same page by day and by night: the letters and the paper that are chosen."""
        night = f'<path d="M{1.6 if left_ else 0} 1.6h{PW - 1.6}v{PH - 3.2}h-{PW - 1.6}z" fill="{NIGHT}"/>{written(lang, first_, True, True)}'
        return f'{written(lang, first_, False, False)}<g{p.move("opacity", lambda t: (dusk(t),))}>{night}</g>'
    volume(p, half, p.T, 1, cover, [paper(False, True), paper(True, False), paper(False, True), paper(False, False), paper(False, True), paper(False, False)], second, '#1D3F3B')
    p.save(f'read-{lang}')


# ---------------------------------------------------------------- 4. five ways to see them
MIXED_VIEWS = [
    ('cd', 'rain'), ('book', 'lantern'), ('cd', 'jumps'), ('book', 'orbital'), ('cd', 'bus'),
    ('cd', 'lighthouse'), ('book', 'kiln'), ('cd', 'salt'), ('book', 'canyon'), ('cd', 'garden'), ('book', 'lamp')
]


def views(theme, lang):
    each = 2.8
    p = Picture(760, 420, round(each * 5, 1), each * 3 + 1, {'en': 'CDs, comics, manga and books go from one view to another: Cascade, Wave, Shelf, Crate and Floor.',
                                                           'es': 'CD, cómics, mangas y libros pasan de una vista a otra: Cascada, Ola, Estante, Cajón y Suelto.'}[lang], theme, True)
    p.near = .9
    row = standing({o: MIXED_VIEWS[(o + 5) % len(MIXED_VIEWS)] for o in range(-12, 13)}, 1.72, 320)

    def on_shelf(t, late=0.):
        return ease(t, each * 2 - 1 + late, each * 2 - .25 + late) - ease(t, each * 3 - 1, each * 3 - .4)
    for far in range(12, 5, -1):  # what only the Shelf has room for: it comes up to its feet, the middle first
        for o in (-far, far):
            media, item_id = MIXED_VIEWS[(o + 5) % len(MIXED_VIEWS)]

            def rises(t, at=row[o], late=.012 * far):
                return at[0], at[1] + 60 * (1 - on_shelf(t, late)), *at[2:]

            def there(t, far=far, late=.012 * far):
                return on_shelf(t, late) * clamp((13 - far) / 3)
            p.add(book_box(p, item_id, rises, lang, there) if media == 'book' else box(p, item_id, rises, lang, there))
    for o in range(5, -6, -1):  # the farthest first
        media, item_id = MIXED_VIEWS[(o + 5) % len(MIXED_VIEWS)]
        scale_mul = 0.80 if (media == 'book' and BOOKS[item_id]['kind'] == 'comic') else 0.86 if media == 'book' else 1.0
        places = [row[o] if v == 2 else (x, y, k * scale_mul, r) for v in range(5) for x, y, k, r in [seen(v if v != 2 else 0, o)]]

        def pose(t, places=places, late=.035 * abs(o)):
            v = int(t / each + 1e-9) % 5
            k = ease(t - int(t / each + 1e-9) * each, each - 1 + late, each - .25 + late)
            return blend(places[v], places[(v + 1) % 5], k) if k > 0 else places[v]
        p.add(book_box(p, item_id, pose, lang) if media == 'book' else box(p, item_id, pose, lang))
    p.add(f'<rect x="250" y="362" width="260" height="46" rx="23" fill="{p.c["panel"]}" stroke="{p.c["line"]}"/>')
    for i, s in enumerate(NAMES[lang]):
        def shown(t, i=i):
            t = (t - i * each + .5) % p.T
            return (clamp((t - .3) * 5) * (1 - clamp((t - each) * 5)),)
        w = width(s, 27) + 30
        p.add(f'<g{p.move("opacity", shown)}>{text(str(i + 1), 380 - w / 2, 394, 27, 600, p.c["soft"])}{text(s, 380 - w / 2 + 30, 394, 27, 600, p.c["ink"])}</g>')
    p.save(f'views-{lang}')


# ---------------------------------------------------------------- 6. back on the shelf
BACK_BOOKS = {-17: 'lamp', -16: 'lantern', -11: 'orbital', -8: 'tram', -7: 'kiln', -3: 'lantern', -2: 'kiln', 4: 'lamp', 5: 'moth', 9: 'tram', 10: 'lantern', 15: 'canyon', 16: 'kiln'}


def back(theme, lang):
    p = Picture(760, 270, 9, .4, {'en': 'A shelf of CD, manga and book spines, with a gap. The case in the hand turns, goes into the gap and stands with the rest.',
                                  'es': 'Un estante de lomos de CD, mangas y libros, con un hueco. La caja que está en la mano gira, entra en el hueco y queda con las demás.'}[lang], theme, True)
    p.near = .6

    many = 20
    row = standing({o: ('book', BACK_BOOKS[o]) if o in BACK_BOOKS else ('cd', ROW[(o + 4) % 9]) for o in range(-many, many + 1)}, 1.27, 248, 7)
    p.defs.append(f'<linearGradient id="under" x2="0" y2="1"><stop stop-color="{p.c["ink"]}" stop-opacity=".22"/><stop offset="1" stop-color="{p.c["ink"]}" stop-opacity="0"/></linearGradient>')
    p.add('<path d="M0 247H760V262H0z" fill="url(#under)"/>')
    for far in range(many, 0, -1):
        for o in (-far, far):
            manga = BACK_BOOKS.get(o)
            p.add(book_box(p, manga, lambda t, at=row[o]: at, lang) if manga else box(p, ROW[(o + 4) % 9], lambda t, at=row[o]: at, lang))

    def mine(t):
        home = ease(t, 1.3, 3.2) - ease(t, 7.2, 8.8)
        x, y, k, _ = row[0]
        return x, mix(122, y, home) - 10 * math.sin(math.pi * home), mix(1.66, k, home), turn(mix(3, 7, home), mix(24, 90, home), 0)
    p.add(box(p, ROW[4], mine, lang))
    p.save(f'back-{lang}')


# ---------------------------------------------------------------- the two skins of a case
def classic_front(p, a, lang):
    """A jewel case as it was sold: the cover is the booklet, in front of everything, and the spine is printed once."""
    def make():
        return (f'<rect width="{W}" height="{H}" rx="2.5" fill="{p.c["tray"]}"/><g transform="translate(1.5 0)">{spine(p, a, lang, 11.5)}</g>'
                f'<g transform="translate(15 2.5) scale(1.07)"><clipPath id="booklet"><rect width="113" height="113" rx="1"/></clipPath><g clip-path="url(#booklet)">{p.define(f"a-{a}", lambda: ALBUMS[a][0])}</g></g>'
                f'{plastic(p)}')
    return p.define(f'c-{a}-{lang}', make)


def clear_back(p, a):
    """A clear case from behind: the tray, and under the disc the silver of it."""
    def make():
        wedges = ''.join(f'<path d="M0 0L{56.5 * math.cos(i * TAU / 9):.1f} {56.5 * math.sin(i * TAU / 9):.1f}A56.5 56.5 0 0 1 {56.5 * math.cos((i + .5) * TAU / 9):.1f} {56.5 * math.sin((i + .5) * TAU / 9):.1f}z" fill="{c}" fill-opacity=".34"/>'
                         for i, c in enumerate(['#E0568F', '#F08A5D', '#FFE066', '#3DCCC7', '#5B8DEF', '#8A63D2', '#E0568F', '#FFE066', '#3DCCC7']))
        return (f'<rect width="{W}" height="{H}" rx="2.5" fill="{p.c["tray"]}"/><linearGradient id="silver" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#D5D2DA"/><stop offset=".5" stop-color="#8F8B96"/><stop offset="1" stop-color="#C4C1CA"/></linearGradient>'
                f'<g transform="translate({W - CX} {CY})">{seat(p)}<circle r="56.5" fill="url(#silver)"/>{wedges}'
                f'{hub(p)}</g>'
                f'{corners(p, (10.5, 117))}<path d="M{W - 13} 0h11.5v{H}h-11.5z" fill="{ALBUMS[a][1]}"/>{rim(p)}')
    return p.define(f'cb-{a}', make)


def classic_back(p):
    """The card behind the tray of a classic case: black, with nothing on it."""
    return p.define('card', lambda: f'<rect width="{W}" height="{H}" rx="2.5" fill="#1B1A1C"/><path d="M{W - 13} 0V{H}" stroke="#fff" stroke-opacity=".2"/>{rim(p)}')


SKINS = {'en': ['Translucent', 'Classic'], 'es': ['Translúcida', 'Clásica']}


def skins(theme, lang):
    p = Picture(760, 390, 14, 1.5, {'en': 'Two cases of the same album, turning: the Translucent one, with the cover printed on the disc, and the Classic one, a jewel case with its booklet in front and a black card behind.',
                                    'es': 'Dos cajas del mismo álbum, girando: la Translúcida, con la portada impresa en el disco, y la Clásica, una caja de CD con su librillo al frente y una tarjeta negra atrás.'}[lang], theme, True)
    p.near = .6

    def yaw(t):
        return 180 * (ease(t, 3.2, 5.2) - ease(t, 8.7, 10.7)) + 24 * math.sin(t * TAU / 7)

    def picked(t, i):  # the one picked is the one lifted: first the clear one, then the classic one, and the clear one again
        classic = clamp((t - 7) * 3) - clamp((t - 13) * 3)
        return classic if i else 1 - classic

    def chosen(i):
        return lambda t: (picked(t, i),)
    for i, skin in enumerate(('translucent', 'classic')):
        x = 200 + 360 * i

        def pose(t, x=x, i=i):
            up = chosen(i)(t)[0]
            return x, 164 - 10 * up, 1.78, turn(6, yaw(t), 0)
        name = SKINS[lang][i]
        w = width(name, 26) + 56
        if p.light:
            p.add(f'<g{p.move("matrix", lambda t, pose=pose: face("front", (*pose(t)[:3], turn(0, (yaw(t) + 90) % 180 - 90, 0)), True))}>{shade(p, W, H)}</g>')
        p.add(box(p, 'lighthouse', pose, lang, None, None, skin), text(name, x, 347, 26, 600, p.c['ink'], 'middle'))
        p.add(f'<g{p.move("opacity", chosen(i))}><rect x="{x - w / 2:.1f}" y="313" width="{w:.1f}" height="50" rx="25" fill="{p.c["ink"]}"/>{text(name, x, 347, 26, 600, p.c["page"], "middle")}</g>')
    p.save(f'skins-{lang}')


# ---------------------------------------------------------------- the case of two discs: the second tray swings out
TWO = {'en': [['Harbour Rain', 'Every Lamp', 'Low Tide'], ['Night Bus', 'Last Stop', 'Morning']],
       'es': [['Lluvia en el puerto', 'Cada lámpara', 'Marea baja'], ['Bus nocturno', 'Última parada', 'La mañana']]}


def double(theme, lang):
    p = Picture(760, 440, 18, 4.6, {'en': 'A case of two discs. The lid opens, and the first tray swings out with its disc, so both discs are seen. The list has the tracks of CD 1 and of CD 2. A click on the second disc plays it, and a click on a track of the first plays that one.',
                                    'es': 'Una caja de dos discos. La tapa se abre, y la primera bandeja sale con su disco, así que se ven los dos. La lista tiene los temas del CD 1 y del CD 2. Un clic en el segundo disco lo reproduce, y un clic en un tema del primero reproduce ese.'}[lang], theme, True)
    open_, click, change, shut_ = .8, 5.6, 10.6, 15.2
    top, hinge = 65, 14  # the tray hangs from the spine

    def lid(t):
        return ease(t, open_, open_ + 1.6) - ease(t, shut_, shut_ + 1.6)

    def left(t):
        return mix(380 - W * BIG / 2, 380, lid(t))

    def leaf(t):  # a third of a half turn, and edge on while the second disc plays: LEAF in src/main.js
        out = clamp((lid(t) - .3) / .7)
        return mix(.33, .5, ease(t, click, click + .7) - ease(t, change, change + .7)) * out * out * (3 - 2 * out)

    def hand(t):
        rest, disc2, track = (610, 470), (694, top + 60 * BIG), (232, top + 53 * BIG)
        if t < click + .6:
            return mix(rest, disc2, ease(t, 3.9, 5.3))
        return mix(disc2, track, ease(t, 8.6, 10.2)) if t < change + .6 else mix(track, rest, ease(t, change + .8, change + 2.4))

    def shut(t):
        c, d = max(.002, math.cos(math.pi * lid(t))), math.sin(math.pi * lid(t))
        return c * BIG, d * .16 * BIG, 0, BIG, left(t), top

    def wide(t):
        c, d = max(.002, -math.cos(math.pi * lid(t))), math.sin(math.pi * lid(t))
        return c * BIG, -d * .16 * BIG, 0, BIG, left(t) - c * W * BIG, top + d * .16 * BIG * W

    def see(t, u, v=0.):
        """A point of the first tray, u from the hinge and v from the middle, as the program shows it: what is near is larger. The eye is a little to the left."""
        angle = math.pi * leaf(t)
        near = 520 / (520 - u * math.sin(angle))
        return left(t) + (hinge - 32 + (32 + u * math.cos(angle)) * near) * BIG, top + (62 + v * near) * BIG

    def there(u, v=0.):
        """Something small on the tray, round that point."""
        def at(t):
            (x, y), (ax, ay), (bx, by) = see(t, u, v), see(t, u + .5, v), see(t, u, v + .5)
            return (ax - x) * 2, (ay - y) * 2, (bx - x) * 2, (by - y) * 2, x, y
        return at

    def spread(a, b, c):
        """The half of a square with those three corners."""
        def at(t):
            (x, y), (ax, ay), (bx, by) = see(t, *a), see(t, *b), see(t, *c)
            return ax - x, ay - y, bx - x, by - y, x, y
        return at

    def along_(a, b):
        def at(t):
            (x, y), (bx, by) = see(t, *a), see(t, *b)
            return bx - x, by - y, y - by, bx - x, x, y
        return at

    def lies(t):
        """A disc seen so is an ellipse, and its hole is not in the middle of it."""
        u = CX - hinge
        (a, y), (b, _) = see(t, u - 56.5), see(t, u + 56.5)
        tall = max(see(t, u + 56.5 * math.cos(i / 24), 56.5 * math.sin(i / 24))[1] for i in range(20, 56)) - y
        return (b - a) / 113, 0, 0, tall / 56.5, (a + b) / 2, y

    def plays(a, b):
        return lambda t: clamp((t - a) * 5) * (1 - clamp((t - b) * 5))
    second, first = plays(click, change), plays(change, shut_ - .3)
    spin2 = p.move('spin', lambda t: (1440 * ease(t, click, change + .4),), 12)
    spin1 = p.move('spin', lambda t: (1080 * ease(t, change, shut_),), 12)
    p.add(f'<g{p.move("matrix", lambda t: (BIG, 0, 0, BIG, left(t), top))}>{tray(p)}<g transform="translate(1.5 0)">{spine(p, "lighthouse", lang, 11.5)}</g>{disc(p, "lighthouse", spin2)}{rim(p)}</g>')
    name = ALBUMS['lighthouse'][3][lang][1]
    out = f'<rect width="{W}" height="{H}" rx="2.5" fill="{SHEET}"/>{text(name, 9, 16, min(10, 124 / width(name, 1, 700)), 700, SUNG)}'
    for cd, (names, y) in enumerate(zip(TWO[lang], (30, 78))):
        out += text(f'CD {cd + 1}', 9, y, 8, 700, FADED)
        for i, s in enumerate(names):
            at, on = y + 12.4 + i * 12, {(0, 1): first, (1, 0): second}.get((cd, i))
            if on:
                out += f'<g{p.move("opacity", lambda t, on=on: (1 - on(t),))}>{listed(i + 1, s, 14, at, 8.8)}</g><g{p.move("opacity", lambda t, on=on: (on(t),))}>{listed(i + 1, s, 14, at, 8.8, True)}</g>'
            else:
                out += listed(i + 1, s, 14, at, 8.8)
    p.add(f'<g{p.move("opacity", lambda t: (1 if lid(t) >= .5 else 0,))}><g{p.move("matrix", wide)}>{out}{rim(p)}</g></g>')
    far, end = 1, W - hinge - 1
    corners_ = (far, -61), (end, -61), (end, 61), (far, 61)
    half = '<path d="M0 0L1 0L0 1z" fill="#fff"/>'
    p.add(f'<g opacity="{.07 if not p.light else .2}"><g{p.move("matrix", spread(corners_[0], corners_[1], corners_[3]))}>{half}</g><g{p.move("matrix", spread(corners_[2], corners_[3], corners_[1]))}>{half}</g></g>')
    line = f'<path d="M0 0H1" stroke="{p.c["rim"]}" stroke-opacity="{p.c["rims"]}" stroke-width="2.5" stroke-linecap="round" vector-effect="non-scaling-stroke"/>'
    p.add(*(f'<g{p.move("matrix", along_(a, b))}>{line}</g>' for a, b in zip(corners_[:3], corners_[1:])))
    p.add(*(f'<g{p.move("matrix", there(x - hinge, y - 62))}><circle r="9.5" fill="none" stroke="{p.c["mark"]}" stroke-opacity="{p.c["marks"]}" stroke-width="1.4"/></g>' for x in (25, 131.5) for y in (11, 113)))
    p.add(f'<g{p.move("matrix", lambda t: (*lies(t)[:4], lies(t)[4] + 5 * math.sin(math.pi * leaf(t)), lies(t)[5]))}><circle r="56.5" fill="#B9B3BF"/></g>')  # its edge
    p.add(f'<g{p.move("matrix", lies)}><g transform="translate({-CX} {-CY})">{disc(p, "lighthouse", spin1, False)}</g></g><g{p.move("matrix", there(CX - hinge))}>{hub(p)}</g>')
    p.add(f'<g{p.move("opacity", lambda t: (1 if lid(t) < .5 else 0,))}><g{p.move("matrix", shut)}><rect width="{W}" height="{H}" rx="2.5" fill="#fff" fill-opacity=".05"/>{plastic(p)}</g></g>')
    p.add(f'<g{p.move("matrix", lambda t: (1, 0, 0, 1, *hand(t)))}><path d="M0 0L0 25L6 19.5L10 29L15 27L11 17.5L19 17z" fill="#fff" stroke="#15111A" stroke-width="1.6" stroke-linejoin="round"/></g>')
    p.save(f'double-{lang}')


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    asked = sys.argv[1:]
    if not asked or 'hero' in asked:
        hero()
    for draw in (take, opened, lyrics, read, views, skins, double, back):
        if not asked or draw.__name__ in asked:
            for tongue in ('en', 'es'):
                draw(PAGES[draw.__name__], tongue)
