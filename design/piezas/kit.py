"""El taller de las ilustraciones 3D de panal.lat.

Los colores son los del logo; los materiales, la luz y la cámara son los mismos
en todas, y por eso se ven como una sola familia. Cada función levanta una
forma: `placa` (un contorno con grosor y canto redondeado), `tubo`, `esfera`,
`bulto` (la miel dentro de la celda) y `escena` (luces, cámara y calidad).
"""
import math
import os

import bpy
from mathutils import Euler, Vector

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# Donde caen los PNG antes de pasarlos a WebP con a_webp.py. No va al repositorio.
SALIDA = os.environ.get('SALIDA', os.path.join(RAIZ, 'design', 'piezas', 'render')) + os.sep

def lin(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)) + (1.0,)
BLANCO, GRAFITO, NEGRO, TERRA, LUZ = ('#FFFDF8', '#5A534B', '#070504', '#D2643A', '#FFD469')
# Los de la app (`EDICION=app`, ver app.py): sobre su fondo violeta, los plásticos
# oscuros tiran a ese color y la luz de atrás también.
APP = os.environ.get('EDICION') == 'app'
if APP:
    GRAFITO, NEGRO = ('#3A2F68', '#0B0719')
# De abajo arriba: el ámbar, el amarillo y el claro del degradado.
ORO = ('#FF9300', '#FFB01C', '#FFC93F')
MIEL = ('#F59300', '#FFA90F', '#FFC02A')
# Entre qué alturas va el degradado de las piezas. Las escenas anchas ponen la suya.
ALTURA = [-1.9, 1.9]
# El violeta de Monad, como luz.
MONAD = (0.42, 0.3, 1.0)
M = {}
HILOS = 2

def material(n, color, rug=0.38, metal=0.0, capa=0.5, capa_rug=0.12, emite=0.0, trans=0.0, sub=0.0, ior=1.5):
    if n in M:
        return M[n]
    m = bpy.data.materials.new(n)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    i = p.inputs
    i['Base Color'].default_value = lin(color)
    i['Roughness'].default_value = rug
    i['Metallic'].default_value = metal
    i['IOR'].default_value = ior
    i['Coat Weight'].default_value = capa
    i['Coat Roughness'].default_value = capa_rug
    i['Transmission Weight'].default_value = trans
    if emite:
        i['Emission Color'].default_value = lin(color)
        i['Emission Strength'].default_value = emite
    if sub:
        i['Subsurface Weight'].default_value = sub
        i['Subsurface Radius'].default_value = (0.5, 0.22, 0.05)
        i['Subsurface Scale'].default_value = 0.35
    M[n] = m
    return m

def dorado(n, tonos, desde, hasta, rug, capa, capa_rug, emite):
    """Un dorado de miel: ámbar abajo, claro arriba y con algo de luz propia.

    Con un color liso y sin luz, la cara en sombra salía marrón y el dibujo
    entero se veía apagado sobre lo oscuro.
    """
    if n in M:
        return M[n]
    m = material(n, tonos[1], rug, 0, capa, capa_rug, emite=emite)
    nodos, une = m.node_tree.nodes, m.node_tree.links.new
    p = nodos['Principled BSDF']
    donde = nodos.new('ShaderNodeNewGeometry')
    ejes = nodos.new('ShaderNodeSeparateXYZ')
    altura = nodos.new('ShaderNodeMapRange')
    altura.inputs['From Min'].default_value = desde
    altura.inputs['From Max'].default_value = hasta
    color = nodos.new('ShaderNodeValToRGB')
    rampa = color.color_ramp
    rampa.elements[0].color, rampa.elements[1].color = lin(tonos[0]), lin(tonos[2])
    rampa.elements.new(0.5).color = lin(tonos[1])
    une(donde.outputs['Position'], ejes.inputs[0])
    une(ejes.outputs['Z'], altura.inputs['Value'])
    une(altura.outputs['Result'], color.inputs['Fac'])
    une(color.outputs['Color'], p.inputs['Base Color'])
    une(color.outputs['Color'], p.inputs['Emission Color'])
    return m

def am():
    return dorado('amarillo', ORO, *ALTURA, 0.26, 0.7, 0.05, 0.36)

def bl():
    return material('blanco', BLANCO, 0.36, 0, 0.6, 0.08, emite=0.1)

def gr():
    return material('grafito', GRAFITO, 0.42, 0.0, 0.5, 0.2)

def ne():
    return material('negro', NEGRO, 0.22, 0, 0.8, 0.06)

def te():
    return material('terra', TERRA, 0.38, 0, 0.5, 0.12)

def mi():
    # Con brillo suave: lisa del todo, la luz se veía como una mancha blanca.
    return dorado('miel', MIEL, -0.6, 1.6, 0.2, 0.7, 0.16, 0.26)

def luz():
    # Solo su propia luz: si además reflejara la de la escena, se iría al limón.
    m = material('luz', LUZ, 1.0, 0, 0, emite=1.0)
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0, 0, 0, 1)
    return m

