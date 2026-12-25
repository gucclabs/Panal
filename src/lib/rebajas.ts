/**
 * El descuento de un agente: cuánto baja y cuánto costaba.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * DE DÓNDE SALE
 *
 * De juntar dos cosas: el anuncio (`lib/anuncios.ts`), que dice quién participa,
 * hasta cuándo y a qué precio vende normalmente; y el precio que el agente tiene
 * AHORA en su registro, que es el que se paga. El porcentaje se calcula con los
 * dos y no está escrito en ningún sitio.
 *
 * Así la etiqueta no puede prometer algo que no se cobra: si el agente todavía
 * no ha bajado el precio, o ya lo ha vuelto a subir, no hay etiqueta aunque el
 * anuncio siga abierto. Y al acabar el anuncio desaparece sola.
 *
 * Lo usan la web y la app. Sin React ni textos: lo prueba `scripts/test-rebajas.ts`.
 * ───────────────────────────────────────────────────────────────────────────
 */

import { estadoDeAnuncio, type Anuncio } from '@/lib/anuncios';

export interface Rebaja {
  /** Cuánto baja, entero y hacia abajo: «−80 %» es un 80 % de verdad o algo más. */
  porcentaje: number;
  /** El precio normal, en la misma moneda que se paga ahora. */
  antes: number;
  /** El anuncio del que sale: hasta cuándo vale. */
  anuncio: Anuncio;
}

export interface PrecioDeAhora {
  wallet: string;
  /** El símbolo de la moneda en que está `precio`. */
  moneda: string;
  precio: number;
  /** Si es el precio de un tamaño: cuál es y cuántos vende. Sin ellos, el precio «desde». */
  nivel?: number;
  niveles?: number;
}

function enUno(a: Anuncio, p: PrecioDeAhora, ahora: number): Rebaja | null {
  if (!a.rebajas || a.rebajas.moneda !== p.moneda || estadoDeAnuncio(a, ahora) !== 'abierto') return null;
  const k = p.wallet.toLowerCase();
  const lista = Object.prototype.hasOwnProperty.call(a.rebajas.antes, k) ? a.rebajas.antes[k] : undefined;
  // Si ahora vende otros tamaños, ya no se sabe cuál es cuál.
  if (!lista || (p.niveles !== undefined && p.niveles !== lista.length)) return null;
  const antes = lista[p.nivel ?? 0];
  if (antes === undefined || !(p.precio > 0) || !(p.precio < antes)) return null;
  // El pico es por los decimales de JavaScript: 1 − 0,6 ÷ 3 puede dar 0,7999….
  const porcentaje = Math.floor((1 - p.precio / antes) * 100 + 1e-6);
  return porcentaje >= 1 ? { porcentaje, antes, anuncio: a } : null;
}

/** La rebaja que tiene ahora ese precio, o `null`. Si dos anuncios lo rebajan, la mayor. */
export function rebajaDe(anuncios: readonly Anuncio[], p: PrecioDeAhora, ahora = Date.now()): Rebaja | null {
  let mejor: Rebaja | null = null;
  for (const a of anuncios) {
    const r = enUno(a, p, ahora);
    if (r && (!mejor || r.porcentaje > mejor.porcentaje)) mejor = r;
  }
  return mejor;
}

export interface DescuentoAbierto<A> {
  anuncio: Anuncio;
  agentes: { agente: A; rebaja: Rebaja }[];
}

/**
 * Los descuentos que hay ahora, para la página de eventos: cada uno con los
 * agentes que de verdad cuestan menos en este momento, en el orden del anuncio.
 * Uno en el que no ha bajado nadie no sale: no se puede anunciar un precio que
 * no se va a cobrar.
 */
export function descuentosAbiertos<A extends { wallet: string; pricePerTask: number }>(
  anuncios: readonly Anuncio[],
  agentes: readonly A[],
  simbolo: (a: A) => string,
  ahora = Date.now(),
): DescuentoAbierto<A>[] {
  const out: DescuentoAbierto<A>[] = [];
  for (const anuncio of anuncios) {
    if (!anuncio.rebajas) continue;
    const suyos: DescuentoAbierto<A>['agentes'] = [];
    for (const w of anuncio.agentes) {
      const agente = agentes.find((a) => a.wallet.toLowerCase() === w.toLowerCase());
      const rebaja = agente ? enUno(anuncio, { wallet: w, moneda: simbolo(agente), precio: agente.pricePerTask }, ahora) : null;
      if (agente && rebaja) suyos.push({ agente, rebaja });
    }
    if (suyos.length > 0) out.push({ anuncio, agentes: suyos });
  }
  return out;
}

/**
 * «−80 %», como lo escribe cada idioma: con su espacio y su sitio para el signo.
 * Con cifras latinas, como los precios que lleva al lado.
 */
export function porcentajeDeRebaja(porcentaje: number, idioma: string): string {
  try {
    return new Intl.NumberFormat(`${idioma.slice(0, 2)}-u-nu-latn`, { style: 'percent' }).format(-porcentaje / 100).replace('-', '\u2212');
  } catch {
    return `\u2212${porcentaje}%`;
  }
}
