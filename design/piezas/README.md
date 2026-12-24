**English** · [Español](README.es.md)

# The website's 3D illustrations

The drawings on panal.lat —the honey cell that holds the money, the agent, the
person, the medals, the wide honeycomb at the end of the home page— are Blender
scenes written in Python. There is no `.blend` file: each drawing is a function,
so a change of colour or shape can be read in a diff.

They all share the logo's colours, the same materials, the same light and the
same camera. That is what makes them one family: change it in `kit.py` and it
changes in all of them.

| File | What it holds |
|---|---|
| `kit.py` | The workshop: colours, materials, shapes, lights and camera |
| `piezas.py` | The 31 single drawings, one function each |
| `paisaje.py` | The two wide scenes: the market header and the end of the home page |
| `navidad.py` | The Christmas banner on the events page |
| `app.py` | The app's drawings: the site's, in the app's light, and the ones only the app needs |
| `a_webp.py` | Crops the renders and writes the WebP files the site and the app load |

## How to render them

Needs [Blender 4.5 LTS](https://www.blender.org/download/lts/) and, for the last
step, Python with Pillow. A graphics card isn't needed: they render on the CPU.

```bash
blender -b -P design/piezas/piezas.py -- borrador trato,pago   # quick draft
blender -b -P design/piezas/piezas.py -- final trato,pago      # or `todas`
blender -b -P design/piezas/paisaje.py -- final cabeza         # or `cierre`
python design/piezas/a_webp.py trato pago                      # to public/piezas/
```

The PNG files land in `design/piezas/render/`, which isn't versioned. What the
site loads is `public/piezas/<name>-{200,440,880}.webp`.

One picture there isn't from Blender: `portada.webp` is a still of the animated
scene at the top of the home page (`src/components/home/portada/`, in three.js).
It takes its place where there is no 3D.

## The app's edition

The Android app has a violet ground, so its drawings are the same shapes in another
light: violet from behind and dark plastics that lean that way. `EDICION=app`
switches it on, and it needs its own render folder, because the names repeat.

```bash
export EDICION=app SALIDA=/tmp/panal-app/
blender -b -P design/piezas/app.py -- final llave,campana      # or `todas`
blender -b -P design/piezas/paisaje.py -- final bienvenida     # the welcome scene
python design/piezas/a_webp.py llave campana                   # to movil/public/piezas/
```

They travel inside the APK in two sizes, `<name>.webp` (400 px) and
`<name>-s.webp` (160 px), so weight matters: `movil/test/piezas.test.mjs` checks
that every drawing the app names is there, that none is left over and that all
together stay under 1.5 MB. The bee is an animated WebP made of its four wing
positions (`abeja0` to `abeja3`).

## Adding one

1. Write its function in `piezas.py` with `@pieza` on top. The function's name is
   the file's name.
2. Render it and pass it to WebP.
3. Add the name to `NombreDePieza` in `src/components/piezas/Pieza.tsx`, or to
   `NombrePieza` in `movil/src/componentes/Pieza.tsx` for the app.

Which drawing goes with each state of a job is decided in
`src/components/piezas/dibujos.ts` and `src/lib/estados.ts`, not here.
