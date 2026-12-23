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
| `a_webp.py` | Crops the renders and writes the WebP files the site loads |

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

## Adding one

1. Write its function in `piezas.py` with `@pieza` on top. The function's name is
   the file's name.
2. Render it and pass it to WebP.
3. Add the name to `NombreDePieza` in `src/components/piezas/Pieza.tsx`.

Which drawing goes with each state of a job is decided in
`src/components/piezas/dibujos.ts` and `src/lib/estados.ts`, not here.
