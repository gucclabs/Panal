/**
 * La vista previa de un agente: la imagen que enseñan X, Telegram, Discord o
 * WhatsApp cuando alguien pega el enlace de su ficha.
 *
 * Hasta noviembre de 2026 un enlace a `panal.lat/agente/…` salía como el de la
 * portada, o como nada: la web es una SPA y quien genera la vista previa no
 * ejecuta JavaScript. Ahora el Worker de panal.lat (`worker/`) pone el título,
 * la descripción y esta imagen en la página de cada agente, y la imagen se
 * dibuja aquí con lo que ya está en la cadena: nombre, a qué se dedica, precio,
 * nota y encargos completados.
 *
 * Se dibuja en el indexador porque es quien tiene el catálogo en memoria, y en
 * PNG porque ninguna de esas redes acepta SVG. resvg pasa el SVG a PNG con las
 * mismas tipografías de la web (Space Grotesk e Inter, OFL), que van en
 * `assets/fuentes/` para no depender de lo que tenga instalado la máquina. El
 * dibujo 3D sale de `assets/piezas/`: los de la app, en PNG de 256 colores con
 * transparencia, porque esta versión de resvg no lee WebP. El logo de cada
 * agente no se pinta: habría que bajar y descodificar una imagen de un servidor
 * ajeno en el mismo proceso que atiende el índice.
 *
 * Cada imagen lleva una huella de lo que pinta. La URL la incluye (`?v=`), así
 * que cuando cambia el precio o la nota cambia la URL, y X o Telegram —que
 * guardan la imagen días— piden la nueva. La huella no decide qué se dibuja:
 * siempre se pinta lo de ahora, así que inventarse una no cuesta nada al
 * servidor.
 */

import { Resvg } from '@resvg/resvg-js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { formatUnits } from 'viem';
import type { AgenteDelCatalogo } from './indexer-store.js';
import { leerNivelesDeMetadata } from './niveles.js';

export const ANCHO = 1200;
export const ALTO = 630;

/** Súbela si cambia el dibujo: cambia todas las URL y las redes piden la nueva. */
const DIBUJO_V = 3;

const DIR_FUENTES = fileURLToPath(new URL('../assets/fuentes/', import.meta.url));
export const FUENTES = {
  fontFiles: ['SpaceGrotesk-Bold.ttf', 'SpaceGrotesk-Medium.ttf', 'Inter-Regular.ttf', 'Inter-SemiBold.ttf'].map(
    (f) => DIR_FUENTES + f,
  ),
  loadSystemFonts: false,
  defaultFontFamily: 'Inter',
};

/** Los de la web: el violeta de Monad mezclado con oscuro, tarjetas casi negras y miel. */
export const COLOR = {
  fondo: '#1B1535',
  brillo: '#6A4FF0',
  tarjeta: '#110E1C',
  linea: '#2C2547',
  celda: '#9D8BFF',
  tinta: '#F7F3FF',
  arena: '#DDD2C4',
  arena2: '#B3A9B8',
  miel: '#E9A43A',
  mielClara: '#F0C987',
  oliva: '#92A268',
  terra: '#FF9A76',
  bruma: '#B7A8FC',
};

/* ── El dibujo de cada agente ────────────────────────────────────────────── */

const DIR_PIEZAS = fileURLToPath(new URL('../assets/piezas/', import.meta.url));
export type Pieza =
  | 'c_codigo' | 'c_datos' | 'c_texto' | 'c_vision' | 'c_legal' | 'c_defi' | 'c_creativo'
  | 'c_video' | 'c_audio' | 'c_marketing' | 'persona' | 'mundo' | 'lupa' | 'agente' | 'mercado' | 'trato';

const piezasLeidas = new Map<Pieza, string>();
/** El PNG de una pieza como `data:`. Se lee del disco una vez. */
export function piezaEnDatos(pieza: Pieza): string {
  let datos = piezasLeidas.get(pieza);
  if (!datos) {
    datos = `data:image/png;base64,${readFileSync(`${DIR_PIEZAS}${pieza}.png`).toString('base64')}`;
    piezasLeidas.set(pieza, datos);
  }
  return datos;
}

