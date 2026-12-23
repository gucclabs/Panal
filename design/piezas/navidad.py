"""El cartel de Navidad de la página de eventos.

    blender -b -P design/piezas/navidad.py -- final navidad
"""
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from paisaje import R, celda, panal, pon_pieza

def abeto():
    return material('abeto', '#4F6B2C', 0.45, 0, 0.4, 0.2)

def nieve():
    return material('nieve', '#FBF8F2', 0.62, 0, 0.15, 0.4, sub=0.25)

def gorro(f, y, r, z=0.0, lado=10):
    g = grupo((0, y, z), (-90, 0, 0), f)
    t = grupo((0, 0, 0), (0, lado, 0), g)
    pts = [(0, 0), (0.05, 0.55), (0.2, 1.0), (0.52, 1.3), (0.95, 1.32)]
    import bmesh
    bm = bmesh.new()
    N = 48
    K = 26
    anillos = []
    for k in range(K + 1):
        u = k / K
        x = 1.05 * u ** 2.6
        h = 1.55 * math.sin(u * math.pi * 0.56)
        rad = r * (1 - u) ** 0.82 + 0.09
        inc = u ** 1.8 * 1.35
        anillos.append([bm.verts.new((x + rad * math.cos(a) * math.cos(inc), rad * math.sin(a), h - rad * math.cos(a) * math.sin(inc))) for a in (2 * math.pi * i / N for i in range(N))])
    for k in range(K):
        for i in range(N):
            bm.faces.new((anillos[k][i], anillos[k][(i + 1) % N], anillos[k + 1][(i + 1) % N], anillos[k + 1][i]))
    bm.faces.new(anillos[K])
    me = bpy.data.meshes.new('gorro')
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('gorro', me)
    o.data.materials.append(te())
    bpy.context.collection.objects.link(o)
    pon(o, (0, 0, 0), (0, 0, 0), t)
    tubo([(r * 1.03 * math.cos(2 * math.pi * i / 64), r * 1.03 * math.sin(2 * math.pi * i / 64), 0.06) for i in range(64)], 0.19, nieve(), True, padre=t)
    esfera(0.27, nieve(), (1.1, 0, 1.5), t)

def dentro(g):
    return g.children[0].children[0]

def arbol(loc, esc=1.0, giro=0):
    g = grupo(loc, (0, 0, giro), None, esc)
    placa(circ(0.16), 0.5, 0.03, gr(), (0, 0, 0.2), padre=g)
    for r, z in ((0.86, 0.55), (0.68, 0.92), (0.5, 1.26), (0.31, 1.56)):
        placa(hexa(r, 0.16), 0.3, 0.11, abeto(), (0, 0, z), (0, 0, 14 * z), g)
        placa(hexa(r * 0.84, 0.22), 0.1, 0.045, nieve(), (0, 0, z + 0.17), (0, 0, 14 * z), g)
    e = grupo((0, 0, 1.98), (90, 0, 0), g)
    placa(hexa(0.24, 0.14), 0.14, 0.04, am(), padre=e)
    return g

def escena_navidad(fin):
    fij = {(0, 0): (1.35, 'am'), (-2, 1): (0.95, 'bl'), (2, -1): (0.95, 'bl'), (-4, 2): (1.1, 'am'), (4, -2): (1.1, 'am'), (-1, 0): (0.6, 'miel'), (1, -1): (0.55, 'ne'), (-3, 1): (0.6, 'ne'), (3, -2): (0.6, 'miel'), (-6, 3): (0.8, 'gr'), (6, -3): (0.8, 'gr'), (-5, 2): (0.55, 'miel'), (5, -3): (0.55, 'gr'), (-1, 2): (1.0, 'gr'), (1, 1): (1.05, 'gr'), (-3, 3): (1.1, 'gr'), (3, 0): (1.1, 'gr'), (-8, 4): (1.0, 'am'), (8, -4): (1.0, 'am'), (0, -1): (0.45, 'gr'), (-7, 3): (0.6, 'ne'), (7, -4): (0.6, 'miel')}
    alt = panal(range(-12, 13), range(-9, 12), lambda x, y: y < -4.2 or y > 9.5 or abs(x) > 18, 19, fij)
    t = lambda q, r: (*celda(q, r), alt[q, r])
    rnd = random.Random(4)
    sin = {(0, 0), (-2, 1), (2, -1), (-1, 0), (3, -2), (-5, 2), (7, -4)}
    for (q, r), h in alt.items():
        if (q, r) in sin:
            continue
        x, y = celda(q, r)
        if rnd.random() < 0.5:
            placa(hexa(R * 0.955, 0.2), 0.2, 0.095, nieve(), (x, y, h + 0.04))
    pon_pieza('regalo', t(0, 0), -8, 0.62)
    a = pon_pieza('agente', t(-2, 1), 4, 0.5)
    bpy.context.view_layer.update()
    gorro(dentro(a), 1.24, 0.86, -0.05, 6)
    p = pon_pieza('persona', t(2, -1), -30, 0.47)
    gorro(dentro(p), 2.02, 0.7, -0.08, 6)
    pon_pieza('garantia', t(-4, 2), 0, 0.42)
    pon_pieza('chat', t(4, -2), -6, 0.44)
    for q, r, e, g in ((-6, 3, 1.15, 0), (6, -3, 1.15, 20), (-3, 3, 1.05, 10), (3, 0, 1.08, 30), (-1, 2, 0.95, 0), (1, 1, 1.05, 12), (-9, 5, 1.2, 0), (9, -4, 1.2, 0), (-5, 5, 1.3, 0), (6, 0, 1.3, 8), (10, -6, 1.0, 0), (-10, 5, 1.0, 0)):
        if (q, r) in alt:
            arbol((*celda(q, r), alt[q, r] + 0.1), e, g)
    for _ in range(230):
        x, y, z = (rnd.uniform(-13, 13), rnd.uniform(-3.5, 7), rnd.uniform(1.6, 7.4))
        if abs(x) < 5.6 and y < 2.2 and (z < 4.2):
            continue
        esfera(rnd.uniform(0.035, 0.085), nieve(), (x, y, z))
    escena(ancho=2400 if fin else 750, alto=800 if fin else 250, muestras=36 if fin else 8, foco=62, dist=22.5, elev=18, azim=0, mira=(0, 0.4, 1.72), clave=1.5)
if __name__ == '__main__':
    modo, n = (sys.argv[-2], sys.argv[-1])
    fin = modo == 'final'
    limpia()
    t = time.time()
    escena_navidad(fin)
    saca(SALIDA + ('final-' if fin else 'borrador-') + 'navidad.png')
    print('HECHO', n, round(time.time() - t), 's')