def redondea(pts, r, n=9):
    """El contorno con las esquinas redondeadas."""
    out = []
    N = len(pts)
    for k in range(N):
        a, b, c = (Vector(pts[k - 1]), Vector(pts[k]), Vector(pts[(k + 1) % N]))
        u, v = ((a - b).normalized(), (c - b).normalized())
        ang = u.angle(v)
        d = min(r / math.tan(ang / 2), (a - b).length * 0.49, (c - b).length * 0.49)
        rr = d * math.tan(ang / 2)
        cen = b + (u + v).normalized() * (rr / math.sin(ang / 2))
        p, q = (b + u * d, b + v * d)
        a0 = math.atan2(*(p - cen).yx)
        a1 = math.atan2(*(q - cen).yx)
        da = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi
        for i in range(n + 1):
            t = a0 + da * i / n
            out.append((cen.x + rr * math.cos(t), cen.y + rr * math.sin(t)))
    return out

def hexa(r, red=0.12, giro=0):
    return redondea([(r * math.cos(math.radians(60 * k + giro)), r * math.sin(math.radians(60 * k + giro))) for k in range(6)], red * r)

def recta(w, h, red):
    return redondea([(w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2), (-w / 2, -h / 2)], red)

def circ(r, n=64):
    return [(r * math.cos(2 * math.pi * k / n), r * math.sin(2 * math.pi * k / n)) for k in range(n)]

def pon(o, loc=(0, 0, 0), rot=(0, 0, 0), padre=None, esc=1.0):
    o.location = loc
    o.rotation_euler = Euler([math.radians(x) for x in rot])
    o.scale = (esc,) * 3 if not isinstance(esc, tuple) else esc
    if padre:
        o.parent = padre
    return o

def placa(cont, alto, bisel, mat, loc=(0, 0, 0), rot=(0, 0, 0), padre=None, esc=1.0):
    """Contornos planos (el segundo es un agujero) levantados `alto`, con el canto redondeado."""
    cu = bpy.data.curves.new('placa', 'CURVE')
    cu.dimensions = '2D'
    cu.fill_mode = 'BOTH'
    cu.extrude = max(alto / 2 - bisel, 0.001)
    cu.bevel_depth = bisel
    cu.bevel_resolution = 7
    cu.offset = -bisel
    for pts in cont if isinstance(cont[0], list) else [cont]:
        s = cu.splines.new('POLY')
        s.points.add(len(pts) - 1)
        s.use_cyclic_u = True
        for p, (x, y) in zip(s.points, pts):
            p.co = (x, y, 0, 1)
    o = bpy.data.objects.new('placa', cu)
    o.data.materials.append(mat)
    bpy.context.collection.objects.link(o)
    return pon(o, loc, rot, padre, esc)

def tubo(pts, g, mat, cerrado=False, loc=(0, 0, 0), rot=(0, 0, 0), padre=None, esc=1.0):
    cu = bpy.data.curves.new('tubo', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = g
    cu.bevel_resolution = 10
    cu.use_fill_caps = True
    s = cu.splines.new('POLY')
    s.points.add(len(pts) - 1)
    s.use_cyclic_u = cerrado
    for p, q in zip(s.points, pts):
        p.co = (*q, 1) if len(q) == 3 else (*q, 0, 1)
    for x in s.points:
        x.radius = 1
    o = bpy.data.objects.new('tubo', cu)
    o.data.materials.append(mat)
    bpy.context.collection.objects.link(o)
    pon(o, loc, rot, padre, esc)
    if not cerrado:
        for q in (pts[0], pts[-1]):
            e = esfera(g, mat, (*q, 0) if len(q) == 2 else q)
            e.parent = o
    return o

def esfera(r, mat, loc=(0, 0, 0), padre=None, esc=1.0):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r)
    o = bpy.context.object
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    return pon(o, loc, (0, 0, 0), padre, esc)

def grupo(loc=(0, 0, 0), rot=(0, 0, 0), padre=None, esc=1.0):
    o = bpy.data.objects.new('g', None)
    bpy.context.collection.objects.link(o)
    return pon(o, loc, rot, padre, esc)

def bulto(cont, alto, mat, loc=(0, 0, 0), rot=(0, 0, 0), padre=None, abomba=0.14):
    """La miel dentro de la celda: pega al borde con la forma de la celda y se hace redonda hacia el centro."""
    import bmesh
    bm = bmesh.new()
    N = len(cont)
    an = 26
    capas = []
    R = sum((math.hypot(x, y) for x, y in cont)) / N
    for k in range(an):
        f = 1 - k / an
        m = f ** 1.5
        capas.append([bm.verts.new((f * (x * m + (1 - m) * R * math.cos(math.atan2(y, x))), f * (y * m + (1 - m) * R * math.sin(math.atan2(y, x))), alto + abomba * (1 - f ** 3.2))) for x, y in cont])
    centro = bm.verts.new((0, 0, alto + abomba))
    base = [bm.verts.new((x, y, 0)) for x, y in cont]
    for i in range(N):
        j = (i + 1) % N
        bm.faces.new((base[i], base[j], capas[0][j], capas[0][i]))
        for k in range(an - 1):
            bm.faces.new((capas[k][i], capas[k][j], capas[k + 1][j], capas[k + 1][i]))
        bm.faces.new((capas[an - 1][i], capas[an - 1][j], centro))
    bm.faces.new(base[::-1])
    me = bpy.data.meshes.new('miel')
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new('miel', me)
    o.data.materials.append(mat)
    bpy.context.collection.objects.link(o)
    return pon(o, loc, rot, padre)