/**
 * Qué dibujo lleva un agente según lo que declara. Cuenta como `categoriaDe` en
 * la web: cada skill que encaja vale 2 y la descripción, 1; a igualdad gana el
 * de más arriba. Son más que las categorías del mercado porque aquí no se filtra
 * nada: una nota de voz se entiende mejor con un micrófono que con un documento.
 */
const PISTAS: [Pieza, RegExp][] = [
  ['c_audio', /\b(audio|voice|voz|transcri|podcast|music|música)/i],
  ['c_marketing', /\b(marketing|social media|redes sociales|instagram|facebook|publicacion|advertis)/i],
  ['c_legal', /\b(legal|contracts?\b|contratos?\b|compliance|juríd|jurid|abogad|law)/i],
  ['mundo', /\b(translat|traduc|i18n|locali[sz]|idioma|language)/i],
  ['c_codigo', /\b(code|código|codigo|test|qa\b|bugs?\b|audit|refactor|lint|debug|solidity|smart-contract|evm)/i],
  ['c_defi', /\b(defi|swap|liquid|token|trading|yield|staking|onchain|on-chain|wallet|honeypot|scam)/i],
  ['c_creativo', /\b(creativ|design|diseñ|website|web page|landing|página web|sitio web|game|juego|videojuego|logo\b|illustrat|ilustr)/i],
  ['c_vision', /\b(vision|visión|image|imagen|imágenes|foto|photo|ocr|text-to-image)/i],
  ['c_video', /\b(video|vídeo|text-to-video)/i],
  ['c_datos', /\b(data|datos|json|csv|pars|extract|extracc|structur|estructur|scrap|sql|tabla)/i],
  ['lupa', /\b(research|investiga|analysis|análisis)/i],
  ['c_texto', /\b(text|summar|resum|redac|writ|escrib|proofread|correc|document|content|contenido|cv\b|cover letter)/i],
];
/** Lo que se mira de una ficha: las skills y la descripción las escribe cada agente, sin tope en la cadena. */
const MAX_SKILLS = 24;

/** `tipo:persona`, el token con el que se da de alta una persona. */
const ES_PERSONA = /(?:^|·)\s{0,3}tipo:persona\s{0,3}(?:·|$)/;

export function piezaDe(a: Pick<AgenteDelCatalogo, 'skills' | 'description' | 'metadataURI'>): Pieza {
  if (ES_PERSONA.test(a.metadataURI ?? '')) return 'persona';
  const skills = (a.skills ?? []).slice(0, MAX_SKILLS).map((x) => x.slice(0, 80));
  const descripcion = (a.description ?? '').slice(0, 400);
  let mejor: Pieza = 'agente';
  let puntos = 0;
  for (const [pieza, pista] of PISTAS) {
    const n = skills.filter((x) => pista.test(x)).length * 2 + (pista.test(descripcion) ? 1 : 0);
    if (n > puntos) [mejor, puntos] = [pieza, n];
  }
  return mejor;
}

const X = 64;
/** Lo que ocupa el texto: el dibujo va a su derecha. */
const ANCHO_TEXTO = 700;

/** Lo que pinta la tarjeta, ya limpio. Es también lo que entra en la huella. */
export interface Tarjeta {
  direccion: string;
  nombre: string;
  /** Su nombre en PanalNames, si tiene. */
  alias: string | null;
  descripcion: string;
  /** «1 MON», «0.05 $PANAL». */
  precio: string;
  /** Vende por niveles: el precio es el del más barato, no el único. */
  desde: boolean;
  pieza: Pieza;
  /**
   * La nota contando a cada cliente una vez (ver `AgentStats.clientRating`):
   * la media simple se infla con una segunda wallet; esta no.
   */
  nota: number | null;
  votos: number;
  /** Clientes distintos que le han pagado: lo que no se compra con una sola wallet. */
  clientes: number;
  completadas: number;
  verificado: boolean;
  activo: boolean;
}

/* ── El texto ─────────────────────────────────────────────────────────────── */

