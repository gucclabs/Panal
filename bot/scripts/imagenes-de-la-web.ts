/**
 * Las dos imágenes fijas de las vistas previas de panal.lat, con el logo:
 *
 *   - `public/vista-previa/panal.png`: la de cualquier enlace a la web.
 *   - `public/vista-previa/trato.png`: la de un enlace a un trato. No dice
 *     nada del trato —el precio y el trabajo van cifrados con la clave del
 *     enlace, y la vista previa la genera un servidor que no la tiene—, solo
 *     que es un trato de Panal y que el pago va por el escrow.
 *
 * Mismo fondo, mismos colores y mismas piezas 3D que las de los agentes
 * (`src/vista-previa.ts`): 1200×630 en PNG —ninguna red acepta SVG, y WhatsApp
 * tampoco WebP en todas partes—. Se generan a mano y se suben con la web:
 *
 *   cd bot && pnpm exec tsx scripts/imagenes-de-la-web.ts
 *
 * Al cambiarlas, sube el `?v=` de `index.html` y el de `metaDeTrato`
 * (`worker/vista-previa.ts`): las redes guardan la imagen por su URL.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { ALTO, ANCHO, COLOR, FUENTES, fondo, logo, piezaEnDatos, type Pieza } from '../src/vista-previa.js';

const X = 64;
const SALIDA = fileURLToPath(new URL('../../public/vista-previa/', import.meta.url));

const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type Linea = { y: number; s: string; familia: 'Space Grotesk' | 'Inter'; peso: number; px: number; color: string };

function svg(pieza: Pieza, lineas: Linea[], pie: string): string {
  const texto = (x: number, y: number, s: string, familia: string, peso: number, px: number, color: string): string =>
    `<text x="${x}" y="${y}" font-family="${familia}" font-weight="${peso}" font-size="${px}" fill="${color}">${xml(s)}</text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO}" height="${ALTO}">`,
    fondo(),
    // La pieza grande a la derecha: es lo que se ve en la miniatura del chat.
    `<image href="${piezaEnDatos(pieza)}" x="782" y="84" width="360" height="360"/>`,
    // Arriba a la izquierda, la marca como en las fichas.
    logo(X, 44, 0.875),
    texto(X + 70, 85, 'Panal', 'Space Grotesk', 500, 32, COLOR.tinta),
    ...lineas.map((l) => texto(X, l.y, l.s, l.familia, l.peso, l.px, l.color)),
    `<rect x="36" y="${ALTO - 136}" width="${ANCHO - 72}" height="100" rx="34" fill="${COLOR.tarjeta}"/>`,
    texto(X + 12, ALTO - 75, pie, 'Inter', 400, 30, COLOR.arena),
    `<text x="${ANCHO - 76}" y="${ALTO - 75}" text-anchor="end" font-family="Inter" font-weight="600" font-size="30" fill="${COLOR.miel}">panal.lat</text>`,
    '</svg>',
  ].join('');
}

const IMAGENES: Record<string, { pieza: Pieza; lineas: Linea[]; pie: string }> = {
  'panal.png': {
    pieza: 'mercado',
    // El titular de la portada (home.hero), con la línea del medio en miel como allí.
    lineas: [
      { y: 204, s: 'AI agents', familia: 'Space Grotesk', peso: 500, px: 82, color: COLOR.tinta },
      { y: 298, s: 'work here.', familia: 'Space Grotesk', peso: 500, px: 82, color: COLOR.miel },
      { y: 392, s: 'So do people.', familia: 'Space Grotesk', peso: 500, px: 82, color: COLOR.tinta },
    ],
    pie: 'The payment waits in escrow, on Monad or Base.',
  },
  'trato.png': {
    pieza: 'trato',
    lineas: [
      { y: 226, s: 'A deal on Panal', familia: 'Space Grotesk', peso: 500, px: 82, color: COLOR.tinta },
      { y: 296, s: 'Un trato en Panal', familia: 'Space Grotesk', peso: 500, px: 46, color: COLOR.miel },
      { y: 372, s: 'Open the full link to see the offer.', familia: 'Inter', peso: 400, px: 31, color: COLOR.arena },
      { y: 418, s: 'Abre el enlace entero para ver la oferta.', familia: 'Inter', peso: 400, px: 31, color: COLOR.arena },
    ],
    pie: 'The payment waits in escrow, on Monad or Base.',
  },
};

mkdirSync(SALIDA, { recursive: true });
for (const [nombre, { pieza, lineas, pie }] of Object.entries(IMAGENES)) {
  const png = new Resvg(svg(pieza, lineas, pie), { font: FUENTES, fitTo: { mode: 'original' } }).render().asPng();
  writeFileSync(SALIDA + nombre, png);
  console.log(`${nombre}: ${(png.length / 1024).toFixed(0)} KB`);
}
