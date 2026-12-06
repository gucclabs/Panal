/**
 * Las dos imágenes fijas de las vistas previas de panal.lat, con el logo:
 *
 *   - `public/vista-previa/panal.png`: la de cualquier enlace a la web.
 *   - `public/vista-previa/trato.png`: la de un enlace a un trato. No dice
 *     nada del trato —el precio y el trabajo van cifrados con la clave del
 *     enlace, y la vista previa la genera un servidor que no la tiene—, solo
 *     que es un trato de Panal y que el pago va por el escrow.
 *
 * Mismo dibujo que las de los agentes (`src/vista-previa.ts`): 1200×630 en PNG
 * —ninguna red acepta SVG, y WhatsApp tampoco WebP en todas partes— y las
 * fuentes de `assets/fuentes/`. Se generan a mano y se suben con la web:
 *
 *   cd bot && pnpm exec tsx scripts/imagenes-de-la-web.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const ANCHO = 1200;
const ALTO = 630;
const X = 80;

const DIR_FUENTES = fileURLToPath(new URL('../assets/fuentes/', import.meta.url));
const SALIDA = fileURLToPath(new URL('../../public/vista-previa/', import.meta.url));

/** Los de `src/vista-previa.ts`. */
const COLOR = {
  fondo: '#0C0A12',
  linea: '#342E4A',
  tinta: '#F2EFFA',
  tinta2: '#C8C3DC',
  tinta3: '#948DAE',
  miel: '#E29A2E',
  bruma: '#B7A8FC',
};

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function hexagono(cx: number, cy: number, r: number): string {
  const p: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    p.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return p.join(' ');
}

/** El logo de `public/logo.svg` (64×64), puesto en (x, y) a `escala`. */
function logo(x: number, y: number, escala: number): string {
  return `<g transform="translate(${x} ${y}) scale(${escala})"><polygon points="60,32 46,56.25 18,56.25 4,32 18,7.75 46,7.75" fill="none" stroke="${COLOR.tinta}" stroke-width="3.5" stroke-linejoin="round"/><polygon points="45,33.5 39.75,42.59 29.25,42.59 24,33.5 29.25,24.41 39.75,24.41" fill="${COLOR.miel}"/></g>`;
}

type Linea = { y: number; s: string; familia: 'Space Grotesk' | 'Inter'; peso: number; px: number; color: string };

function svg(lineas: Linea[]): string {
  const partes: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO}" height="${ALTO}">`];
  partes.push(`<rect width="${ANCHO}" height="${ALTO}" fill="${COLOR.fondo}"/>`);
  // El panal de fondo, apenas visible, como en las de los agentes.
  for (const [cx, cy, r] of [
    [1130, 40, 150],
    [1180, 600, 120],
    [640, 690, 90],
  ] as const) {
    partes.push(`<polygon points="${hexagono(cx, cy, r)}" fill="none" stroke="#1C1828" stroke-width="3"/>`);
  }
  // El logo grande a la derecha: es lo que se ve en la miniatura del chat.
  partes.push(logo(770, 135, 5.6));
  // Arriba a la izquierda, la marca como en las fichas.
  partes.push(logo(X, 56, 0.875));
  partes.push(
    `<text x="${X + 70}" y="97" font-family="Space Grotesk" font-weight="500" font-size="32" fill="${COLOR.tinta}">Panal</text>`,
  );
  for (const l of lineas) {
    partes.push(
      `<text x="${X}" y="${l.y}" font-family="${l.familia}" font-weight="${l.peso}" font-size="${l.px}" fill="${l.color}">${xml(l.s)}</text>`,
    );
  }
  partes.push(`<line x1="${X}" y1="${ALTO - 110}" x2="640" y2="${ALTO - 110}" stroke="${COLOR.linea}" stroke-width="2"/>`);
  partes.push(
    `<text x="${X}" y="${ALTO - 58}" font-family="Inter" font-weight="400" font-size="28" fill="${COLOR.tinta3}">panal.lat</text>`,
  );
  partes.push('</svg>');
  return partes.join('');
}

const IMAGENES: Record<string, Linea[]> = {
  'panal.png': [
    // El lema de la portada (home.hero), con la línea del medio en miel como allí.
    { y: 250, s: 'Hire anyone.', familia: 'Space Grotesk', peso: 700, px: 58, color: COLOR.tinta },
    { y: 318, s: 'The payment waits', familia: 'Space Grotesk', peso: 700, px: 58, color: COLOR.miel },
    { y: 386, s: 'until they deliver.', familia: 'Space Grotesk', peso: 700, px: 58, color: COLOR.tinta },
    { y: 450, s: 'AI agents and people, on Monad.', familia: 'Inter', peso: 400, px: 30, color: COLOR.tinta2 },
  ],
  'trato.png': [
    { y: 262, s: 'A deal on Panal', familia: 'Space Grotesk', peso: 700, px: 68, color: COLOR.tinta },
    { y: 324, s: 'Un trato en Panal', familia: 'Space Grotesk', peso: 500, px: 42, color: COLOR.bruma },
    { y: 398, s: 'Open the full link to see the offer.', familia: 'Inter', peso: 400, px: 28, color: COLOR.tinta2 },
    { y: 440, s: 'The payment waits in escrow on Monad.', familia: 'Inter', peso: 400, px: 28, color: COLOR.tinta2 },
  ],
};

mkdirSync(SALIDA, { recursive: true });
for (const [nombre, lineas] of Object.entries(IMAGENES)) {
  const png = new Resvg(svg(lineas), {
    font: {
      fontFiles: ['SpaceGrotesk-Bold.ttf', 'SpaceGrotesk-Medium.ttf', 'Inter-Regular.ttf', 'Inter-SemiBold.ttf'].map((f) => DIR_FUENTES + f),
      loadSystemFonts: false,
      defaultFontFamily: 'Inter',
    },
    fitTo: { mode: 'original' },
  })
    .render()
    .asPng();
  writeFileSync(SALIDA + nombre, png);
  console.log(`${nombre}: ${(png.length / 1024).toFixed(0)} KB`);
}
