"""Pasa los PNG de `render/` a los WebP que cargan la web y la app.

    python design/piezas/a_webp.py            # todo lo que haya en render/
    python design/piezas/a_webp.py trato pago # solo esas
    EDICION=app SALIDA=<carpeta> python design/piezas/a_webp.py   # los de la app, a movil/public

Solo toma los finales; un borrador nunca llega a la web. Necesita Pillow.
"""
import os
import sys

from PIL import Image

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RENDER = os.environ.get('SALIDA', os.path.join(RAIZ, 'design', 'piezas', 'render'))
WEB = os.path.join(RAIZ, 'public', 'piezas')
APP = os.path.join(RAIZ, 'movil', 'public', 'piezas')
EVENTOS = os.path.join(RAIZ, 'src', 'assets', 'eventos')
FONDO_DEL_PIE = '#0D0B09'


def abre(nombre):
    return Image.open(os.path.join(RENDER, f'final-{nombre}.png')).convert('RGBA')


def guarda(imagen, nombre, calidad, carpeta=WEB, **mas):
    ruta = os.path.join(carpeta, f'{nombre}.webp')
    imagen.save(ruta, quality=calidad, method=6, **mas)
    print(f'{nombre}.webp  {imagen.width}x{imagen.height}  {os.path.getsize(ruta) / 1000:.0f} kB')


def caja(i):
    """Lo que ocupa el dibujo. Por debajo de 8 es la sombra que se apaga: no cuenta."""
    return i.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox()


def cuadrada(nombre):
    """Recortada al dibujo y centrada en un cuadrado."""
    i = abre(nombre)
    dibujo = i.crop(caja(i))
    lado = int(max(dibujo.size) * 1.03)
    q = Image.new('RGBA', (lado, lado), (0, 0, 0, 0))
    q.paste(dibujo, ((lado - dibujo.width) // 2, (lado - dibujo.height) // 2))
    return q


def pieza(nombre):
    q = cuadrada(nombre)
    for t in (200, 440, 880):
        guarda(q.resize((t, t), Image.LANCZOS), f'{nombre}-{t}', 82 if t < 880 else 78, alpha_quality=90)


# ── la app: viaja dentro del APK, así que dos medidas y lo justo de peso ──

# Las que solo salen en una fila o en una celda: la grande no se carga nunca.
SOLO_PEQUENAS = ('medalla1', 'medalla2', 'medalla3', 'ficha_eth')


def pieza_de_la_app(nombre):
    q = cuadrada(nombre)
    guarda(q.resize((160, 160), Image.LANCZOS), f'{nombre}-s', 80, APP, alpha_quality=85)
    if nombre not in SOLO_PEQUENAS:
        guarda(q.resize((400, 400), Image.LANCZOS), nombre, 78, APP, alpha_quality=85)


def abeja(vuelo=('abeja0', 'abeja1', 'abeja2', 'abeja3')):
    """Las posiciones de las alas, ida y vuelta, en un WebP que se repite."""
    fotos = [abre(n) for n in vuelo]
    # El mismo recorte para todas: si no, el cuerpo daría saltos.
    cajas = [caja(f) for f in fotos]
    x0, y0 = min(c[0] for c in cajas), min(c[1] for c in cajas)
    x1, y1 = max(c[2] for c in cajas), max(c[3] for c in cajas)
    lado = int(max(x1 - x0, y1 - y0) * 1.03)
    cuadros = []
    for f in fotos:
        q = Image.new('RGBA', (lado, lado), (0, 0, 0, 0))
        q.paste(f.crop((x0, y0, x1, y1)), ((lado - (x1 - x0)) // 2, (lado - (y1 - y0)) // 2))
        cuadros.append(q.resize((280, 280), Image.LANCZOS))
    guarda(cuadros[1], 'abeja-quieta', 80, APP, alpha_quality=85)
    vuelta = cuadros + cuadros[-2:0:-1]
    guarda(vuelta[0], 'abeja', 72, APP, save_all=True, append_images=vuelta[1:], duration=45, loop=0, alpha_quality=80)


def bienvenida():
    """La primera pantalla de la app, recortada a lo que ocupa."""
    i = abre('bienvenida')
    i = i.crop(caja(i))
    guarda(i.resize((1080, round(i.height * 1080 / i.width)), Image.LANCZOS), 'bienvenida', 80, APP, alpha_quality=85)


def cabeza():
    """La cabecera del mercado, transparente y con un margen del 1,2 %."""
    i = abre('cabeza')
    x0, y0, x1, y1 = i.getbbox()
    m = int(i.width * 0.012)
    i = i.crop((max(0, x0 - m), max(0, y0 - m), min(i.width, x1 + m), min(i.height, y1 + m)))
    for ancho, nombre in ((1400, 'panal-mercado'), (700, 'panal-mercado-700')):
        guarda(i.resize((ancho, round(i.height * ancho / i.width)), Image.LANCZOS), nombre, 82 if ancho < 1000 else 78)


def sobre_el_pie(nombre):
    i = abre(nombre)
    f = Image.new('RGBA', i.size, FONDO_DEL_PIE)
    f.alpha_composite(i)
    return f.convert('RGB')


def cierre():
    """El final de la portada, ya sobre el color del pie."""
    f = sobre_el_pie('cierre')
    for ancho, nombre in ((2400, 'panal-ancho'), (1200, 'panal-ancho-1200')):
        guarda(f.resize((ancho, round(f.height * ancho / f.width)), Image.LANCZOS), nombre, 76)


def navidad():
    """El cartel ancho y, para el teléfono, su centro: de árbol a árbol, los cuatro enteros."""
    f = sobre_el_pie('navidad')
    guarda(f, 'navidad', 78, EVENTOS)
    guarda(f.crop((333, 0, 2070, 772)).resize((1260, 560), Image.LANCZOS), 'navidad-movil', 78, EVENTOS)


ESCENAS = {'cabeza': cabeza, 'cierre': cierre, 'navidad': navidad}

if __name__ == '__main__':
    hechas = sorted(n[6:-4] for n in os.listdir(RENDER) if n.startswith('final-') and n.endswith('.png'))
    if os.environ.get('EDICION') == 'app':
        os.makedirs(APP, exist_ok=True)
        # La abeja se compone con todas sus posiciones, se pida la que se pida.
        nombres = dict.fromkeys('abeja' if n.startswith('abeja') else n for n in sys.argv[1:] or hechas)
        for n in nombres:
            {'abeja': abeja, 'bienvenida': bienvenida}.get(n, lambda: pieza_de_la_app(n))()
    else:
        for n in sys.argv[1:] or hechas:
            ESCENAS.get(n, lambda: pieza(n))()
