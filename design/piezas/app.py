"""Los dibujos de la app: los de la web con la luz de la app, y los que solo tiene ella.

    EDICION=app blender -b -P design/piezas/app.py -- borrador llave,candado
    EDICION=app blender -b -P design/piezas/app.py -- final todas

Sin `EDICION=app` salen con los colores de la web. La abeja se dibuja en varios
fotogramas, uno por cada posición de las alas: `abeja0`, `abeja1`…
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import piezas
from kit import *
from piezas import LETRA, P, X90, estrella, lineas, moneda_en, pieza, visto

# Los que la app toma de la web. Los de `medalla` numeran pasos.
DE_LA_WEB = ('agente', 'persona', 'chat', 'mercado', 'trato', 'panel', 'wallet', 'candado', 'escudo', 'entrega',
             'garantia', 'pago', 'plazo', 'disputa', 'cancelado', 'camino', 'revision', 'tablon', 'archivo', 'regalo',
             'reputacion', 'red', 'moneda', 'telefono', 'vacio', 'medalla1', 'medalla2', 'medalla3')


def torno(perfil, mat, padre, n=72, eje='y', loc=(0, 0, 0), rot=(0, 0, 0)):
    """Un perfil (radio, altura) dado la vuelta: la campana, el cuerpo de la abeja."""
    v, c = [], []
    for r, h in perfil:
        for k in range(n):
            a = 2 * math.pi * k / n
            x, y = r * math.cos(a), r * math.sin(a)
            v.append((x, h, y) if eje == 'y' else (x, y, h))
    for i in range(len(perfil) - 1):
        for k in range(n):
            j = (k + 1) % n
            q = (i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k)
            c.append(q if eje == 'z' else q[::-1])
    me = bpy.data.meshes.new('torno')
    me.from_pydata(v, [], c)
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('torno', me)
    o.data.materials.append(mat)
    bpy.context.collection.objects.link(o)
    return pon(o, loc, rot, padre)


def lamina(vertices, caras, mat, padre, grosor=0.1, bisel=0.03, loc=(0, 0, 0), rot=(0, 0, 0)):
    """Caras planas con grosor y el canto redondeado: el avión de papel."""
    me = bpy.data.meshes.new('lamina')
    me.from_pydata(vertices, [], caras)
    me.update()
    o = bpy.data.objects.new('lamina', me)
    o.data.materials.append(mat)
    bpy.context.collection.objects.link(o)
    s = o.modifiers.new('grosor', 'SOLIDIFY')
    s.thickness = grosor
    s.offset = 0
    b = o.modifiers.new('canto', 'BEVEL')
    b.width = bisel
    b.segments = 4
    return pon(o, loc, rot, padre)


def frente(giro=18, z=0.0, inclina=0):
    """Un grupo que mira a la cámara: x a la derecha, y hacia arriba, z hacia quien mira."""
    g = grupo((0, 0, z), (inclina, 0, giro))
    return grupo((0, 0, 0), X90, g)


def plastico(nombre, color, **mas):
    return material(nombre, color, mas.pop('rug', 0.3), 0, 0.7, 0.07, **mas)


def monad():
    return plastico('monad', '#6C52F2', emite=0.12)


def malva():
    return plastico('malva', '#B7A8FC', emite=0.06)


def celeste():
    return plastico('celeste', '#2F7BEA', emite=0.1)


# ── lo que se hace en la app ─────────────────────────────────────────────


@pieza
def llave():
    f = frente(20)
    k = grupo((0.1, 0.05, 0), (0, 0, -40), f)
    placa([hexa(1.22, 0.14), hexa(0.66, 0.14)], 0.56, 0.17, am(), (-1.2, 0, 0), padre=k)
    placa([hexa(0.96, 0.14), hexa(0.86, 0.14)], 0.62, 0.03, bl(), (-1.2, 0, 0), padre=k)
    placa(recta(2.6, 0.46, 0.18), 0.46, 0.15, bl(), (1.05, 0, 0), padre=k)
    placa(recta(0.34, 0.86, 0.12), 0.5, 0.12, am(), (0.1, 0, 0), padre=k)
    for x, h in ((1.5, 0.62), (2.05, 0.46)):
        placa(recta(0.38, h, 0.12), 0.4, 0.11, bl(), (x, -0.18 - h / 2, 0), padre=k)
    return dict(elev=14, dist=11)


@pieza
def avion():
    f = frente(0)
    a = grupo((-0.05, 0.05, 0), (18, -30, 14), f)
    punta, izq, der, bajo, cola = (1.9, 0.72, 0), (-1.75, 0.95, -1.35), (-1.55, 0.78, 1.35), (-1.0, -0.62, 0.05), (-1.18, 0.42, 0)
    lamina([punta, izq, cola], [(0, 1, 2)], bl(), a, 0.13, 0.045)
    lamina([punta, cola, der], [(0, 1, 2)], bl(), a, 0.13, 0.045)
    lamina([punta, cola, bajo], [(0, 1, 2)], am(), a, 0.13, 0.045)
    for y, x0, x1 in ((-0.55, -2.35, -1.6), (-1.0, -2.0, -0.95), (-1.42, -1.5, -0.8)):
        tubo([(x0, y, 0), (x1, y + 0.16, 0)], 0.075, malva(), padre=f)
    return dict(elev=12, dist=10.6)


@pieza
def recibir():
    g = grupo((0, 0, -0.5), (0, 0, 8))
    placa([hexa(1.8, 0.1), hexa(1.46, 0.1)], 1.0, 0.09, bl(), padre=g)
    placa(hexa(1.62, 0.1), 0.2, 0.05, gr(), (0, 0, -0.38), padre=g)
    f = grupo((0, 0, 1.25), (90, 0, 6), g)
    flecha = redondea([(0.34, 1.25), (-0.34, 1.25), (-0.34, 0.1), (-0.98, 0.1), (0, -1.15), (0.98, 0.1), (0.34, 0.1)], 0.13)
    placa(flecha, 0.5, 0.14, am(), padre=f)
    return dict(mira=(0, 0, 0.2), elev=24, dist=11.2)


@pieza
def campana():
    f = frente(14)
    t = grupo((0, 0, 0), (0, 0, 12), f)
    perfil = [(0.02, 1.42), (0.34, 1.38), (0.66, 1.2), (0.86, 0.84), (0.95, 0.3), (1.04, -0.3), (1.22, -0.72), (1.5, -0.98), (1.52, -1.12), (1.4, -1.2), (0.02, -1.2)]
    torno(perfil, am(), t)
    torno([(1.2, -0.62), (1.27, -0.6), (1.42, -0.78), (1.36, -0.84)], bl(), t)
    esfera(0.4, gr(), (0, -1.32, 0), t)
    placa([hexa(0.44, 0.16), hexa(0.24, 0.16)], 0.3, 0.09, bl(), (0, 1.66, 0), padre=t)
    for lado in (-1, 1):
        for r, ab in ((1.95, 26), (2.35, 30)):
            pts = [(lado * r * math.cos(math.radians(a)), 0.1 + r * math.sin(math.radians(a)), 0) for a in range(-ab + 14, ab + 15, 4)]
            tubo(pts, 0.075, malva(), padre=t)
    return dict(elev=10, dist=11.6, mira=(0, 0, 0.1))


@pieza
def mundo():
    f = frente(0)
    t = grupo((0, 0.12, 0), (0, 0, -18), f)
    esfera(1.42, gr(), (0, 0, 0), t)
    vuelta = lambda r, y=0.0: [(r * math.cos(2 * math.pi * k / 72), y, r * math.sin(2 * math.pi * k / 72)) for k in range(72)]
    for y in (-0.72, 0, 0.72):
        tubo(vuelta(math.sqrt(1.42 ** 2 - y * y) + 0.01, y), 0.055, bl(), True, padre=t)
    for a in (20, 80, 140):
        tubo(vuelta(1.43), 0.055, bl(), True, padre=t, rot=(90, 0, a))
    for lat, lon, r in ((24, -52, 0.4), (-20, -96, 0.46), (30, -122, 0.34), (-28, -40, 0.3)):
        la, lo = math.radians(lat), math.radians(lon)
        n = Vector((math.cos(la) * math.cos(lo), math.sin(la), -math.cos(la) * math.sin(lo)))
        o = placa(hexa(r, 0.2), 0.16, 0.06, am(), padre=t)
        o.location = n * 1.44
        o.rotation_euler = n.to_track_quat('Z', 'Y').to_euler()
    arco = [(1.86 * math.cos(math.radians(a)), 1.86 * math.sin(math.radians(a)), 0) for a in range(-100, 81, 5)]
    tubo(arco, 0.12, am(), padre=t)
    placa(hexa(0.95, 0.14), 0.26, 0.09, bl(), (0, -2.12, 0), (90, 0, 0), f)
    return dict(elev=12, dist=11.6, mira=(0, 0, -0.12))


@pieza
def ajustes():
    f = frente(20)
    pts = []
    for k in range(8):
        a = math.radians(45 * k)
        for da, r in ((-13, 1.42), (-9, 1.86), (9, 1.86), (13, 1.42)):
            pts.append((r * math.cos(a + math.radians(da)), r * math.sin(a + math.radians(da))))
    placa([redondea(pts, 0.12), hexa(0.62, 0.16)], 0.66, 0.16, bl(), padre=f)
    placa([hexa(1.02, 0.14), hexa(0.62, 0.14)], 0.8, 0.12, am(), padre=f)
    return dict(elev=12, dist=10.4)


@pieza
def lapiz():
    f = frente(16)
    k = grupo((0.12, 0.1, 0.1), (0, 0, -42), f)
    h = grupo((0, 0, 0), (-90, 0, 0), k)
    placa(hexa(0.46, 0.08), 2.1, 0.06, am(), (0, 0, 0.35), padre=h)
    placa(hexa(0.48, 0.08), 0.3, 0.06, bl(), (0, 0, 1.52), padre=h)
    placa(hexa(0.44, 0.12), 0.42, 0.12, gr(), (0, 0, 1.84), padre=h)
    torno([(0.42, -0.7), (0.14, -1.42)], bl(), h, 6, 'z')
    torno([(0.15, -1.4), (0.012, -1.76)], gr(), h, 24, 'z')
    pts = [(-1.9 + 0.12 * i, -1.72 + 0.13 * math.sin(i * 0.95), -0.1) for i in range(0, 13)]
    tubo(pts, 0.085, malva(), padre=f)
    return dict(elev=14, dist=11, mira=(-0.1, 0, -0.05))


@pieza
def lupa():
    f = frente(20)
    k = grupo((-0.35, 0.38, 0), (0, 0, 40), f)
    placa([hexa(1.34, 0.14), hexa(1.0, 0.14)], 0.5, 0.17, am(), padre=k)
    placa(hexa(1.02, 0.14), 0.08, 0.02, material('vidrio', '#D9D0FF', 0.02, 0, 0.4, trans=1.0, ior=1.1), padre=k)
    placa(recta(0.3, 0.4, 0.08), 0.34, 0.1, gr(), (0, -1.4, 0), padre=k)
    tubo([(0, -1.6, 0), (0, -2.55, 0)], 0.25, bl(), padre=k)
    tubo([(-0.5, 0.45, 0.1), (-0.62, 0.05, 0.1)], 0.07, bl(), padre=k)
    return dict(elev=12, dist=10.8)


@pieza
def nuevo():
    f = frente(18)
    placa(hexa(1.75, 0.14), 0.62, 0.2, am(), padre=f)
    placa([hexa(1.46, 0.14), hexa(1.33, 0.14)], 0.12, 0.04, bl(), (0, 0, 0.32), padre=f)
    cruz = [(0.24, 0.24), (0.24, 0.86), (-0.24, 0.86), (-0.24, 0.24), (-0.86, 0.24), (-0.86, -0.24), (-0.24, -0.24), (-0.24, -0.86), (0.24, -0.86), (0.24, -0.24), (0.86, -0.24), (0.86, 0.24)]
    placa(redondea(cruz, 0.09), 0.3, 0.09, bl(), (0, 0, 0.36), padre=f)
    return dict(elev=12, dist=9.8)


@pieza
def aviso():
    f = frente(16, 0.05)
    tri = lambda k: redondea([(0, 1.75 * k), (-1.85 * k, -1.35 * k), (1.85 * k, -1.35 * k)], 0.42 * k)
    placa(tri(1.0), 0.62, 0.2, am(), padre=f)
    placa(tri(0.72), 0.24, 0.07, bl(), (0, -0.06, 0.24), padre=f)
    placa(redondea([(0.17, 0.62), (-0.17, 0.62), (-0.1, -0.32), (0.1, -0.32)], 0.09), 0.2, 0.05, gr(), (0, 0.02, 0.38), padre=f)
    placa(hexa(0.17, 0.2), 0.2, 0.05, gr(), (0, -0.66, 0.38), padre=f)
    return dict(elev=12, dist=10.2)


@pieza
def copia():
    g = grupo((0, 0, -0.35), (0, 0, 12))
    placa(hexa(1.75, 0.1), 1.0, 0.12, bl(), (0, 0, -0.55), padre=g)
    placa(hexa(1.76, 0.1), 0.3, 0.06, am(), (0, 0, -0.5), padre=g)
    f = grupo((0, 0, 0), X90, g)
    placa(hexa(0.24, 0.2), 0.16, 0.05, gr(), (0.9, -0.5, 1.38), (0, 32, 0), f)
    a = grupo((0, 0, 1.12), (90, 0, 0), g)
    flecha = redondea([(0.34, 1.2), (-0.34, 1.2), (-0.34, 0.12), (-0.92, 0.12), (0, -1.05), (0.92, 0.12), (0.34, 0.12)], 0.12)
    placa(flecha, 0.46, 0.13, am(), padre=a)
    return dict(mira=(0, 0, 0.12), elev=26, dist=11.4)


@pieza
def palabras():
    g = grupo((0, 0, 0), (74, 0, 16))
    placa(recta(3.5, 3.1, 0.36), 0.3, 0.11, gr(), padre=g)
    placa([recta(3.5, 3.1, 0.36), recta(3.24, 2.84, 0.26)], 0.42, 0.06, bl(), padre=g)
    for k in range(12):
        x, y = -0.96 + 0.96 * (k % 3), 1.02 - 0.68 * (k // 3)
        placa(recta(0.82, 0.5, 0.16), 0.2, 0.07, am() if k in (1, 6, 11) else bl(), (x, y, 0.22), padre=g)
        placa(recta(0.42, 0.09, 0.04), 0.05, 0.015, gr() if k not in (1, 6, 11) else bl(), (x, y, 0.34), padre=g)
    return dict(elev=16, dist=10.4)


@pieza
def huella():
    f = frente(18)
    placa(hexa(1.78, 0.14), 0.56, 0.19, gr(), padre=f)
    placa([hexa(1.78, 0.14), hexa(1.52, 0.14)], 0.7, 0.1, bl(), padre=f)
    z = 0.32
    arco = lambda r, a0, a1, cy=0.0, n=26: [(r * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * k / n)), z) for k in range(n + 1)]
    tubo(arco(1.08, 32, 148, -0.08), 0.085, am(), padre=f)
    tubo([(0.8, -0.72, z), (0.84, -0.3, z)] + arco(0.82, 0, 180, -0.1) + [(-0.84, -0.45, z)], 0.085, am(), padre=f)
    tubo([(0.42, -0.98, z), (0.5, -0.5, z)] + arco(0.5, 0, 180, -0.12) + [(-0.52, -0.5, z), (-0.62, -0.86, z)], 0.085, am(), padre=f)
    tubo([(0.0, -1.02, z), (0.14, -0.6, z), (0.17, -0.12, z)] + arco(0.17, 20, 180, -0.08, 8) + [(-0.18, -0.5, z), (-0.3, -0.95, z)], 0.085, am(), padre=f)
    return dict(elev=12, dist=9.8)


# ── las monedas ──────────────────────────────────────────────────────────


def _ficha(cuerpo, aro):
    f = frente(22)
    placa(hexa(1.85, 0.12), 0.56, 0.18, cuerpo, padre=f)
    placa([hexa(1.6, 0.12), hexa(1.44, 0.12)], 0.12, 0.04, aro, (0, 0, 0.28), padre=f)
    return f


def _letra(f, texto, mat, tam, z=0.34):
    cu = bpy.data.curves.new('n', 'FONT')
    cu.body = texto
    cu.font = bpy.data.fonts.load(LETRA)
    cu.size = tam
    cu.align_x = cu.align_y = 'CENTER'
    cu.extrude = 0.09
    cu.bevel_depth = 0.035
    cu.bevel_resolution = 5
    o = bpy.data.objects.new('n', cu)
    o.data.materials.append(mat)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    c = [Vector(v) for v in o.bound_box]
    pon(o, (-sum(v.x for v in c) / 8, -sum(v.y for v in c) / 8, z), (0, 0, 0), f)


@pieza
def ficha_panal():
    # El logo: el aro abierto y el corazón de miel, un poco a la derecha y abajo.
    f = _ficha(am(), bl())
    placa(hexa(1.36, 0.12), 0.1, 0.03, ne(), (0, 0, 0.27), padre=f)
    placa(hexa(0.62, 0.12), 0.3, 0.1, am(), (0.08, -0.06, 0.36), padre=f)
    return dict(elev=12, dist=9.8)


@pieza
def ficha_mon():
    f = _ficha(monad(), malva())
    rombo = lambda r: redondea([(r, 0), (0, r), (-r, 0), (0, -r)], r * 0.36)
    placa([rombo(1.24), rombo(0.62)], 0.24, 0.08, bl(), (0, 0, 0.34), (0, 0, 14), f)
    return dict(elev=12, dist=9.8)


@pieza
def ficha_usdc():
    f = _ficha(celeste(), bl())
    _letra(f, '$', bl(), 1.9)
    arco = lambda s: [(0.98 * math.cos(math.radians(a)) * s, 0.98 * math.sin(math.radians(a)), 0.32) for a in range(-48, 49, 6)]
    for s in (-1, 1):
        tubo(arco(s), 0.085, bl(), padre=f)
    return dict(elev=12, dist=9.8)


@pieza
def ficha_eth():
    f = _ficha(plastico('indigo', '#5468E8', emite=0.1), bl())
    b, m = bl(), plastico('hielo', '#C9D3FF', emite=0.08)
    placa(redondea([(0, 1.12), (-0.68, 0.0), (0, -0.4)], 0.05), 0.2, 0.05, b, (-0.02, 0.04, 0.34), padre=f)
    placa(redondea([(0, 1.12), (0, -0.4), (0.68, 0.0)][::-1], 0.05), 0.2, 0.05, m, (0.02, 0.04, 0.34), padre=f)
    placa(redondea([(0, -0.56), (-0.6, -0.16), (0, -1.04)], 0.04), 0.2, 0.05, b, (-0.02, 0.0, 0.34), padre=f)
    placa(redondea([(0, -0.56), (0, -1.04), (0.6, -0.16)][::-1], 0.04), 0.2, 0.05, m, (0.02, 0.0, 0.34), padre=f)
    return dict(elev=12, dist=9.8)


# ── las categorías del mercado ───────────────────────────────────────────


@pieza
def c_codigo():
    g = grupo((0, 0, 0), (76, 0, 18))
    placa(recta(3.5, 2.7, 0.34), 0.42, 0.14, gr(), padre=g)
    placa(recta(3.5, 0.62, 0.3), 0.5, 0.13, bl(), (0, 1.05, 0), padre=g)
    for k, m in enumerate((am(), monad(), malva())):
        placa(hexa(0.13, 0.2), 0.1, 0.03, m, (-1.36 + 0.36 * k, 1.05, 0.28), padre=g)
    for sx in (-1, 1):
        placa(trazo([(sx * 0.55, 0.5), (sx * 1.08, 0), (sx * 0.55, -0.5)], 0.14), 0.22, 0.07, am(), (0, -0.32, 0.28), padre=g)
    placa(trazo([(-0.17, -0.55), (0.17, 0.55)], 0.13), 0.22, 0.07, bl(), (0, -0.32, 0.28), padre=g)
    return dict(elev=16, dist=10.4)


@pieza
def c_datos():
    g = grupo((0, 0, -0.05), (0, 0, 14))
    for k, m in enumerate((gr(), bl(), am())):
        placa(hexa(1.5, 0.12), 0.72, 0.14, m, (0, 0, -1.0 + k * 0.86), padre=g)
    f = grupo((0, 0, 0), X90, g)
    for k, m in enumerate((am(), gr(), bl())):
        for x in (-0.42, 0.0):
            placa(hexa(0.13, 0.2), 0.1, 0.03, m, (x, -1.0 + k * 0.86, 1.31), padre=f)
    placa([hexa(1.0, 0.12), hexa(0.82, 0.12)], 0.1, 0.03, bl(), (0, 0, 1.1), padre=g)
    return dict(elev=26, dist=10.6)


@pieza
def c_texto():
    g = grupo((0, 0, 0), (74, 0, 16))
    b = grupo((0.28, 0.12, -0.3), (0, 0, -9), g)
    placa(recta(2.35, 3.0, 0.24), 0.18, 0.06, gr(), padre=b)
    a = grupo((-0.14, 0, 0.05), (0, 0, 4), g)
    placa(recta(2.4, 3.05, 0.24), 0.2, 0.07, bl(), padre=a)
    placa(recta(1.0, 0.34, 0.12), 0.1, 0.04, am(), (-0.42, 1.0, 0.13), padre=a)
    lineas(a, -0.86, (0.42, 0.08, -0.26, -0.6, -0.94), (1.66, 1.72, 1.4, 1.66, 0.9), gr(), 0.12, 0.07)
    return dict(elev=18, dist=10.6)


@pieza
def c_vision():
    g = grupo((0, 0, 0), (76, 0, 18))
    placa(recta(3.5, 2.8, 0.36), 0.3, 0.1, monad(), padre=g)
    placa(redondea([(1.6, -1.25), (0.72, 0.42), (-0.2, -1.25)], 0.16), 0.2, 0.06, gr(), (-0.02, 0.02, 0.2), padre=g)
    placa(redondea([(0.7, -1.25), (-0.62, 0.02), (-1.6, -1.25)], 0.16), 0.2, 0.06, malva(), (0.02, 0.02, 0.3), padre=g)
    placa(hexa(0.4, 0.2), 0.24, 0.08, am(), (-0.86, 0.66, 0.24), padre=g)
    placa([recta(3.62, 2.92, 0.4), recta(3.1, 2.4, 0.22)], 0.56, 0.12, bl(), padre=g)
    return dict(elev=16, dist=10.4)


@pieza
def c_legal():
    g = grupo((0, 0, -0.3), (0, 0, 14))
    placa(hexa(1.35, 0.12), 0.34, 0.11, gr(), (0.2, 0, -1.1), padre=g)
    placa(hexa(1.05, 0.12), 0.24, 0.08, bl(), (0.2, 0, -0.84), padre=g)
    f = grupo((0, 0, 0), X90, g)
    k = grupo((-0.12, 0.72, 0), (0, 0, 28), f)
    c = grupo((0, 0, 0), (0, 90, 0), k)
    placa(hexa(0.64, 0.12), 1.36, 0.1, am(), padre=c)
    for x in (-0.86, 0.86):
        placa(hexa(0.74, 0.12), 0.32, 0.1, bl(), (0, 0, x), padre=c)
    tubo([(0, -0.55, 0), (0, -2.5, 0)], 0.17, bl(), padre=k, rot=(0, 0, 0))
    k.rotation_euler = Euler((0, 0, math.radians(-32)))
    return dict(elev=16, dist=11.4, mira=(0, 0, 0.05))


@pieza
def c_defi():
    g = grupo((0, 0, 0), (76, 0, 18))
    placa(recta(3.6, 2.8, 0.36), 0.3, 0.1, gr(), padre=g)
    for k, (h, y, m) in enumerate(((0.7, -0.6, bl()), (0.95, -0.25, monad()), (0.62, -0.12, bl()), (1.1, 0.32, am()))):
        x = -1.2 + k * 0.8
        placa(recta(0.09, h + 0.62, 0.04), 0.14, 0.03, m, (x, y, 0.22), padre=g)
        placa(recta(0.42, h, 0.12), 0.3, 0.09, m, (x, y, 0.24), padre=g)
    return dict(elev=16, dist=10.4)


@pieza
def c_creativo():
    f = frente(16)
    paleta = redondea([(1.55, -0.2), (1.3, 0.95), (0.2, 1.4), (-1.05, 1.1), (-1.6, 0.0), (-1.2, -1.05), (-0.2, -1.4), (0.35, -0.95), (0.95, -1.0)], 0.5)
    placa(paleta, 0.36, 0.14, bl(), (-0.2, -0.1, -0.1), padre=f)
    for x, y, m in ((-1.02, 0.3, am()), (-0.42, 0.84, monad()), (0.42, 0.8, te()), (-0.92, -0.5, gr())):
        placa(hexa(0.3, 0.2), 0.22, 0.09, m, (x, y, 0.14), padre=f)
    k = grupo((0.72, 0.05, 0.55), (0, 0, -34), f)
    tubo([(0, 0.2, 0), (0, 1.75, 0)], 0.15, am(), padre=k)
    placa(recta(0.44, 0.5, 0.1), 0.4, 0.12, gr(), (0, -0.05, 0), padre=k)
    placa(redondea([(0.27, 0.02), (-0.27, 0.02), (-0.3, -0.52), (0, -1.12), (0.3, -0.52)], 0.12), 0.38, 0.14, bl(), (0, -0.3, 0), padre=k)
    return dict(elev=12, dist=10.6, mira=(0.05, 0, 0.05))


# Las tres del tablón que no están en el mercado: el vídeo, la voz y el altavoz.


@pieza
def c_video():
    g = grupo((0, 0, -0.25), (76, 0, 18))
    placa(recta(3.5, 2.3, 0.3), 0.46, 0.14, gr(), (0, -0.25, 0), padre=g)
    placa(hexa(0.86, 0.14), 0.24, 0.09, am(), (0, -0.3, 0.3), padre=g)
    placa(redondea([(0.44, 0), (-0.26, 0.42), (-0.26, -0.42)], 0.1), 0.16, 0.06, bl(), (0.02, -0.3, 0.46), padre=g)
    # La claqueta: la tabla de arriba, abierta por la izquierda.
    c = grupo((-1.66, 0.98, 0), (0, 0, 11), g)
    placa(recta(3.5, 0.6, 0.16), 0.46, 0.13, bl(), (1.62, 0.2, 0), padre=c)
    for k in range(4):
        x = 0.3 + k * 0.78
        placa(redondea([(x + 0.1, 0.44), (x + 0.44, 0.44), (x + 0.2, -0.04), (x - 0.14, -0.04)], 0.05), 0.1, 0.03, am(), (0, 0, 0.24), padre=c)
    return dict(elev=16, dist=10.8, mira=(0, 0, 0.05))


@pieza
def c_audio():
    f = frente(12)
    m = grupo((0, 0.28, 0), (0, 0, -10), f)
    perfil = [(0.02, 1.62), (0.3, 1.58), (0.56, 1.42), (0.72, 1.16), (0.78, 0.86), (0.78, 0.18)]
    torno(perfil, bl(), m)
    for y in (1.16, 0.86, 0.56):
        torno([(0.7, y + 0.07), (0.83, y + 0.05), (0.83, y - 0.05), (0.7, y - 0.07)], gr(), m)
    torno([(0.78, 0.2), (0.88, 0.16), (0.88, -0.02), (0.78, -0.06)], am(), m)
    torno([(0.78, -0.02), (0.78, -0.3), (0.7, -0.62), (0.5, -0.84), (0.02, -0.92)], am(), m)
    aro = [(1.18 * math.cos(math.radians(a)), -0.16 + 1.1 * math.sin(math.radians(a)), 0) for a in range(180, 361, 6)]
    tubo([(-1.18, 0.34, 0)] + aro + [(1.18, 0.34, 0)], 0.115, gr(), padre=m)
    tubo([(0, -1.26, 0), (0, -1.86, 0)], 0.14, gr(), padre=m)
    b = grupo((0, -1.96, 0), (-90, 0, 0), m)
    placa(hexa(0.86, 0.12), 0.26, 0.09, bl(), padre=b)
    for lado in (-1, 1):
        for r, ab in ((1.72, 22), (2.14, 27)):
            pts = [(lado * r * math.cos(math.radians(a)), 0.7 + r * math.sin(math.radians(a)), 0) for a in range(-ab, ab + 1, 4)]
            tubo(pts, 0.085, malva(), padre=m)
    return dict(elev=10, dist=11.6)


@pieza
def c_marketing():
    f = frente(20)
    a = grupo((-0.25, 0.0, 0), (0, -26, 16), f)
    # El altavoz, tumbado: el perfil se da la vuelta alrededor del eje x.
    t = grupo((0, 0, 0), (0, 0, -90), a)
    torno([(0.02, -1.5), (0.5, -1.5), (0.62, -1.38), (0.64, -0.72)], gr(), t)
    torno([(0.6, -0.8), (0.74, -0.74), (0.74, -0.56), (0.62, -0.5)], bl(), t)
    torno([(0.62, -0.56), (0.78, 0.1), (1.02, 0.72), (1.34, 1.2)], am(), t)
    torno([(1.28, 1.1), (1.44, 1.12), (1.5, 1.24), (1.42, 1.36), (1.28, 1.34)], bl(), t)
    torno([(1.32, 1.2), (0.9, 0.86), (0.02, 0.62)], gr(), t)
    esfera(0.32, am(), (0, 0.98, 0), t)
    # El asa, y lo que suena.
    placa(redondea([(-0.28, 0.1), (0.3, 0.1), (0.12, -1.02), (-0.4, -1.02)], 0.16), 0.42, 0.13, gr(), (-0.72, -0.62, 0), padre=a)
    for r, ab in ((0.95, 26), (1.5, 30)):
        pts = [(1.42 + r * math.cos(math.radians(g)), r * math.sin(math.radians(g)), 0) for g in range(-ab, ab + 1, 4)]
        tubo(pts, 0.09, malva(), padre=a)
    return dict(elev=10, dist=11.8, mira=(0.3, 0, 0))


# ── la abeja ─────────────────────────────────────────────────────────────


def _ala(padre, lado, largo, ancho, abre, giro, loc):
    """Un ala: la membrana, casi transparente, y sus venas en celdas."""
    n = 28
    cont = []
    for k in range(n):
        a = 2 * math.pi * k / n
        r = 1 - 0.18 * math.cos(a)
        cont.append((largo * (0.5 + 0.5 * math.cos(a)), ancho * 0.5 * math.sin(a) * r))
    eje = grupo(loc, (0, 0, 0), padre)
    eje.rotation_mode = 'YZX'
    eje.rotation_euler = Euler((0, math.radians(-lado * giro), math.radians(lado * abre)), 'YZX')
    me = bpy.data.meshes.new('ala')
    v = [(lado * x, 0.07 * math.sin(math.pi * x / largo) - 0.05 * (y / ancho) ** 2, -y) for x, y in cont]
    v.append((lado * largo * 0.5, 0.07, 0))
    me.from_pydata(v, [], [(k, (k + 1) % n, n) for k in range(n)])
    me.update()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('ala', me)
    m = material('ala', '#FFF6E2', 0.12, 0, 0.8, 0.05, emite=0.22)
    m.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.42
    o.data.materials.append(m)
    bpy.context.collection.objects.link(o)
    o.parent = eje
    alto = lambda x, y: 0.07 * math.sin(math.pi * x / largo) - 0.05 * (y / ancho) ** 2
    en = lambda x, y: (lado * x, alto(x, y), -y)
    borde = bl()
    tubo([en(x, y) for x, y in cont], 0.022, borde, True, padre=eje)
    for ys in ((0.0, 0.16, 0.2, 0.12), (0.0, -0.14, -0.2, -0.16)):
        tubo([en(largo * t, ancho * y) for t, y in zip((0.02, 0.3, 0.62, 0.9), ys)], 0.014, borde, padre=eje)
    for t in (0.36, 0.62):
        tubo([en(largo * t, -ancho * 0.36), en(largo * (t + 0.05), 0), en(largo * t, ancho * 0.36)], 0.012, borde, padre=eje)


def abeja(abre=24, giro=(-34, 9)):
    """Mira hacia quien la ve y a un lado. `abre` son los grados que suben las alas."""
    g = grupo((0, 0, -0.05), (0, 0, giro[0]))
    f = grupo((0, 0, 0), (90 - giro[1], 0, 0), g)
    # El abdomen: seis anillos, cada uno metido un poco en el anterior.
    ab = grupo((0, -0.02, -0.12), (-14, 0, 0), f)
    largo = 1.42
    perfil = lambda s: 0.58 * math.sin(math.pi * min(1, 0.1 + s * 0.9)) ** 0.62 * (1 - 0.14 * s)
    for k in range(6):
        s0, s1 = k / 6, (k + 1) / 6
        pts = [(0.0, -s0 * largo - 0.01)]
        for i in range(13):
            u = i / 12
            s = s0 + (s1 - s0) * u
            b = 1 + 0.06 * math.sin(math.pi * min(1, u * 1.08)) - (max(0, u - 0.9) * 0.55)
            pts.append((max(0.002, perfil(s) * b), -s * largo))
        pts.append((0.0, -s1 * largo))
        torno(pts[::-1], (ne() if k % 2 == 0 else am()), ab, 56, 'z')
    torno([(0.002, -largo - 0.26), (0.055, -largo - 0.02)], ne(), ab, 20, 'z')
    # El tórax, con su collar de pelo.
    t = grupo((0, 0.06, 0.2), (0, 0, 0), f)
    esfera(0.46, am(), (0, 0, 0), t, (1.04, 0.98, 1))
    import random
    rnd = random.Random(5)
    pelo = material('pelo', '#FFE3A6', 0.8, 0, 0.1, 0.5, emite=0.16, sub=0.2)
    for i in range(150):
        z = 1 - 2 * (i + 0.5) / 150
        a = i * 2.399963
        r = math.sqrt(1 - z * z)
        d = Vector((r * math.cos(a), r * math.sin(a), z))
        if d.z > 0.72:
            continue
        esf = 0.07 + 0.03 * rnd.random()
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, radius=esf)
        o = bpy.context.object
        bpy.ops.object.shade_smooth()
        o.data.materials.append(pelo)
        pon(o, (d.x * 0.49, d.y * 0.46, d.z * 0.47), (0, 0, 0), t)
    # La cabeza.
    c = grupo((0, 0.05, 0.84), (4, 8, 0), f)
    esfera(0.4, am(), (0, 0, 0), c, (1.12, 0.98, 0.88))
    ojo = material('ojo', '#080512', 0.04, 0, 1.0, 0.02)
    brillo = material('brillo', '#FFFFFF', 0.4, 0, 0, emite=1.2)
    for lado in (-1, 1):
        o = grupo((0.26 * lado, 0.06, 0.2), (0, 26 * lado, -9 * lado), c, (0.88, 1.22, 0.72))
        esfera(0.2, ojo, (0, 0, 0), o)
        esfera(0.045, brillo, (0.055, 0.085, 0.172), o, (1, 0.82, 0.4))
        esfera(0.02, brillo, (-0.04, -0.05, 0.19), o, (1, 0.82, 0.4))
        tubo([(0.12 * lado, 0.32, 0.14), (0.17 * lado, 0.52, 0.2), (0.26 * lado, 0.68, 0.36), (0.33 * lado, 0.7, 0.5)], 0.028, ne(), padre=c)
        esfera(0.066, am(), (0.335 * lado, 0.7, 0.52), c)
    tubo([(-0.095, -0.1, 0.33), (-0.05, -0.145, 0.345), (0, -0.158, 0.35), (0.05, -0.145, 0.345), (0.095, -0.1, 0.33)], 0.016, ne(), padre=c)
    # Las patas.
    for lado in (-1, 1):
        for k in range(3):
            z = 0.42 - k * 0.24
            at = -0.1 - k * 0.16
            p = grupo((0.24 * lado, -0.28, z), (18, 0, 0), f)
            tubo([(0, 0, 0), (0.18 * lado, -0.1, at * 0.3), (0.24 * lado, -0.3, at), (0.2 * lado, -0.46, at * 1.7)], 0.036, ne(), padre=p)
    for lado in (-1, 1):
        _ala(f, lado, 1.5, 0.74, abre, 20, (0.2 * lado, 0.42, 0.3))
        _ala(f, lado, 1.02, 0.52, abre * 0.8, 48, (0.2 * lado, 0.38, 0.06))
    return dict(elev=12, azim=0, dist=11.2, mira=(0, 0, 0.12), foco=92)


# Un aleteo entero, de arriba abajo y vuelta.
ALETEO = (52, 34, 6, -20, 6, 34)
for i, grados in enumerate(ALETEO):
    P[f'abeja{i}'] = lambda grados=grados: abeja(grados)

SOLO_APP = [n for n in P if n not in DE_LA_WEB and P[n].__module__ == __name__]

if __name__ == '__main__':
    modo, cuales = (sys.argv[-2], sys.argv[-1].split(','))
    fin = modo == 'final'
    lado = 720 if fin else 360
    for n in (list(DE_LA_WEB) + SOLO_APP) if cuales == ['todas'] else cuales:
        t = time.time()
        limpia()
        c = P[n]()
        escena(ancho=lado, alto=lado, muestras=34 if fin else 12, **c)
        saca(SALIDA + ('final-' if fin else 'borrador-') + n + '.png')
        print('HECHO', n, round(time.time() - t), 's', flush=True)