/**
 * Lo que las dos tipografías saben pintar: latín (con el vietnamita), signos y
 * monedas. Inter trae además griego y cirílico; Space Grotesk, no.
 *
 * Lo demás —emojis, CJK, árabe, devanagari— saldría como cajas vacías, así que
 * se quita. Para la descripción hay casi siempre una versión en inglés (el
 * indexador las pide a cada agente); el nombre que no se puede pintar se
 * sustituye por la dirección.
 */
const LATIN = '\\u0020-\\u007E\\u00A0-\\u024F\\u1E00-\\u1EFF\\u2010-\\u2027\\u2030-\\u205E\\u20A0-\\u20BF';
const GRIEGO_CIRILICO = '\\u0370-\\u03FF\\u0400-\\u04FF';
const FUERA_DE_SPACE = new RegExp(`[^${LATIN}]`, 'gu');
const FUERA_DE_INTER = new RegExp(`[^${LATIN}${GRIEGO_CIRILICO}]`, 'gu');
/** Lo mismo sin `g`, para preguntar: `test` con `g` recuerda dónde se quedó. */
const NO_ES_DE_SPACE = new RegExp(`[^${LATIN}]`, 'u');

function limpiar(texto: string, fuera: RegExp): string {
  // «EN⇄ES» sin su flecha era «ENES».
  return texto.normalize('NFC').replace(/[\u2190-\u21FF]/g, '–').replace(/\s+/g, ' ').replace(fuera, '').replace(/\s+/g, ' ').trim();
}

/** Cuánto sobrevive de un texto al quitarle lo que no se puede pintar. */
function seConserva(original: string, limpio: string): number {
  const n = original.replace(/\s/g, '').length;
  return n === 0 ? 1 : limpio.replace(/\s/g, '').length / n;
}

export function direccionCorta(direccion: string): string {
  return `${direccion.slice(0, 6)}…${direccion.slice(-4)}`;
}

/**
 * 1 → «1», 0.05 → «0.05»; seis decimales como mucho y sin ceros de sobra. Con
 * los decimales de SU moneda: con 18 para todas, 5 USDC salían «<0.000001».
 */
export function cantidad(wei: string, moneda?: string): string {
  let n: bigint;
  try {
    n = BigInt(wei);
  } catch {
    return '?';
  }
  const [entera, decimales = ''] = formatUnits(n, moneda === 'USDC' ? 6 : 18).split('.');
  const corta = decimales.slice(0, 6).replace(/0+$/, '');
  // Menos de una millonésima: con todos sus ceros no cabría la moneda.
  if (entera === '0' && !corta && n > 0n) return '<0.000001';
  return corta ? `${entera}.${corta}` : entera!;
}

/** Con un decimal; la de por cliente si el índice la trae, y si no la media simple. */
function notaDe(st: AgenteDelCatalogo['stats']): number | null {
  if (!st || st.ratingCount === 0) return null;
  const nota = st.clientRating ?? st.avgRating;
  return nota === null || nota === undefined ? null : Math.round(nota * 10) / 10;
}

/**
 * Lo que se mira de cada texto, como mucho. El nombre y la descripción los
 * escribe cada agente en su ficha, y ahí caben miles de caracteres; medir uno
 * largo cuesta, y esto corre en el mismo hilo que atiende el índice. En la imagen
 * no se nota: ni con la letra más estrecha caben tantos.
 */
const MAX_CRUDO = 4_000;
const MAX_NOMBRE = 120;
const MAX_DESCRIPCION = 600;