def trazo(pts, g):
    """Contorno de una línea gruesa con las puntas redondas (el visto, el rayo…)."""
    izq, der = ([], [])
    P = [Vector(p) for p in pts]
    for k, p in enumerate(P):
        a = (P[k] - P[k - 1]).normalized() if k else (P[1] - P[0]).normalized()
        b = (P[k + 1] - P[k]).normalized() if k < len(P) - 1 else a
        n = Vector((-a.y, a.x)) + Vector((-b.y, b.x))
        n = n.normalized() * (g / max(0.35, n.normalized().dot(Vector((-a.y, a.x)))))
        izq.append(p + n)
        der.append(p - n)
    return redondea([tuple(x) for x in der + izq[::-1]], g * 0.75)

def escena(ancho=900, alto=900, muestras=72, foco=78, dist=10.5, elev=26, azim=-24, mira=(0, 0, 0), fondo=None, clave=1.0):
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = muestras
    s.cycles.use_denoising = True
    s.cycles.denoiser = 'OPENIMAGEDENOISE'
    s.cycles.max_bounces = 7
    s.cycles.adaptive_threshold = 0.03
    # Un solo rebote de color: con más, el interior de una caja dorada se iba al rojo.
    s.cycles.diffuse_bounces = 1
    s.render.threads_mode = 'FIXED'
    s.render.threads = HILOS
    s.render.resolution_x = ancho
    s.render.resolution_y = alto
    s.render.film_transparent = fondo is None
    # Sin comprimir los claros: con otro ajuste, lo más iluminado del dorado salía
    # de color salmón.
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    s.render.image_settings.color_mode = 'RGBA'
    w = bpy.data.worlds.new('m')
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.3, 0.29, 0.28, 1) if fondo is None else lin(fondo)
    w.node_tree.nodes['Background'].inputs[1].default_value = 0.55 if fondo is None else 1.0

    def area(loc, tam, pot, col=(1, 1, 1)):
        l = bpy.data.lights.new('l', 'AREA')
        l.shape = 'RECTANGLE'
        l.size, l.size_y = tam
        l.energy = pot * clave
        l.color = col
        o = bpy.data.objects.new('l', l)
        o.location = loc
        o.rotation_euler = (Vector(mira) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.collection.objects.link(o)
        return o
    # Las dos de delante iluminan pero no se reflejan: en una cara plana dejaban un
    # rectángulo pálido. El brillo lo ponen las tres tiras, que solo se ven reflejadas.
    for o in (area((-4.5, -5, 7.5), (4.5, 4.5), 620), area((6.5, -3.5, 2.5), (3, 6), 150 if APP else 190)):
        o.visible_glossy = False
    for o in (area((-5.5, -4.5, 6), (0.35, 7), 90), area((7, -2.5, 4), (0.5, 6), 90), area((0, -7, 9), (7, 0.3), 70)):
        o.visible_diffuse = False
    if APP:
        # El contraluz de Monad: marca el canto de cada pieza sobre lo oscuro.
        w.node_tree.nodes['Background'].inputs[0].default_value = (0.26, 0.22, 0.42, 1)
        area((1.5, 6.5, 4.5), (8, 3), 1150, MONAD)
        area((-7, 3.6, 0.5), (1.6, 7), 380, MONAD)
        area((7.2, 3.4, 0.2), (1.8, 7), 900, MONAD)
        area((0, -2.5, -6), (6, 6), 95, (0.62, 0.48, 1.0))
    else:
        area((0.5, 6.5, 5.5), (8, 2), 520)
        area((-7, 3, 1.5), (1.6, 6), 260)
        area((0, -3, -6), (6, 6), 45, (1, 0.86, 0.66))
    c = bpy.data.cameras.new('c')
    c.lens = foco
    o = bpy.data.objects.new('c', c)
    e, a = (math.radians(elev), math.radians(azim))
    o.location = Vector(mira) + Vector((dist * math.cos(e) * math.sin(a), -dist * math.cos(e) * math.cos(a), dist * math.sin(e)))
    o.rotation_euler = (Vector(mira) - o.location).to_track_quat('-Z', 'Y').to_euler()
    bpy.context.collection.objects.link(o)
    s.camera = o

def limpia():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M.clear()

def saca(ruta):
    bpy.context.scene.render.filepath = ruta
    bpy.ops.render.render(write_still=True)
