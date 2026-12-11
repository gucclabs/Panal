/**
 * Panal — en qué monedas se puede contratar a un agente, y por cuánto.
 *
 * Dos fuentes, por orden:
 *   1. El registro (PanalRegistryV2): un precio y una moneda, MON o $PANAL, y
 *      los niveles de su ficha en esa moneda. Es lo que los agentes ya
 *      comprueban, así que en esa moneda manda siempre.
 *   2. PanalPrices (v2.5, 24-nov-2026): listas de precios por moneda, la i de
 *      cada una para el nivel i de la ficha. Solo añade monedas: la del
 *      registro no se toca.
 *
 * Una lista de PanalPrices solo vale si cuadra con los niveles: tantos precios
 * como niveles en la cadena, o uno solo si el agente no tiene niveles. Un
 * precio que cae en otro nivel es peor que no ofrecer la moneda (lo dice el
 * propio contrato). Con niveles que solo están en la tarjeta del bot tampoco
 * se ofrece: esos niveles no tienen orden fijo en la cadena.
 */

import { formatUnits, type Address } from 'viem';
import {
  NATIVE_CURRENCY,
  PANAL_TOKEN_ADDRESS,
  USDC_BASE_ADDRESS,
  USDC_TOKEN_ADDRESS,
  activeChain,
  decimalesDe,
  simboloEn,
} from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import type { Agent, PrecioEnOtraMoneda } from '@/data/agents';

/** Lo que devuelve `getAllPrices(agente)` de PanalPrices. */
export interface PreciosPorMoneda {
  mon: readonly bigint[];
  panal: readonly bigint[];
  usdc: readonly bigint[];
}

/** La lista de una moneda. */
export function listaDe(p: PreciosPorMoneda, currency: string): readonly bigint[] {
  const c = currency.toLowerCase();
  // En Base, la primera lista de PanalPrices es la de ETH (su nativa), y la de
  // $PANAL va vacía: el mismo contrato, otra cadena.
  if (c === NATIVE_CURRENCY.toLowerCase()) return p.mon;
  if (c === PANAL_TOKEN_ADDRESS.toLowerCase()) return p.panal;
  if (c === USDC_TOKEN_ADDRESS.toLowerCase() || c === USDC_BASE_ADDRESS.toLowerCase()) return p.usdc;
  return [];
}

export interface DatosDelAgente {
  /** La moneda del registro. */
  registro: Address;
  /** PanalPrices, o null si no se pudo leer (entonces solo la del registro). */
  precios: PreciosPorMoneda | null;
  /** Cuántos niveles hay en la ficha de la cadena. */
  nivelesEnCadena: number;
  /** Cuántos niveles se enseñan (los de la cadena, o los de la tarjeta si no hay). */
  nivelesVisibles: number;
}

/** Si la lista de PanalPrices de una moneda se puede usar con estos niveles. */
function listaUsable(lista: readonly bigint[], d: DatosDelAgente): boolean {
  if (lista.length === 0 || lista.some((x) => x <= 0n)) return false;
  if (d.nivelesEnCadena > 0) return lista.length === d.nivelesEnCadena;
  // Sin niveles en la cadena: un precio, y solo si tampoco hay de tarjeta.
  return d.nivelesVisibles === 0 && lista.length === 1;
}

/** Las monedas en que se puede contratar, la del registro primero. */
export function monedasParaContratar(d: DatosDelAgente, cadena: number = activeChain.id): Address[] {
  const out: Address[] = [d.registro];
  if (!d.precios) return out;
  const candidatas: Address[] =
    cadena === CADENA_BASE ? [NATIVE_CURRENCY, USDC_BASE_ADDRESS] : [NATIVE_CURRENCY, PANAL_TOKEN_ADDRESS as Address, USDC_TOKEN_ADDRESS];
  for (const c of candidatas) {
    if (c.toLowerCase() === d.registro.toLowerCase()) continue;
    if (listaUsable(listaDe(d.precios, c), d)) out.push(c);
  }
  return out;
}

/**
 * Lo que se bloquea en `moneda` por el nivel `nivel` (índice; 0 sin niveles).
 * En la moneda del registro, `precioRegistro` (el del nivel elegido o el del
 * registro). En otra, el de PanalPrices; null si esa moneda no vale.
 */
