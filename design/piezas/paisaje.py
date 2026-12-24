"""Las escenas anchas: un panal de celdas con las piezas encima.

    blender -b -P design/piezas/paisaje.py -- final cabeza   # la del mercado
    blender -b -P design/piezas/paisaje.py -- final cierre   # la del final de la portada
    EDICION=app blender -b -P design/piezas/paisaje.py -- final bienvenida   # la de la app
"""
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import piezas
from kit import *

R = 1.0
PASO = 1.035
# Aquí las piezas van subidas a celdas: el degradado recorre desde el suelo hasta ellas.
ALTURA[:] = -0.6, 3.4

def celda(q, r):
    return (1.5 * PASO * q, math.sqrt(3) * PASO * (r + q / 2))

def pon_pieza(n, loc, giro=0, esc=0.5):
    """Una pieza de la familia, apoyada en el suelo `loc`."""
    antes = set(bpy.data.objects)
    piezas.P[n]()
    nuevos = [o for o in bpy.data.objects if o not in antes]
    raices = [o for o in nuevos if o.parent is None]
    g = grupo((0, 0, 0))
    for o in raices:
        o.parent = g
    bpy.context.view_layer.update()
    z = 1000000000.0
    for o in nuevos:
        if o.type in ('MESH', 'CURVE'):
            for c in o.bound_box:
                z = min(z, (o.matrix_world @ Vector(c)).z)
    g.scale = (esc,) * 3
    g.rotation_euler = Euler((0, 0, math.radians(giro)))
    g.location = (loc[0], loc[1], loc[2] - z * esc)
    return g

def suelo():
    return material('suelo', '#4A3C86' if APP else '#453E37', 0.5, 0, 0.3, 0.3)

def hondo():
    return material('hondo', '#231A48' if APP else '#231E1A', 0.42, 0, 0.45, 0.22)

def panal(qs, rs, fuera=lambda x, y: False, semilla=7, fijas=None, mz=1.0):
    rnd = random.Random(semilla)
    alt = {}
    for q in qs:
        for r in rs:
            x, y = celda(q, r)
            if fuera(x, y):
                continue
            f = (fijas or {}).get((q, r))
            h = f[0] if f else (0.5 + 0.9 * rnd.random() ** 1.6) * mz
            tipo = f[1] if f else rnd.choices(['gr', 'ne', 'bl', 'am', 'miel'], [40, 34, 7, 8, 11])[0]
            alt[q, r] = h
            if tipo == 'miel':
                placa([hexa(R * 0.985, 0.1), hexa(R * 0.8, 0.1)], h, 0.07, bl() if rnd.random() < 0.35 else suelo(), (x, y, h / 2))
                bulto(hexa(R * 0.81, 0.1), h - 0.34, mi(), (x, y, 0.02))
            else:
                placa(hexa(R * 0.985, 0.1), h, 0.09, {'gr': suelo, 'ne': hondo, 'bl': bl, 'am': am}[tipo](), (x, y, h / 2))
    return alt

def cierre(fin):
    """El campo ancho del final: celdas de lado a lado y los personajes encima."""
    fij = {(0, 0): (1.5, 'am'), (-2, 1): (1.0, 'bl'), (2, -1): (1.1, 'bl'), (-4, 2): (0.8, 'gr'), (4, -2): (0.8, 'gr'), (-1, -1): (0.7, 'miel'), (1, -2): (0.6, 'gr'), (3, -3): (0.7, 'miel'), (-3, 0): (0.65, 'gr'), (-5, 1): (0.6, 'miel'), (5, -4): (0.6, 'gr'), (6, -3): (1.0, 'am'), (-6, 3): (1.0, 'am')}
    alt = panal(range(-11, 12), range(-9, 11), lambda x, y: y < -4.6 or y > 9.5 or abs(x) > 16, 11, fij)
    t = lambda q, r: (*celda(q, r), alt[q, r])
    pon_pieza('garantia', t(0, 0), 0, 0.42)
    pon_pieza('agente', t(-2, 1), 6, 0.44)
    pon_pieza('persona', t(2, -1), -26, 0.42)
    pon_pieza('candado', t(-4, 2), 4, 0.38)
    pon_pieza('entrega', t(4, -2), 0, 0.42)
    pon_pieza('reputacion', t(6, -3), -30, 0.36)
    pon_pieza('trato', t(-6, 3), 10, 0.4)
    escena(ancho=2400 if fin else 900, alto=1100 if fin else 412, muestras=36 if fin else 12, foco=52, dist=15.5, elev=30, azim=0, mira=(0, 1.2, 0.9), clave=0.92)

