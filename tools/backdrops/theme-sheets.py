# python tools/backdrops/theme-sheets.py: the three sheets of the light page, from the pictures that room.mjs left in stages/claro-052/look.
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parents[2] / 'stages/claro-052'
LOOK = OUT / 'look'
FONT = lambda size: ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', size)
GROUND, INK, DIM = '#8d8778', '#16121b', '#2d2833'

def sheet(name, title, says, columns, rows, wide, crop=None):
    """columns: (heading, ending of the file); rows: (what it is, name of the shot, its own crop)"""
    first = Image.open(LOOK / f'{rows[0][1]}{columns[0][1]}.png')
    def part(shot, end, own):
        path = LOOK / f'{shot}{end}.png'
        if not path.exists(): return None
        i = Image.open(path).convert('RGB')
        box = own or crop
        if box: i = i.crop(box)
        return i.resize((wide, round(i.height * wide / i.width)), Image.LANCZOS)
    parts = [[part(shot, end, own) for _, end in columns] for _, shot, own in rows]
    tall = [max(i.height for i in r if i) for r in parts]
    left, gap, top = 210, 10, 150
    s = Image.new('RGB', (left + len(columns) * (wide + gap) + 20, top + sum(tall) + gap * len(rows) + 20), GROUND)
    d = ImageDraw.Draw(s)
    d.text((24, 16), title, font=FONT(38), fill=INK)
    d.text((24, 66), says, font=FONT(21), fill=DIM)
    for k, (head, _) in enumerate(columns): d.text((left + k * (wide + gap), top - 38), head, font=FONT(25), fill=INK)
    y = top
    for (what, *_), r, h in zip(rows, parts, tall):
        d.multiline_text((24, y + 10), what, font=FONT(22), fill=INK, spacing=4)
        for k, i in enumerate(r):
            x = left + k * (wide + gap)
            if i: s.paste(i, (x, y))
            else: d.text((x + 16, y + 12), 'igual que en crema', font=FONT(20), fill=DIM)
        y += h + gap
    s.save(OUT / name)
    print(name, s.size)

EDGE = '-black-light-edge'

def pairs(name, title, says, shots, wide, across, crop=None):
    """Each thing with the dark one at its left: `across` pairs in a row."""
    parts = []
    for what, shot in shots:
        two = [Image.open(LOOK / f'{shot}{end}.png').convert('RGB') for end in ('-black', EDGE)]
        parts.append((what, [i.resize((wide, round(i.height * wide / i.width)), Image.LANCZOS) for i in two]))
    tall, gap, head, top = parts[0][1][0].height, 6, 40, 110
    each = wide * 2 + gap + 34
    s = Image.new('RGB', (24 + across * each, top + ((len(parts) - 1) // across + 1) * (tall + head + 16) + 12), GROUND)
    d = ImageDraw.Draw(s)
    d.text((24, 12), title, font=FONT(38), fill=INK)
    d.text((24, 64), says, font=FONT(21), fill=DIM)
    for k, (what, (dark, light)) in enumerate(parts):
        x, y = 24 + k % across * each, top + k // across * (tall + head + 16)
        d.text((x, y), what, font=FONT(25), fill=INK)
        s.paste(dark, (x, y + head)); s.paste(light, (x + wide + gap, y + head))
    s.save(OUT / name)
    print(name, s.size)

VIEWS = [('Cascada', 'skewed'), ('Ola', 'wave'), ('Estante', 'shelf'), ('Arco', 'pink'), ('Cajón', 'crate'), ('Suelo', 'floor')]
pairs('hoja-1-vistas-pc.png', 'Las seis vistas en el PC', 'Oscuro a la izquierda, claro a la derecha. La aplicación de verdad, con una colección inventada.', VIEWS, 820, 2)
pairs('hoja-2-telefono.png', 'El teléfono, de pie', 'La página de Android en un navegador de escritorio, no en un teléfono: las barras del sistema no salen.',
      [(w, 'phone-' + s) for w, s in VIEWS + [('Abierto', 'open'), ('Letras', 'lyrics'), ('Menú', 'menu'), ('Cómic en la mano', 'hand'), ('Leyendo', 'reading'), ('Primera pantalla', 'first')]], 330, 4)
pairs('hoja-3-disco-lectura-menu.png', 'Disco, letras, cómic, lectura y menús', 'Oscuro a la izquierda, claro a la derecha.',
      [('Disco fuera', 'out'), ('Estuche abierto', 'open'), ('Letras', 'lyrics'), ('Serpiente', 'serpent'), ('Cómics', 'comics'), ('Libros', 'books'), ('Cómic en la mano', 'hand'), ('Leyendo un cómic, con la barra', 'comicbar'), ('Leyendo un libro, con la barra', 'textbar'), ('Menú', 'menu'), ('Menú, aspecto', 'look'), ('Teclas', 'keys'), ('Tutorial', 'tutorial'), ('Aviso', 'notice'), ('Pregunta', 'asks'), ('Con el teclado: el foco en "Wave"', 'focus'), ('Primera pantalla', 'first')], 820, 2)
sheet('hoja-4-plastico-y-blancos.png', 'El plástico y los discos blancos', 'Sin tocar, abierto y de frente se queda en una línea, y flota. La 1 lleva sus destellos, además de bordes, sombra y reflejo en la tapa. La 2, la bandeja oscura de los estuches de entonces.',
      [('Negro (hoy)', '-black'), ('Crema, sin tocar', '-black-light-raw'), ('1. Elegida', EDGE), ('2. Bandeja oscura', '-black-light-tray')],
      [('Abierto', 'open', (440, 260, 1480, 830)), ('Por detrás', 'back', (560, 200, 1400, 860)), ('De lado', 'pink', (620, 180, 1320, 860)), ('Disco blanco', 'white', (620, 180, 1320, 860)), ('Apilados', 'skewed', (420, 100, 1460, 860)), ('Estuche\nclásico', 'classic', (440, 260, 1480, 830))], 620)