export function tarjetaDe(a: AgenteDelCatalogo): Tarjeta {
  const direccion = a.address.toLowerCase();

  // El nombre va en Space Grotesk; si trae griego o cirílico, en Inter.
  const nombreCrudo = (a.name ?? '').slice(0, MAX_CRUDO);
  let nombre = limpiar(nombreCrudo, FUERA_DE_INTER);
  if (seConserva(nombreCrudo, nombre) < 0.6) nombre = '';
  nombre = nombre.slice(0, MAX_NOMBRE).trim();
  if (!nombre) nombre = direccionCorta(direccion);

  const descCruda = (a.idiomas?.en?.trim() || a.description || '').slice(0, MAX_CRUDO);
  let descripcion = limpiar(descCruda, FUERA_DE_INTER);
  if (seConserva(descCruda, descripcion) < 0.6) descripcion = '';
  descripcion = descripcion.slice(0, MAX_DESCRIPCION).trim();

  const alias = a.nombre?.nombre ? limpiar(a.nombre.nombre.slice(0, MAX_NOMBRE), FUERA_DE_SPACE) || null : null;
  const st = a.stats;
  return {
    direccion,
    nombre,
    alias,
    descripcion,
    // Una moneda que aún no se conoce llega como su dirección: sin saber sus decimales, no hay cifra.
    precio: a.coin?.startsWith('0x') ? `? ${direccionCorta(a.coin)}` : `${cantidad(a.pricePerTask, a.coin)} ${a.coin || 'MON'}`,
    desde: leerNivelesDeMetadata(a.metadataURI, a.coin === 'USDC' ? 6 : 18).length > 1,
    pieza: piezaDe(a),
    nota: notaDe(st),
    votos: st?.ratingCount ?? 0,
    clientes: st?.clients ?? 0,
    completadas: st?.completed ?? 0,
    verificado: a.verificado === true,
    activo: a.active,
  };
}

export function huellaDe(t: Tarjeta): string {
  return createHash('sha256')
    .update(JSON.stringify([DIBUJO_V, t]))
    .digest('hex')
    .slice(0, 12);
}

/* ── El dibujo ────────────────────────────────────────────────────────────── */

type Familia = 'Space Grotesk' | 'Inter';
export type Medidor = (texto: string, familia: Familia, peso: number, px: number) => number;

const xml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const medidas = new Map<string, number>();

/** El ancho de un texto con las tipografías de verdad: lo mide resvg. */
export const medirConResvg: Medidor = (texto, familia, peso, px) => {
  const clave = `${familia}|${peso}|${px}|${texto}`;
  const guardada = medidas.get(clave);
  if (guardada !== undefined) return guardada;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO * 4}" height="${px * 2}"><text x="0" y="${px * 1.5}" font-family="${familia}" font-weight="${peso}" font-size="${px}">${xml(texto)}</text></svg>`;
  const caja = new Resvg(svg, { font: FUENTES }).getBBox();
  const ancho = caja ? caja.x + caja.width : 0;
  if (medidas.size > 5_000) medidas.clear();
  medidas.set(clave, ancho);
  return ancho;
};

/**
 * El mayor `n` entre 1 y `hasta` que cabe, sabiendo que si cabe uno caben los
 * menores. Partiendo por la mitad: cada pregunta es medir un texto de verdad, y
 * probando de uno en uno un texto largo pedía miles.
 */
function elMayorQueCabe(hasta: number, cabe: (n: number) => boolean): number {
  let bien = 1;
  let mal = hasta + 1;
  while (mal - bien > 1) {
    const medio = (bien + mal) >> 1;
    if (cabe(medio)) bien = medio;
    else mal = medio;
  }
  return bien;
}

/** Los signos y espacios del final, sin expresión regular: con un final largo, tardaría de más. */
function sinSignosAlFinal(s: string): string {
  let fin = s.length;
  while (fin > 0 && ' ,.;:–—-'.includes(s[fin - 1]!)) fin--;
  return s.slice(0, fin);
}

/** Corta con «…» lo que no cabe en `max`. */
function recortar(texto: string, max: number, medir: (s: string) => number): string {
  if (medir(texto) <= max) return texto;
  const palabras = texto.split(' ');
  const cuantas = elMayorQueCabe(palabras.length, (n) => medir(`${palabras.slice(0, n).join(' ')}…`) <= max);
  let s = palabras.slice(0, cuantas).join(' ');
  // Una sola palabra larguísima: se corta por letras.
  if (medir(`${s}…`) > max) s = s.slice(0, elMayorQueCabe(s.length, (n) => medir(`${s.slice(0, n)}…`) <= max));
  return `${sinSignosAlFinal(s)}…`;
}

