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
sheet('hoja-1-oscuro-y-claro.png', 'Shelfworn, oscuro y claro', 'La aplicación de verdad con una colección inventada. Crema #e6d6ab liso, y el mismo cuarto de la noche pero de día.',
      [('Negro (hoy)', '-black'), ('Crema liso', EDGE), ('Cuarto de día', '-day-light-edge')],
      [('Música', 'skewed', None), ('Cómics', 'comics', None), ('Libros', 'books', None), ('Disco abierto', 'open', None), ('Letras', 'lyrics', None), ('Menú', 'menu', None), ('Cómic\nen la mano', 'hand', None), ('Leyendo', 'reading', None), ('Primera\npantalla', 'first', None)], 760)
sheet('hoja-2-casos-dificiles.png', 'El plástico, el disco y su brillo sobre crema', 'Sin tocar, de lado aguanta; abierto y de frente se queda en una línea, y flota. Dos arreglos: 1, bordes que toman luz y sombra suave; 2, además la bandeja oscura de los estuches de entonces.',
      [('Negro (hoy)', '-black'), ('Crema, sin tocar', '-black-light-raw'), ('1. Bordes', EDGE), ('2. Bandeja oscura', '-black-light-tray')],
      [('Abierto', 'open', (440, 260, 1480, 830)), ('Por detrás', 'back', (560, 200, 1400, 860)), ('De lado', 'pink', (620, 180, 1320, 860)), ('Disco blanco', 'white', (620, 180, 1320, 860)), ('Apilados', 'skewed', (420, 100, 1460, 860)), ('Estuche\nclásico', 'classic', (440, 260, 1480, 830))], 620)
rows = [('Estante', 'phone-pink'), ('Cascada', 'phone-skewed'), ('Abierto', 'phone-open'), ('Letras', 'phone-lyrics'), ('Menú', 'phone-menu'), ('Cómics', 'phone-comics'), ('En la mano', 'phone-hand'), ('Primera pantalla', 'phone-first')]
W, H = 340, 737
s = Image.new('RGB', (190 + len(rows) * (W + 10) + 10, 150 + 3 * (H + 10) + 10), GROUND)
d = ImageDraw.Draw(s)
d.text((24, 16), 'El teléfono, de pie', font=FONT(38), fill=INK)
d.text((24, 66), 'La página de Android en un navegador de escritorio, no en un teléfono.', font=FONT(21), fill=DIM)
for k, (what, shot) in enumerate(rows):
    x = 190 + k * (W + 10)
    d.text((x, 112), what, font=FONT(24), fill=INK)
    for j, end in enumerate(['-black', EDGE, '-day-light-edge']):
        path = LOOK / f'{shot}{end}.png'
        if path.exists(): s.paste(Image.open(path).convert('RGB').resize((W, H), Image.LANCZOS), (x, 150 + j * (H + 10)))
        else: d.text((x + 12, 162 + j * (H + 10)), 'igual que en crema', font=FONT(20), fill=DIM)
for j, what in enumerate(['Negro\n(hoy)', 'Crema\nliso', 'Cuarto\nde día']): d.multiline_text((24, 160 + j * (H + 10)), what, font=FONT(26), fill=INK)
s.save(OUT / 'hoja-3-telefono.png')
print('hoja-3-telefono.png', s.size)