export function importeEn(
  d: DatosDelAgente,
  moneda: string,
  nivel: number,
  precioRegistro: bigint,
): bigint | null {
  if (moneda.toLowerCase() === d.registro.toLowerCase()) return precioRegistro;
  if (!d.precios) return null;
  const lista = listaDe(d.precios, moneda);
  if (!listaUsable(lista, d)) return null;
  return lista[Math.max(0, Math.min(nivel, lista.length - 1))] ?? null;
}

/** Los mínimos del escrow v2.5, para avisar antes de firmar algo que revierte. */
export function minimoDelEscrowV2_5(moneda: string, cadena: number = activeChain.id): bigint {
  const c = moneda.toLowerCase();
  if (c === USDC_TOKEN_ADDRESS.toLowerCase() || c === USDC_BASE_ADDRESS.toLowerCase()) return 10_000n; // 0,01 USDC
  // ETH en Base: 0,00001 (PanalCurrencies de Base, leído el 11-dic-2026).
  if (cadena === CADENA_BASE) return 10n ** 13n;
  if (c === PANAL_TOKEN_ADDRESS.toLowerCase()) return 10n ** 18n; // 1 $PANAL
  return 10n ** 15n; // 0,001 MON
}

/**
 * Los tiempos de un encargo nuevo en el v2.5, a partir de ahora.
 *
 * `acceptWindow`: hasta 15 minutos antes del plazo (y nunca menos de los 5
 * minutos del contrato). El contrato exige que «ahora + acceptWindow» no pase
 * del plazo AL MINARSE: esos 15 minutos son el margen para firmar.
 */
export function tiemposDeEncargo(
  ahoraS: number,
  horasDePlazo: number,
  horasDeRevision: number,
): { deadline: bigint; acceptWindow: number; reviewWindow: number } {
  const total = Math.round(horasDePlazo * 3600);
  return {
    deadline: BigInt(Math.floor(ahoraS) + total),
    acceptWindow: Math.max(300, total - 900),
    reviewWindow: Math.round(horasDeRevision * 3600),
  };
}

/**
 * Las monedas que un agente acepta ADEMÁS de la de su registro, con su precio
 * más barato. Para el mercado: la tarjeta, la ficha y el filtro de moneda.
 *
 * Con la misma regla que el diálogo de contratar (`monedasParaContratar`), para
 * que el mercado no prometa una moneda que luego no se ofrece al pagar. Lo que
 * el mercado no sabe son los niveles de la tarjeta del bot —habría que
 * preguntarle a cada uno—, así que cuenta solo los de la cadena.
 */
export function otrasMonedasDe(
  registro: Address,
  precios: PreciosPorMoneda,
  nivelesEnCadena: number,
  cadena: number = activeChain.id,
): PrecioEnOtraMoneda[] {
  const d: DatosDelAgente = { registro, precios, nivelesEnCadena, nivelesVisibles: nivelesEnCadena };
  return monedasParaContratar(d, cadena)
    .slice(1)
    .map((currency) => {
      const lista = listaDe(precios, currency);
      const desdeWei = lista.reduce((min, x) => (x < min ? x : min), lista[0]!);
      return {
        currency,
        symbol: simboloEn(currency, cadena),
        desdeWei,
        desde: Number(formatUnits(desdeWei, decimalesDe(currency))),
      };
    });
}

/** Las monedas del filtro del mercado. */
export type MonedaDeFiltro = 'mon' | 'panal' | 'usdc' | 'eth';

const SIMBOLO_DE_FILTRO: Record<MonedaDeFiltro, PrecioEnOtraMoneda['symbol']> = {
  mon: 'MON',
  panal: '$PANAL',
  usdc: 'USDC',
  eth: 'ETH',
};

/**
 * Lo que cobra un agente en una moneda, o null si no la acepta: el precio del
 * registro si es la suya, y si no, el «desde» de PanalPrices.
 */
export function precioEnMoneda(agent: Agent, moneda: MonedaDeFiltro): number | null {
  const simbolo = SIMBOLO_DE_FILTRO[moneda];
  if (simboloEn(agent.currency, agent.cadena ?? activeChain.id) === simbolo) return agent.pricePerTask;
  return agent.otrasMonedas?.find((o) => o.symbol === simbolo)?.desde ?? null;
}