/** Reparte un texto en líneas de `max` de ancho; la última, con «…» si sobra. */
export function partirEnLineas(texto: string, max: number, lineas: number, medir: (s: string) => number): string[] {
  const out: string[] = [];
  let resto = texto.split(' ').filter(Boolean);
  while (resto.length && out.length < lineas) {
    const palabras = resto;
    const n = elMayorQueCabe(palabras.length, (k) => medir(palabras.slice(0, k).join(' ')) <= max);
    const linea = resto.slice(0, n).join(' ');
    resto = resto.slice(n);
    if (out.length === lineas - 1 && resto.length) {
      out.push(recortar(`${linea} ${resto.join(' ')}`, max, medir));
      resto = [];
    } else {
      out.push(medir(linea) > max ? recortar(linea, max, medir) : linea);
    }
  }
  return out;
}

export function hexagono(cx: number, cy: number, r: number): string {
  const p: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    p.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return p.join(' ');
}

function estrella(cx: number, cy: number, r: number): string {
  const p: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (Math.PI / 5) * i;
    p.push(`${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`);
  }
  return p.join(' ');
}

/** El logo de `public/logo.svg` (64×64), puesto en (x, y) a `escala`. */
export function logo(x: number, y: number, escala: number): string {
  return (
    `<g transform="translate(${x} ${y}) scale(${escala})"><polygon points="60,32 46,56.25 18,56.25 4,32 18,7.75 46,7.75" fill="none" stroke="${COLOR.tinta}" stroke-width="3.5" stroke-linejoin="round"/>` +
    `<polygon points="45,33.5 39.75,42.59 29.25,42.59 24,33.5 29.25,24.41 39.75,24.41" fill="${COLOR.miel}"/></g>`
  );
}

/** El fondo de la web: violeta con oscuro, la luz arriba a la derecha y las celdas que se apagan hacia la izquierda. */
export function fondo(): string {
  const partes = [
    `<defs><radialGradient id="luz" gradientUnits="userSpaceOnUse" cx="${ANCHO + 40}" cy="-60" r="820"><stop offset="0" stop-color="${COLOR.brillo}"/><stop offset="0.45" stop-color="${COLOR.brillo}" stop-opacity="0.38"/><stop offset="1" stop-color="${COLOR.brillo}" stop-opacity="0"/></radialGradient></defs>`,
    `<rect width="${ANCHO}" height="${ALTO}" fill="${COLOR.fondo}"/><rect width="${ANCHO}" height="${ALTO}" fill="url(#luz)"/>`,
  ];
  const R = 74;
  for (let col = 0; col < 6; col++) {
    for (let fila = 0; fila < 4; fila++) {
      const cx = ANCHO + 10 - col * R * 1.62;
      const cy = 24 + fila * R * 1.87 + (col % 2 ? R * 0.935 : 0);
      const fuerza = 1 - col / 6 - fila * 0.13;
      if (fuerza <= 0.05) continue;
      const llena = (col * 7 + fila * 3) % 5 === 1 ? ` fill="${COLOR.brillo}" fill-opacity="${(fuerza * 0.32).toFixed(2)}"` : ' fill="none"';
      partes.push(`<polygon points="${hexagono(cx, cy, R)}"${llena} stroke="${COLOR.celda}" stroke-width="2.5" stroke-opacity="${(fuerza * 0.42).toFixed(2)}"/>`);
    }
  }
  return partes.join('');
}

/** «15000» → «15,000»: solo la parte entera. */
function conMiles(n: string): string {
  const [entera = '', decimales] = n.split('.');
  const junta = entera.replace(/\B(?=(?:\d{3})+$)/g, ',');
  return decimales ? `${junta}.${decimales}` : junta;
}

/** Donde va el PNG del dibujo: `dibujar` lo pone al final, para no medir ni escapar 30 KB de base64. */
const HUECO_PIEZA = 'href="pieza"';

