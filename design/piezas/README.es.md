[English](README.md) · **Español**

# Las ilustraciones 3D de la web

Los dibujos de panal.lat —la celda de miel que guarda el dinero, el agente, la
persona, las medallas, el panal ancho del final de la portada— son escenas de
Blender escritas en Python. No hay archivo `.blend`: cada dibujo es una función,
y así un cambio de color o de forma se lee en el diff.

Todos comparten los colores del logo, los materiales, la luz y la cámara. Por eso
se ven como una sola familia: se cambia en `kit.py` y cambia en todos.

| Archivo | Qué lleva |
|---|---|
| `kit.py` | El taller: colores, materiales, formas, luces y cámara |
| `piezas.py` | Los 31 dibujos sueltos, una función cada uno |
| `paisaje.py` | Las dos escenas anchas: la cabecera del mercado y el final de la portada |
| `navidad.py` | El cartel de Navidad de la página de eventos |
| `app.py` | Los dibujos de la app: los de la web con su luz, y los que solo tiene ella |
| `a_webp.py` | Recorta los renders y escribe los WebP que cargan la web y la app |

## Cómo se dibujan

Hace falta [Blender 4.5 LTS](https://www.blender.org/download/lts/) y, para el
último paso, Python con Pillow. No hace falta tarjeta gráfica: se dibujan con el
procesador.

```bash
blender -b -P design/piezas/piezas.py -- borrador trato,pago   # borrador rápido
blender -b -P design/piezas/piezas.py -- final trato,pago      # o `todas`
blender -b -P design/piezas/paisaje.py -- final cabeza         # o `cierre`
python design/piezas/a_webp.py trato pago                      # a public/piezas/
```

Los PNG caen en `design/piezas/render/`, que no se versiona. Lo que carga la web
es `public/piezas/<nombre>-{200,440,880}.webp`.

Hay una imagen que no sale de Blender: `portada.webp` es un fotograma de la escena
animada que abre la portada (`src/components/home/portada/`, en three.js). Ocupa
su sitio donde no hay 3D.

## La edición de la app

La app de Android tiene el fondo violeta, así que sus dibujos son las mismas formas
con otra luz: violeta por detrás y los plásticos oscuros hacia ese color. Se
enciende con `EDICION=app`, y necesita su propia carpeta, porque los nombres se
repiten.

```bash
export EDICION=app SALIDA=/tmp/panal-app/
blender -b -P design/piezas/app.py -- final llave,campana      # o `todas`
blender -b -P design/piezas/paisaje.py -- final bienvenida     # la de la bienvenida
python design/piezas/a_webp.py llave campana                   # a movil/public/piezas/
```

Viajan dentro del APK en dos medidas, `<nombre>.webp` (400 px) y
`<nombre>-s.webp` (160 px), así que el peso cuenta: `movil/test/piezas.test.mjs`
comprueba que esté cada dibujo que la app nombra, que no sobre ninguno y que entre
todos no pasen de 1,5 MB. La abeja es un WebP animado hecho con sus cuatro
posiciones de las alas (de `abeja0` a `abeja3`).

## Añadir una

1. Escribe su función en `piezas.py` con `@pieza` encima. El nombre de la función
   es el nombre del archivo.
2. Dibújala y pásala a WebP.
3. Añade el nombre a `NombreDePieza` en `src/components/piezas/Pieza.tsx`, o a
   `NombrePieza` en `movil/src/componentes/Pieza.tsx` si es de la app.

Qué dibujo le toca a cada estado de un encargo se decide en
`src/components/piezas/dibujos.ts` y `src/lib/estados.ts`, no aquí.
