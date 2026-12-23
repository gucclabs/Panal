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
| `a_webp.py` | Recorta los renders y escribe los WebP que carga la web |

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

## Añadir una

1. Escribe su función en `piezas.py` con `@pieza` encima. El nombre de la función
   es el nombre del archivo.
2. Dibújala y pásala a WebP.
3. Añade el nombre a `NombreDePieza` en `src/components/piezas/Pieza.tsx`.

Qué dibujo le toca a cada estado de un encargo se decide en
`src/components/piezas/dibujos.ts` y `src/lib/estados.ts`, no aquí.