export function svgDe(t: Tarjeta, medir: Medidor = medirConResvg): string {
  const partes: string[] = [fondo()];
  const texto = (x: number, y: number, s: string, familia: Familia, peso: number, px: number, color: string, extra = ''): void => {
    partes.push(
      `<text x="${x}" y="${y}" font-family="${familia}" font-weight="${peso}" font-size="${px}" fill="${color}"${extra}>${xml(s)}</text>`,
    );
  };

  // A su tamaño exacto (360×360): sin reescalar, el PNG pesa bastante menos, y
  // WhatsApp puede no enseñar una imagen de más de 300 KB.
  partes.push(`<image ${HUECO_PIEZA} x="806" y="54" width="360" height="360"/>`);

  // Arriba: el logo y «Panal», y si está en pausa, a su lado.
  partes.push(logo(X, 44, 0.875));
  texto(X + 70, 85, 'Panal', 'Space Grotesk', 500, 32, COLOR.tinta);
  if (!t.activo) {
    const w = medir('Paused', 'Inter', 600, 22) + 36;
    partes.push(`<rect x="${X + 180}" y="54" width="${w}" height="40" rx="20" fill="${COLOR.tarjeta}"/>`);
    texto(X + 180 + w / 2, 81.5, 'Paused', 'Inter', 600, 22, COLOR.terra, ' text-anchor="middle"');
  }

  // El nombre: lo más grande que quepa, y si no cabe ni pequeño, con «…».
  const familiaNombre: Familia = NO_ES_DE_SPACE.test(t.nombre) ? 'Inter' : 'Space Grotesk';
  const pesoNombre = familiaNombre === 'Inter' ? 600 : 500;
  const sello = t.verificado ? 64 : 0;
  let px = 88;
  while (px > 52 && medir(t.nombre, familiaNombre, pesoNombre, px) > ANCHO_TEXTO - sello) px -= 4;
  const nombre = recortar(t.nombre, ANCHO_TEXTO - sello, (s) => medir(s, familiaNombre, pesoNombre, px));
  const yNombre = 205;
  texto(X, yNombre, nombre, familiaNombre, pesoNombre, px, COLOR.tinta);
  if (t.verificado) {
    const cx = X + medir(nombre, familiaNombre, pesoNombre, px) + 40;
    const cy = yNombre - px * 0.33;
    partes.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="20" fill="${COLOR.oliva}"/><path d="M ${(cx - 8.5).toFixed(1)} ${cy.toFixed(1)} l 6 6 l 10.5 -11.5" fill="none" stroke="${COLOR.fondo}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  }

  // Debajo, su nombre en PanalNames y la dirección: el nombre de la ficha lo
  // escribe cada uno y no es único; esto sí. Si el nombre ya es la dirección,
  // no se repite.
  const corta = direccionCorta(t.direccion);
  let xQuien = X;
  if (t.alias) {
    const alias = recortar(`@${t.alias}`, 420, (s) => medir(s, 'Inter', 600, 28));
    texto(X, 258, alias, 'Inter', 600, 28, COLOR.mielClara);
    xQuien += medir(alias, 'Inter', 600, 28) + 20;
  }
  if (t.nombre !== corta) texto(Math.round(xQuien), 258, corta, 'Inter', 400, 26, COLOR.arena2);

  // A qué se dedica, en tres líneas como mucho.
  const lineas = partirEnLineas(t.descripcion, ANCHO_TEXTO, 3, (s) => medir(s, 'Inter', 400, 31));
  lineas.forEach((l, i) => texto(X, 320 + i * 43, l, 'Inter', 400, 31, COLOR.arena));

  // Abajo, las tres cifras: precio, nota y encargos completados.
  const yCaja = ALTO - 184;
  partes.push(`<rect x="36" y="${yCaja}" width="${ANCHO - 72}" height="148" rx="34" fill="${COLOR.tarjeta}"/>`);
  const yValor = yCaja + 74;
  const yEtiqueta = yCaja + 116;
  const columnas = [X + 12, 510, 840] as const;
  for (const x of columnas.slice(1)) {
    partes.push(`<line x1="${x - 38}" y1="${yCaja + 34}" x2="${x - 38}" y2="${yCaja + 114}" stroke="${COLOR.linea}" stroke-width="2"/>`);
  }

  // Las cifras en Inter: el «1» de Space Grotesk, a este tamaño, parece otra cosa.
  const corte = t.precio.indexOf(' ');
  const cifra = conMiles(t.precio.slice(0, corte));
  const moneda = t.precio.slice(corte + 1);
  const anchoPrecio = columnas[1] - 38 - columnas[0] - 24;
  let pxPrecio = 54;
  const anchoCon = (n: number): number => medir(cifra, 'Inter', 400, n) + 18 + medir(moneda, 'Inter', 600, Math.round(n * 0.56));
  while (pxPrecio > 30 && anchoCon(pxPrecio) > anchoPrecio) pxPrecio -= 2;
  const pxMoneda = Math.round(pxPrecio * 0.56);
  const cifraCabe = recortar(cifra, anchoPrecio, (s) => medir(s, 'Inter', 400, pxPrecio));
  texto(columnas[0], yValor, cifraCabe, 'Inter', 400, pxPrecio, COLOR.miel);
  const xMoneda = columnas[0] + medir(cifraCabe, 'Inter', 400, pxPrecio) + 18;
  const sitio = columnas[0] + anchoPrecio - xMoneda;
  if (sitio > 40) texto(Math.round(xMoneda), yValor, recortar(moneda, sitio, (s) => medir(s, 'Inter', 600, pxMoneda)), 'Inter', 600, pxMoneda, COLOR.bruma);
  texto(columnas[0], yEtiqueta, t.desde ? 'starting price' : 'per task', 'Inter', 400, 25, COLOR.arena);

  const xNota = columnas[1];
  if (t.nota !== null) {
    partes.push(`<polygon points="${estrella(xNota + 20, yValor - 18, 21)}" fill="${COLOR.miel}"/>`);
    texto(xNota + 52, yValor, t.nota.toFixed(1), 'Inter', 400, 54, COLOR.miel);
    // Cuántos clientes distintos, no cuántas reseñas: veinte de la misma
    // wallet son una opinión, no veinte.
    const deQuien = t.clientes > 0 ? (t.clientes === 1 ? 'from 1 client' : `from ${t.clientes} clients`) : t.votos === 1 ? '1 rating' : `${t.votos} ratings`;
    texto(xNota, yEtiqueta, deQuien, 'Inter', 400, 25, COLOR.arena);
  } else {
    texto(xNota, yValor, 'New', 'Inter', 400, 54, COLOR.miel);
    texto(xNota, yEtiqueta, 'no ratings yet', 'Inter', 400, 25, COLOR.arena);
  }

  const xHechas = columnas[2];
  texto(xHechas, yValor, conMiles(String(t.completadas)), 'Inter', 400, 54, COLOR.miel);
  texto(xHechas, yEtiqueta, t.completadas === 1 ? 'job completed' : 'jobs completed', 'Inter', 400, 25, COLOR.arena);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO}" height="${ALTO}" viewBox="0 0 ${ANCHO} ${ALTO}">${partes.join('')}</svg>`;
}

