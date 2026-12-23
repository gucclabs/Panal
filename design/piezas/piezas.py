"""Las piezas sueltas: una función por dibujo.

    blender -b -P design/piezas/piezas.py -- borrador trato,pago
    blender -b -P design/piezas/piezas.py -- final todas

El nombre de la función es el nombre del archivo, y el que usa la web en
`src/components/piezas/Pieza.tsx`.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

P = {}

def pieza(f):
    P[f.__name__] = f
    return f
X90 = (90, 0, 0)
LETRA = os.path.join(RAIZ, 'bot', 'assets', 'fuentes', 'SpaceGrotesk-Bold.ttf')

def moneda_en(g, loc, rot=(0, 0, 0), r=0.62, marca=None):
    m = grupo(loc, rot, g)
    placa(hexa(r, 0.1), 0.24, 0.07, am(), padre=m)
    placa([hexa(r * 0.74, 0.1), hexa(r * 0.6, 0.1)], 0.3, 0.02, marca or bl(), padre=m)
    return m

def visto(padre, loc, esc=1.0, mat=None, g=0.13, rot=(0, 0, 0), alto=0.16):
    return placa(trazo([(-0.42, 0.02), (-0.1, -0.3), (0.46, 0.34)], g), alto, 0.05, mat or bl(), loc, rot, padre, esc)

def lineas(padre, x0, ys, anchos, mat, z, g=0.055):
    for y, w in zip(ys, anchos):
        placa(recta(w, g * 2, g), 0.05, 0.015, mat, (x0 + w / 2, y, z), padre=padre)

@pieza
def garantia():
    g = grupo((0, 0, -0.25), (0, 0, 8))
    placa([hexa(1.8, 0.1), hexa(1.46, 0.1)], 1.2, 0.09, bl(), padre=g)
    placa(hexa(1.62, 0.1), 0.2, 0.05, bl(), (0, 0, -0.5), padre=g)
    bulto(hexa(1.47, 0.1), 0.66, mi(), (0, 0, -0.4), padre=g)
    moneda_en(g, (0.1, -0.05, 1.35), (26, -14, 10), 0.78)
    return dict(mira=(0, 0, 0.12))

@pieza
def agente():
    g = grupo((0, 0, -0.2), (0, 0, 16))
    f = grupo((0, 0, 0), X90, g)
    placa(hexa(1.5, 0.2), 1.5, 0.2, bl(), padre=f)
    placa(hexa(1.12, 0.2), 0.3, 0.06, ne(), (0, 0, 0.7), padre=f)
    for x in (-0.4, 0.4):
        placa(recta(0.26, 0.52, 0.13), 0.1, 0.04, luz(), (x, 0.06, 0.88), padre=f)
    tubo([(0, 1.2, 0), (0, 1.66, 0)], 0.07, gr(), padre=f)
    esfera(0.21, am(), (0, 1.82, 0), f)
    for x in (-1, 1):
        placa(hexa(0.46, 0.2), 0.36, 0.1, am(), (x * 1.58, 0, 0), (0, 90, 0), f)
    return dict(elev=14, mira=(0, 0, 0.12))

@pieza
def persona():
    g = grupo((0, 0, -0.35), (0, 0, 16))
    f = grupo((0, 0, 0), X90, g)
    cuerpo = redondea([(1.72, -1.15), (1.72, -0.25), (0.98, 0.6), (-0.98, 0.6), (-1.72, -0.25), (-1.72, -1.15)], 0.42)
    placa(cuerpo, 1.25, 0.3, am(), padre=f)
    placa(redondea([(0.42, 0.66), (0, -0.02), (-0.42, 0.66)], 0.07), 1.3, 0.06, bl(), (0, -0.03, 0), padre=f)
    placa(recta(0.62, 0.5, 0.2), 0.7, 0.12, bl(), (0, 0.72, 0), padre=f)
    esfera(0.8, bl(), (0, 1.5, 0.06), f)
    esfera(0.83, gr(), (0, 1.62, -0.13), f, (1.02, 1.0, 1.0))
    placa(hexa(0.26, 0.15), 0.12, 0.04, ne(), (0.98, -0.5, 0.64), padre=f)
    return dict(elev=12, mira=(0, 0, 0.12), dist=11)

@pieza
def entrega():
    g = grupo((0, 0, -0.55), (0, 0, 10))
    placa([hexa(1.75, 0.1), hexa(1.44, 0.1)], 1.15, 0.09, am(), padre=g)
    placa(hexa(1.6, 0.1), 0.2, 0.05, am(), (0, 0, -0.47), padre=g)
    a = grupo((-0.42, 0.42, 1.05), (80, 8, 6), g)
    placa(recta(1.5, 1.95, 0.16), 0.13, 0.05, bl(), padre=a)
    lineas(a, -0.5, (0.55, 0.27, -0.01), (0.9, 1.0, 0.62), gr(), 0.08)
    b = grupo((0.52, 0.02, 0.8), (78, -9, -8), g)
    placa(recta(1.45, 1.7, 0.16), 0.13, 0.05, gr(), padre=b)
    placa(redondea([(-0.24, -0.3), (0.34, 0), (-0.24, 0.3)], 0.07), 0.1, 0.03, am(), (0, 0.22, 0.09), padre=b)
    c = grupo((-0.22, -0.48, 0.5), (76, 4, 4), g)
    placa(recta(1.3, 1.5, 0.16), 0.13, 0.05, bl(), padre=c)
    for sx in (-1, 1):
        placa(trazo([(sx * 0.16, 0.28), (sx * 0.42, 0.02), (sx * 0.16, -0.24)], 0.06), 0.06, 0.015, ne(), (0, 0.28, 0.09), padre=c)
    return dict(mira=(0, 0, 0.3))

@pieza
def revision():
    g = grupo((0, 0, 0.05), (58, 0, 14))
    d = grupo((-0.28, 0.1, 0), (0, 0, 8), g)
    placa(recta(2.35, 3.0, 0.2), 0.16, 0.06, bl(), padre=d)
    lineas(d, -0.82, (1.0, 0.66, 0.32, -0.02), (1.1, 1.62, 1.4, 0.8), gr(), 0.1, 0.065)
    placa(hexa(0.34, 0.15), 0.14, 0.04, am(), (-0.62, -0.86, 0.12), padre=d)
    visto(d, (-0.62, -0.86, 0.2), 0.36, ne(), 0.15)
    l = grupo((0.62, -0.42, 0.62), (-10, 10, -34), g)
    placa([hexa(0.98, 0.14), hexa(0.74, 0.14)], 0.3, 0.1, am(), padre=l)
    placa(hexa(0.75, 0.14), 0.06, 0.02, material('vidrio', '#FFFFFF', 0.02, 0, 0.4, trans=1.0, ior=1.12), padre=l)
    tubo([(0, -1.0, 0), (0, -1.95, 0)], 0.19, bl(), padre=l)
    return dict(elev=22, mira=(0.05, 0, 0))

@pieza
def pago():
    g = grupo((0, 0, -0.75), (0, 0, 10))
    for k, (x, y, r) in enumerate(((0, 0, 0), (0.1, -0.06, 14), (-0.06, 0.05, -6))):
        placa(hexa(1.55, 0.1), 0.42, 0.12, am() if k != 1 else bl(), (x, y, k * 0.46), (0, 0, r), g)
    m = grupo((0.02, 0, 1.06), (0, 0, -6), g)
    placa([hexa(1.18, 0.1), hexa(1.0, 0.1)], 0.1, 0.03, bl(), (0, 0, 0.12), padre=m)
    c = grupo((0.35, -0.25, 2.0), (66, 0, 4), g)
    placa(hexa(0.86, 0.16), 0.34, 0.12, bl(), padre=c)
    visto(c, (-0.02, 0, 0.2), 0.95, ne(), 0.13)
    return dict(mira=(0, 0, 0.22))

@pieza
def tablon():
    g = grupo((0, 0, 0), (74, 0, 18))
    placa(recta(3.7, 2.9, 0.28), 0.26, 0.1, gr(), padre=g)
    placa([recta(3.7, 2.9, 0.28), recta(3.36, 2.56, 0.2)], 0.42, 0.08, bl(), padre=g)
    a = grupo((-0.86, 0.34, 0.2), (0, 0, 5), g)
    placa(recta(1.3, 1.45, 0.12), 0.09, 0.03, bl(), padre=a)
    lineas(a, -0.42, (0.18, -0.06, -0.3), (0.8, 0.84, 0.5), gr(), 0.06, 0.045)
    placa(hexa(0.15, 0.1), 0.2, 0.05, am(), (0, 0.54, 0.1), padre=a)
    b = grupo((0.72, 0.1, 0.2), (0, 0, -4), g)
    placa(recta(1.35, 1.75, 0.12), 0.09, 0.03, am(), padre=b)
    lineas(b, -0.44, (0.3, 0.04, -0.22), (0.84, 0.88, 0.56), ne(), 0.06, 0.05)
    placa(hexa(0.15, 0.1), 0.2, 0.05, bl(), (0, 0.68, 0.1), padre=b)
    c = grupo((-0.8, -0.84, 0.2), (0, 0, -3), g)
    placa(recta(1.2, 0.55, 0.1), 0.09, 0.03, am(), padre=c)
    visto(c, (0, 0, 0.07), 0.42, ne(), 0.14, alto=0.08)
    return dict(elev=16)

@pieza
def trato():
    a = grupo((-0.66, 0, 0.1), (62, 0, -18))
    b = grupo((0.66, 0.05, -0.1), (62, 0, -18))
    h = hexa(1.3, 0.2)
    tubo(h, 0.25, bl(), True, padre=a)
    tubo(h, 0.25, am(), True, padre=b, rot=(28, 38, 0))
    return dict()

@pieza
def disputa():
    g = grupo((0, 0, -0.1), (0, 0, 12))
    placa(hexa(1.05, 0.12), 0.34, 0.12, gr(), (0, 0, -1.75), padre=g)
    tubo([(0, 0, -1.6), (0, 0, 1.45)], 0.13, bl(), padre=g)
    placa(hexa(0.36, 0.14), 0.4, 0.1, am(), (0, 0, 1.45), X90, g)
    v = grupo((0, 0, 1.45), (0, 9, 0), g)
    tubo([(-1.72, 0, 0), (1.72, 0, 0)], 0.1, bl(), padre=v)
    for x, dz in ((-1.72, 0.27), (1.72, -0.27)):
        for a in (0, 120, 240):
            tubo([(x, 0, 1.45 + dz), (x + 0.62 * math.cos(math.radians(a + 30)), 0.62 * math.sin(math.radians(a + 30)), 0.1 + dz)], 0.03, bl(), padre=g)
        placa(hexa(0.86, 0.12), 0.2, 0.07, am(), (x, 0, 0.02 + dz), padre=g)
    moneda_en(g, (1.72, 0, -0.02), (0, 0, 10), 0.5, ne())
    d = grupo((-1.72, 0, 0.72), (74, 0, 0), g)
    placa(recta(0.72, 0.86, 0.1), 0.1, 0.03, bl(), padre=d)
    lineas(d, -0.22, (0.18, 0, -0.18), (0.42, 0.44, 0.28), gr(), 0.06, 0.035)
    return dict(elev=16, mira=(0, 0, -0.12), dist=10.6)

@pieza
def candado():
    g = grupo((0, 0, -0.45), (0, 0, 16))
    f = grupo((0, 0, 0), X90, g)
    placa(hexa(1.5, 0.16), 1.0, 0.2, am(), padre=f)
    arco = [(-0.72, 1.0, 0), (-0.72, 1.75, 0)] + [(-0.72 * math.cos(math.pi * k / 18), 1.75 + 0.72 * math.sin(math.pi * k / 18), 0) for k in range(1, 18)] + [(0.72, 1.75, 0), (0.72, 1.0, 0)]
    tubo(arco, 0.21, bl(), padre=f)
    placa(hexa(0.4, 0.16), 0.2, 0.05, ne(), (0, 0.12, 0.46), padre=f)
    placa(recta(0.24, 0.62, 0.1), 0.2, 0.05, ne(), (0, -0.32, 0.46), padre=f)
    return dict(elev=14, mira=(0, 0, 0.1), dist=11.2)

@pieza
def moneda():
    g = grupo((0, 0, 0), (0, 0, 24))
    f = grupo((0, 0, 0), X90, g)
    placa(hexa(1.95, 0.1), 0.62, 0.18, ne(), padre=f)
    placa([hexa(1.6, 0.1), hexa(1.32, 0.1)], 0.2, 0.05, bl(), (0, 0, 0.3), padre=f)
    placa(hexa(0.68, 0.1), 0.3, 0.1, am(), (0.1, -0.08, 0.34), padre=f)
    return dict(elev=12)

@pieza
def chat():
    g = grupo((0, 0, 0), (74, 0, 16))
    globo = lambda w, h, sx: redondea([(w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2), (-w / 2, -h / 2), (sx * w * 0.42 if sx < 0 else sx * w * 0.1, -h / 2), (sx * w * 0.4, -h / 2 - 0.55), (sx * w * 0.1 if sx < 0 else sx * w * 0.42, -h / 2)][::1], 0.16)
    a = grupo((0.52, 0.72, -0.55), (0, 0, 0), g)
    placa(redondea([(1.35, -0.8), (1.35, 0.8), (-1.35, 0.8), (-1.35, -0.8)], 0.5), 0.5, 0.16, am(), padre=a)
    lineas(a, -0.75, (0.22, -0.18), (1.5, 0.95), bl(), 0.27, 0.09)
    b = grupo((-0.42, -0.45, 0.35), (0, 0, 0), g)
    placa(redondea([(1.5, -0.85), (1.5, 0.85), (-1.5, 0.85), (-1.5, -1.62), (-0.62, -0.85)], 0.5), 0.5, 0.16, bl(), padre=b)
    for x in (-0.62, 0, 0.62):
        placa(hexa(0.21, 0.2), 0.14, 0.05, gr(), (x, 0.02, 0.28), padre=b)
    return dict(elev=16)

@pieza
def archivo():
    g = grupo((0, 0, 0), (0, 0, 20))
    f = grupo((0, 0, 0), X90, g)
    placa(hexa(1.9, 0.12), 1.6, 0.16, bl(), padre=f)
    placa(hexa(1.5, 0.12), 0.3, 0.1, gr(), (0, 0, 0.78), padre=f)
    placa([hexa(0.78, 0.16), hexa(0.6, 0.16)], 0.16, 0.05, am(), (0, 0, 1.16), padre=f)
    placa(hexa(0.26, 0.16), 0.5, 0.06, am(), (0, 0, 1.0), padre=f)
    for a in (0, 60, 120):
        tubo([(0.68 * math.cos(math.radians(a)), 0.68 * math.sin(math.radians(a)), 1.16), (-0.68 * math.cos(math.radians(a)), -0.68 * math.sin(math.radians(a)), 1.16)], 0.055, am(), padre=f)
    return dict(elev=12)

@pieza
def regalo():
    g = grupo((0, 0, -0.55), (0, 0, 10))
    placa(hexa(1.55, 0.1), 1.7, 0.12, bl(), (0, 0, -0.1), padre=g)
    placa(hexa(1.72, 0.1), 0.5, 0.12, gr(), (0, 0, 0.92), padre=g)
    for a in (0, 90):
        placa(recta(3.02 if a == 0 else 2.72, 0.42, 0.02), 0.56, 0.03, am(), (0, 0, 0.92), (0, 0, a + 30), g)
    for a in (30, 120, 210, 300):
        placa(recta(0.4, 1.62, 0.02), 0.1, 0.02, am(), (1.36 * math.cos(math.radians(a)), 1.36 * math.sin(math.radians(a)), -0.1), (90, 0, a + 90), g)
    for sx in (-1, 1):
        lazo = [(sx * (0.1 + 0.95 * math.sin(math.pi * k / 20)), 0, 0.5 * math.sin(2 * math.pi * k / 20) * 0.9 + 0.32) for k in range(21)]
        tubo(lazo, 0.15, am(), padre=g, loc=(0, 0, 1.25), rot=(0, 0, 24))
    placa(hexa(0.28, 0.16), 0.34, 0.1, am(), (0, 0, 1.52), (90, 0, 20), g)
    return dict(mira=(0, 0, 0.2), dist=11)

@pieza
def envivo():
    g = grupo((0, 0, -0.35), (0, 0, 8))
    placa(hexa(0.62, 0.12), 1.5, 0.14, am(), (0, 0, 0.4), padre=g)
    for r, z, m in ((1.12, 0.1, bl()), (1.62, -0.15, gr()), (2.12, -0.4, bl())):
        placa([hexa(r, 0.1), hexa(r - 0.2, 0.1)], 0.3, 0.08, m, (0, 0, z), padre=g)
    esfera(0.26, luz(), (0, 0, 1.55), g)
    return dict(elev=30, dist=11)

@pieza
def protocolo():
    g = grupo((0, 0, 0), (0, 0, 10))
    for z, m in ((-1.35, gr()), (-0.45, bl()), (0.45, gr()), (1.35, am())):
        placa(hexa(1.7, 0.1), 0.34, 0.11, m, (0, 0, z), padre=g)
    for a in range(0, 360, 60):
        tubo([(1.25 * math.cos(math.radians(a)), 1.25 * math.sin(math.radians(a)), -1.3), (1.25 * math.cos(math.radians(a)), 1.25 * math.sin(math.radians(a)), 1.3)], 0.06, bl(), padre=g)
    placa([hexa(1.05, 0.1), hexa(0.85, 0.1)], 0.1, 0.03, bl(), (0, 0, 1.52), padre=g)
    placa(hexa(0.42, 0.1), 0.14, 0.04, ne(), (0.05, -0.04, 1.54), padre=g)
    return dict(elev=24, dist=11.4)

@pieza
def mercado():
    g = grupo((0, 0, -0.45), (0, 0, 6))
    R = 0.98
    pos = [(0, 0)] + [(R * 1.02 * math.sqrt(3) * math.cos(math.radians(30 + 60 * k)) / 1.0, R * 1.02 * math.sqrt(3) * math.sin(math.radians(30 + 60 * k))) for k in range(6)]
    alt = (1.7, 0.85, 1.25, 0.7, 1.05, 0.8, 1.3)
    mat = (am(), gr(), bl(), gr(), bl(), gr(), bl())
    for k, ((x, y), h) in enumerate(zip(pos, alt)):
        placa(hexa(R * 0.97, 0.1), h, 0.1, mat[k], (x, y, h / 2 - 0.6), padre=g)
    tp = lambda k: (pos[k][0], pos[k][1], alt[k] - 0.56)
    placa([hexa(0.62, 0.1), hexa(0.48, 0.1)], 0.1, 0.03, bl(), tp(0), padre=g)
    placa(hexa(0.24, 0.1), 0.12, 0.03, ne(), tp(0), padre=g)
    visto(g, tp(4), 0.8, ne(), 0.12, alto=0.1)
    lineas(g, tp(6)[0] - 0.36, (tp(6)[1] + 0.22, tp(6)[1], tp(6)[1] - 0.22), (0.72, 0.72, 0.42), ne(), tp(6)[2], 0.05)
    for sx in (-1, 1):
        placa(trazo([(sx * 0.16, 0.26), (sx * 0.4, 0), (sx * 0.16, -0.26)], 0.06), 0.1, 0.02, ne(), tp(2), padre=g)
    placa(redondea([(-0.2, -0.28), (0.32, 0), (-0.2, 0.28)], 0.06), 0.1, 0.02, am(), tp(1), padre=g)
    placa(estrella(0.36, 0.16), 0.1, 0.02, am(), tp(3), padre=g)
    placa([hexa(0.34, 0.1), hexa(0.2, 0.1)], 0.1, 0.02, am(), tp(5), padre=g)
    return dict(elev=38, dist=12.6, mira=(0, 0, -0.05))

def estrella(R, r, red=0.03):
    return redondea([((R if k % 2 == 0 else r) * math.sin(math.pi * k / 5), (R if k % 2 == 0 else r) * math.cos(math.pi * k / 5)) for k in range(10)], red)

@pieza
def reputacion():
    g = grupo((0, 0, 0.15), (0, 0, 18))
    f = grupo((0, 0, 0), X90, g)
    for sx in (-1, 1):
        placa(redondea([(sx * 0.15, -0.6), (sx * 0.95, -0.95), (sx * 1.25, -2.3), (sx * 0.82, -2.02), (sx * 0.5, -2.42)], 0.05), 0.16, 0.05, bl(), (0, 0, -0.2), padre=f)
    placa(hexa(1.62, 0.14), 0.62, 0.2, am(), padre=f)
    placa([hexa(1.32, 0.14), hexa(1.18, 0.14)], 0.1, 0.03, bl(), (0, 0, 0.32), padre=f)
    placa(estrella(0.86, 0.4, 0.07), 0.3, 0.09, bl(), (0, 0, 0.36), padre=f)
    return dict(elev=12, mira=(0, 0, -0.25), dist=11.2)

@pieza
def red():
    g = grupo((0, 0, -0.25), (0, 0, 10))
    placa(hexa(1.0, 0.12), 0.9, 0.14, am(), (0, 0, 0.1), padre=g)
    placa([hexa(0.64, 0.1), hexa(0.5, 0.1)], 0.1, 0.03, bl(), (0, 0, 0.58), padre=g)
    for a, m, h in ((-20, bl(), 0.55), (100, bl(), 0.8), (220, bl(), 0.65)):
        x, y = (1.95 * math.cos(math.radians(a)), 1.95 * math.sin(math.radians(a)))
        tubo([(0, 0, 0), (x, y, 0)], 0.11, gr(), padre=g)
        placa(hexa(0.62, 0.14), h, 0.1, m, (x, y, h / 2 - 0.3), padre=g)
        placa(hexa(0.2, 0.14), 0.1, 0.02, ne(), (x, y, h - 0.28), padre=g)
    return dict(elev=36, dist=11.4)

@pieza
def wallet():
    g = grupo((0, 0, 0), (76, 0, 18))
    placa(recta(3.3, 2.35, 0.42), 0.82, 0.2, am(), padre=g)
    placa(recta(3.02, 0.5, 0.2), 0.66, 0.16, bl(), (0.02, 1.18, 0), padre=g)
    placa(recta(2.5, 0.5, 0.2), 0.5, 0.14, gr(), (0.1, 1.42, 0), padre=g)
    placa(recta(1.35, 0.92, 0.3), 0.3, 0.1, ne(), (1.12, -0.04, 0.42), padre=g)
    placa(hexa(0.25, 0.14), 0.2, 0.06, am(), (0.86, -0.04, 0.58), padre=g)
    placa(recta(2.7, 0.05, 0.02), 0.05, 0.01, bl(), (-0.05, 0.92, 0.4), padre=g)
    return dict(elev=16, mira=(0, 0, 0.1))

@pieza
def panel():
    g = grupo((0, 0, 0), (74, 0, 18))
    placa(recta(3.9, 2.9, 0.32), 0.24, 0.1, gr(), padre=g)
    placa(recta(1.62, 1.1, 0.18), 0.2, 0.07, am(), (-0.98, 0.66, 0.2), padre=g)
    placa([hexa(0.36, 0.12), hexa(0.25, 0.12)], 0.1, 0.03, ne(), (-0.98, 0.66, 0.32), padre=g)
    placa(recta(1.62, 1.1, 0.18), 0.2, 0.07, bl(), (0.9, 0.66, 0.2), padre=g)
    visto(g, (0.9, 0.68, 0.32), 0.62, ne(), 0.14, alto=0.1)
    placa(recta(3.5, 1.2, 0.18), 0.2, 0.07, bl(), (-0.04, -0.66, 0.2), padre=g)
    for k, h in enumerate((0.3, 0.5, 0.4, 0.66, 0.54, 0.84)):
        placa(recta(0.3, h, 0.07), 0.34, 0.06, am() if k == 5 else ne(), (-1.38 + k * 0.53, -1.08 + h / 2, 0.38), padre=g)
    return dict(elev=16)

@pieza
def telefono():
    g = grupo((0, 0, 0), (0, 0, 8))
    f = grupo((0, 0, 0), (90, 0, 0), g)
    placa(recta(2.05, 3.9, 0.36), 0.36, 0.13, bl(), padre=f)
    placa(recta(1.82, 3.66, 0.27), 0.1, 0.03, ne(), (0, 0, 0.16), padre=f)
    placa(recta(0.5, 0.1, 0.05), 0.06, 0.02, gr(), (0, 1.62, 0.21), padre=f)
    placa([hexa(0.62, 0.1), hexa(0.48, 0.1)], 0.1, 0.03, bl(), (0, 0.62, 0.24), padre=f)
    placa(hexa(0.24, 0.1), 0.14, 0.04, am(), (0.02, 0.6, 0.26), padre=f)
    for y, w in ((-0.32, 1.2), (-0.58, 0.8)):
        placa(recta(w, 0.13, 0.06), 0.05, 0.015, gr(), (0, y, 0.22), padre=f)
    placa(recta(1.34, 0.42, 0.2), 0.12, 0.05, am(), (0, -1.26, 0.25), padre=f)
    return dict(elev=10, dist=11)

@pieza
def camino():
    g = grupo((0, 0, -0.55), (0, 0, 12))
    pos = [(-1.75, -0.85), (-0.75, 0.15), (0.62, 0.1), (1.5, 1.15)]
    pos = [(-1.62, -0.95), (-0.62, -0.05), (0.62, -0.35), (1.5, 0.72)]
    for k, ((x, y), h) in enumerate(zip(pos, (0.5, 1.0, 1.55, 2.15))):
        placa(hexa(0.86, 0.1), h, 0.1, (bl(), gr(), bl(), am())[k], (x, y, h / 2 - 0.5), padre=g)
    x, y = pos[3]
    z = 1.65
    tubo([(x - 0.1, y, z), (x - 0.1, y, z + 1.5)], 0.06, bl(), padre=g)
    placa(redondea([(0, 0), (0.95, 0.32), (0, 0.66)], 0.05), 0.1, 0.03, te(), (x - 0.06, y, z + 0.84), X90, g)
    for k in (0, 1, 2):
        visto(g, (pos[k][0], pos[k][1], (0.5, 1.0, 1.55)[k] - 0.46), 0.62, ne() if k != 1 else am(), 0.13, alto=0.1)
    return dict(elev=28, dist=14, mira=(0, 0, 0.72))

@pieza
def escudo():
    g = grupo((0, 0, 0.05), (0, 0, 20))
    f = grupo((0, 0, 0), X90, g)
    c = lambda k: redondea([(1.5 * k, 1.15 * k), (0, 1.75 * k), (-1.5 * k, 1.15 * k), (-1.5 * k, -0.35 * k), (0, -1.9 * k), (1.5 * k, -0.35 * k)][::1], 0.3 * k)
    placa(c(1.0), 0.6, 0.2, bl(), padre=f)
    placa(c(0.78), 0.3, 0.09, am(), (0, 0.02, 0.22), padre=f)
    visto(f, (-0.02, 0.02, 0.4), 1.25, bl(), 0.15)
    return dict(elev=12)

@pieza
def dado():

    def uno(loc, rot, m, punto, r=0.78):
        g = grupo(loc, rot)
        bpy.ops.mesh.primitive_cube_add(size=2 * r)
        o = bpy.context.object
        b = o.modifiers.new('b', 'BEVEL')
        b.width = 0.2
        b.segments = 8
        bpy.ops.object.shade_smooth()
        o.data.materials.append(m)
        o.parent = g
        e = r * 0.5
        for cara, puntos in ((X90, [(0, 0)]), ((0, 0, 0), [(-e, -e), (0, 0), (e, e)]), ((90, 0, -90), [(-e, -e), (e, e), (-e, e), (e, -e), (0, 0)])):
            f = grupo((0, 0, 0), cara, g)
            for x, y in puntos:
                placa(hexa(0.17, 0.2), 0.1, 0.03, punto, (x, y, r + 0.005), padre=f)
    uno((-0.72, 0.15, -0.25), (0, 0, 34), am(), ne(), 0.92)
    uno((1.05, -0.55, -0.45), (0, 0, -22), bl(), ne(), 0.7)
    return dict(elev=26, mira=(0, 0, -0.1), dist=10.4)

def _medalla(n, cuerpo, aro, num):
    g = grupo((0, 0, 0.1), (0, 0, 16))
    f = grupo((0, 0, 0), X90, g)
    placa(hexa(1.75, 0.14), 0.66, 0.2, cuerpo, padre=f)
    placa([hexa(1.46, 0.14), hexa(1.3, 0.14)], 0.12, 0.04, aro, (0, 0, 0.34), padre=f)
    cu = bpy.data.curves.new('n', 'FONT')
    cu.body = str(n)
    cu.font = bpy.data.fonts.load(LETRA)
    cu.size = 2.45
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.extrude = 0.1
    cu.bevel_depth = 0.035
    cu.bevel_resolution = 5
    o = bpy.data.objects.new('n', cu)
    o.data.materials.append(num)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    c = [Vector(v) for v in o.bound_box]
    cx = sum((v.x for v in c)) / 8
    cy = sum((v.y for v in c)) / 8
    pon(o, (-cx, -cy, 0.4), (0, 0, 0), f)
    return dict(elev=12, dist=9.4)

@pieza
def medalla1():
    return _medalla(1, am(), bl(), bl())

@pieza
def medalla2():
    return _medalla(2, bl(), am(), ne())

@pieza
def medalla3():
    return _medalla(3, gr(), am(), bl())

@pieza
def plazo():
    g = grupo((0, 0, 0), (0, 0, 14))
    for z in (-1.75, 1.75):
        placa(hexa(1.25, 0.12), 0.34, 0.11, am(), (0, 0, z), padre=g)
    for a in (30, 150, 270):
        tubo([(1.0 * math.cos(math.radians(a)), 1.0 * math.sin(math.radians(a)), -1.6), (1.0 * math.cos(math.radians(a)), 1.0 * math.sin(math.radians(a)), 1.6)], 0.075, bl(), padre=g)

    def giro(perfil, mat, n=72):
        v = []
        c = []
        for r, z in perfil:
            for k in range(n):
                v.append((r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n), z))
        for i in range(len(perfil) - 1):
            for k in range(n):
                j = (k + 1) % n
                c.append((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k))
        me = bpy.data.meshes.new('g')
        me.from_pydata(v, [], c)
        me.update()
        for p in me.polygons:
            p.use_smooth = True
        o = bpy.data.objects.new('g', me)
        o.data.materials.append(mat)
        bpy.context.collection.objects.link(o)
        o.parent = g
    R = lambda z: 0.12 + 0.8 * (abs(z) / 1.55) ** 0.62 if abs(z) < 1.28 else 0.12 + 0.8 * (1.28 / 1.55) ** 0.62 * max(0.0, 1 - ((abs(z) - 1.28) / 0.34) ** 2) ** 0.5 + 0.02
    zs = [-1.58 + 3.16 * k / 60 for k in range(61)]
    giro([(R(z), z) for z in zs], material('cristal', '#FFFFFF', 0.03, 0, 0.6, 0.03, trans=1.0, ior=1.08))
    giro([(0.001, -1.5)] + [(R(z) - 0.07, z) for z in [-1.5 + 0.95 * k / 20 for k in range(21)]] + [(0.3, -0.5), (0.001, -0.42)], mi())
    giro([(0.05, 0.02)] + [(R(z) - 0.07, z) for z in [0.1 + 0.72 * k / 20 for k in range(21)]] + [(0.001, 0.8)], mi())
    tubo([(0, 0, -0.5), (0, 0, 0.1)], 0.05, mi(), padre=g)
    return dict(elev=14)

@pieza
def cancelado():
    g = grupo((0, 0, 0.05), (0, 0, 18))
    f = grupo((0, 0, 0), X90, g)
    placa(hexa(1.75, 0.14), 0.66, 0.2, gr(), padre=f)
    placa([hexa(1.46, 0.14), hexa(1.32, 0.14)], 0.12, 0.04, bl(), (0, 0, 0.34), padre=f)
    for a in (45, -45):
        placa(recta(1.5, 0.34, 0.14), 0.2, 0.07, bl(), (0, 0, 0.4), (0, 0, a), f)
    return dict(elev=12, dist=9.8)

@pieza
def vacio():
    g = grupo((0, 0, -0.35), (0, 0, 8))
    placa([hexa(1.8, 0.1), hexa(1.5, 0.1)], 1.2, 0.09, bl(), padre=g)
    placa(hexa(1.62, 0.1), 0.2, 0.05, bl(), (0, 0, -0.5), padre=g)
    placa([hexa(1.12, 0.1), hexa(0.98, 0.1)], 0.06, 0.02, gr(), (0, 0, -0.38), padre=g)
    f = grupo((0.2, -0.1, 1.25), (70, 0, 12), g)
    placa([hexa(0.62, 0.14), hexa(0.46, 0.14)], 0.2, 0.07, am(), padre=f)
    return dict(mira=(0, 0, 0.12))
if __name__ == '__main__' and 'piezas.py' in ' '.join(sys.argv):
    modo, cuales = (sys.argv[-2], sys.argv[-1].split(','))
    fin = modo == 'final'
    for n in P if cuales == ['todas'] else cuales:
        t = time.time()
        limpia()
        c = P[n]()
        escena(ancho=900 if fin else 420, alto=900 if fin else 420, muestras=30 if fin else 14, **c)
        saca(SALIDA + ('final-' if fin else 'borrador-') + n + '.png')
        print('HECHO', n, round(time.time() - t), 's', flush=True)