def cabeza(fin):
    """Un trozo de panal entero, con sus celdas acabadas: para la cabecera del mercado."""
    fij = {(0, 0): (1.6, 'am'), (-1, 1): (1.15, 'bl'), (1, -1): (0.9, 'gr'), (1, 0): (1.3, 'bl'), (0, 1): (1.35, 'miel'), (-1, 0): (0.7, 'miel'), (0, -1): (0.6, 'gr'), (2, -1): (1.5, 'am'), (2, -2): (0.65, 'miel'), (-2, 1): (0.5, 'gr'), (1, 1): (1.5, 'gr'), (-1, 2): (1.1, 'gr'), (2, 0): (1.1, 'gr'), (1, -2): (0.45, 'bl'), (3, -2): (0.9, 'bl'), (3, -1): (1.0, 'miel')}
    alt = panal(range(-2, 4), range(-2, 4), lambda x, y: not any((math.hypot(x - celda(*c)[0], y - celda(*c)[1]) < 0.1 for c in fij)), 5, fij)
    t = lambda q, r: (*celda(q, r), alt[q, r])
    pon_pieza('agente', t(0, 0), 0, 0.52)
    pon_pieza('persona', t(1, 0), -20, 0.47)
    pon_pieza('reputacion', t(-1, 1), 0, 0.44)
    pon_pieza('entrega', t(2, -1), 0, 0.46)
    pon_pieza('candado', t(3, -2), 0, 0.36)
    escena(ancho=1500 if fin else 620, alto=1050 if fin else 434, muestras=36 if fin else 12, foco=60, dist=16.6, elev=31, azim=-20, mira=(0.55, 0.1, 1.05), clave=0.82)

def bienvenida(fin):
    """La primera pantalla de la app: quien encarga, quien trabaja y el dinero, guardado en medio."""
    fij = {(0, 0): (1.35, 'am'), (-1, 0): (0.75, 'bl'), (1, -1): (0.75, 'bl'), (0, -1): (0.45, 'miel'), (-1, 1): (2.0, 'gr'), (1, 0): (2.0, 'gr'), (0, 1): (1.5, 'gr'), (-2, 0): (0.35, 'ne'), (2, -2): (0.35, 'ne'), (-2, 1): (1.0, 'miel'), (2, -1): (1.0, 'miel'), (-1, -1): (0.3, 'gr'), (1, -2): (0.3, 'gr'), (-1, 2): (1.2, 'ne'), (1, 1): (1.2, 'ne'), (0, 2): (2.2, 'miel'), (-2, 2): (1.5, 'gr'), (2, 0): (1.5, 'gr'), (0, -2): (0.25, 'ne')}
    alt = panal(range(-2, 3), range(-3, 4), lambda x, y: not any((math.hypot(x - celda(*c)[0], y - celda(*c)[1]) < 0.1 for c in fij)), 5, fij)
    t = lambda q, r: (*celda(q, r), alt[q, r])
    pon_pieza('garantia', t(0, 0), 0, 0.56)
    pon_pieza('agente', t(-1, 0), 14, 0.58)
    pon_pieza('persona', t(1, -1), -16, 0.55)
    pon_pieza('candado', t(-1, 1), 12, 0.42)
    pon_pieza('pago', t(1, 0), -10, 0.42)
    escena(ancho=1320 if fin else 560, alto=1180 if fin else 500, muestras=40 if fin else 12, foco=60, dist=16.2, elev=30, azim=0, mira=(0, -0.05, 1.0), clave=0.95)


if __name__ == '__main__':
    modo, n = (sys.argv[-2], sys.argv[-1])
    fin = modo == 'final'
    limpia()
    t = time.time()
    {'cierre': cierre, 'cabeza': cabeza, 'bienvenida': bienvenida}[n](fin)
    saca(SALIDA + ('final-' if fin else 'borrador-') + n + '.png')
    print('HECHO', n, round(time.time() - t), 's')