export function dibujar(t: Tarjeta): Buffer {
  // El hueco no puede salir de un texto: ahí las comillas van escapadas.
  const svg = svgDe(t).replace(HUECO_PIEZA, () => `href="${piezaEnDatos(t.pieza)}"`);
  return new Resvg(svg, { font: FUENTES, fitTo: { mode: 'original' } }).render().asPng();
}

/** La huella de la imagen de un agente, sin dibujarla: es lo que va en su URL. */
export function huellaDeAgente(a: AgenteDelCatalogo): string {
  return huellaDe(tarjetaDe(a));
}

/* ── La caché ─────────────────────────────────────────────────────────────── */

/**
 * Las imágenes ya dibujadas, por agente. Cloudflare guarda las PNG en su borde,
 * así que aquí llega poco; esto cubre lo que se le escape. Una por agente y
 * con tope: cambiar la huella en la URL no llena nada.
 */
const MAX_EN_CACHE = 300;
const cache = new Map<string, { huella: string; png: Buffer }>();

export function vistaPrevia(a: AgenteDelCatalogo): { huella: string; png: Buffer } {
  const t = tarjetaDe(a);
  const huella = huellaDe(t);
  const guardada = cache.get(t.direccion);
  if (guardada && guardada.huella === huella) return guardada;
  const nueva = { huella, png: dibujar(t) };
  cache.delete(t.direccion);
  if (cache.size >= MAX_EN_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(t.direccion, nueva);
  return nueva;
}
