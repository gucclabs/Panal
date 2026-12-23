"""Pasa los PNG de `render/` a los WebP que carga la web.

    python design/piezas/a_webp.py            # todo lo que haya en render/
    python design/piezas/a_webp.py trato pago # solo esas

Solo toma los finales; un borrador nunca llega a la web. Necesita Pillow.
"""
import os
import sys

from PIL import Image

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RENDER = os.environ.get('SALIDA', os.path.join(RAIZ, 'design', 'piezas', 'render'))
WEB = os.path.join(RAIZ, 'public', 'piezas')
EVENTOS = os.path.join(RAIZ, 'src', 'assets', 'eventos')
FONDO_DEL_PIE = '#0D0B09'


def abre(nombre):
    return Image.open(os.path.join(RENDER, f'final-{nombre}.png')).convert('RGBA')


def guarda(imagen, nombre, calidad, carpeta=WEB, **mas):
    ruta = os.path.join(carpeta, f'{nombre}.webp')
    imagen.save(ruta, quality=calidad, method=6, **mas)
    print(f'{nombre}.webp  {imagen.width}x{imagen.height}  {os.path.getsize(ruta) / 1000:.0f} kB')


def pieza(nombre):
    """Recortada al dibujo, centrada en un cuadrado y en tres tamaños."""
    i = abre(nombre)
    # Por debajo de 8 es la sombra que se apaga: no cuenta para el recorte.
    dibujo = i.crop(i.getchannel('A').point(lambda v: 255 if v > 8 else 0).getbbox())
    lado = int(max(dibujo.size) * 1.03)
    q = Image.new('RGBA', (lado, lado), (0, 0, 0, 0))
    q.paste(dibujo, ((lado - dibujo.width) // 2, (lado - dibujo.height) // 2))
    for t in (200, 440, 880):
        guarda(q.resize((t, t), Image.LANCZOS), f'{nombre}-{t}', 82 if t < 880 else 78, alpha_quality=90)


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
    for n in sys.argv[1:] or hechas:
        ESCENAS.get(n, lambda: pieza(n))()
