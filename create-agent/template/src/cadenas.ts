/**
 * Las dos cadenas de Panal: Monad (la principal) y Base (la segunda).
 *
 * Es el mismo agente en las dos —la misma wallet, la misma clave poscuántica,
 * el mismo buzón—, pero cada cadena tiene sus contratos y su dinero: un encargo
 * vive en una y solo en esa. Su número lo dice:
 *
 *   - menos de mil millones: el escrow v2 de Monad;
 *   - de mil a dos mil millones: el escrow V3 de Monad;
 *   - desde dos mil millones: el escrow V3 de Base (no hay otro allí).
 *
 * El SDK se niega a leer con el cliente de una cadena un número de la otra
 * (leería OTRO encargo). Aquí están las reglas que usan el servidor, el
 * vigilante, el tablón, las disputas y la retirada para no equivocarse de
 * cliente, en un solo sitio.
 */
import {
  BASE_MAINNET,
  V2_5_MAINNET,
  esDeBase,
  esDelV2_5,
  idDeBase,
  idDelV2_5,
  type PanalClient,
  type VersionEscrow,
} from '@panal/sdk';
import type { Address } from 'viem';

/** Si un encargo es del escrow V3 (el de Monad o el de Base). */
export function esV3(id: bigint): boolean {
  return esDelV2_5(id) || esDeBase(id);
}

/** El escrow de un encargo: el V3 en Base siempre; en Monad, por su número. */
export function versionDeTarea(id: bigint): VersionEscrow {
  return esV3(id) ? 'v2_5' : 'v2';
}

/** El número de fuera de la cadena del encargo `i` del V3 de la cadena de `panal`. */
export function idV3En(panal: Pick<PanalClient, 'enBase'>, i: bigint): bigint {
  return panal.enBase ? idDeBase(i) : idDelV2_5(i);
}

/** Si un encargo (o un encargo del tablón) es de la cadena de este cliente. */
export function esDeEstaCadena(panal: Pick<PanalClient, 'enBase'>, id: bigint): boolean {
  return panal.enBase ? esDeBase(id) : !esDeBase(id);
}

/** Los escrows de la cadena de `panal`: en Base solo el V3; en Monad, el V3 si está y el v2. */
export function versionesEn(panal: Pick<PanalClient, 'enBase' | 'v2_5'>): VersionEscrow[] {
  if (panal.enBase) return panal.v2_5 ? ['v2_5'] : [];
  return panal.v2_5 ? ['v2_5', 'v2'] : ['v2'];
}

/** El USDC de la cadena de `panal` (cada cadena tiene el suyo, con 6 decimales). */
export function usdcEn(panal: Pick<PanalClient, 'enBase'>): Address {
  return (panal.enBase ? BASE_MAINNET.usdc : V2_5_MAINNET.usdc) as Address;
}

/** «Base» o «Monad», para los registros. */
export function nombreDe(panal: Pick<PanalClient, 'enBase'>): string {
  return panal.enBase ? 'Base' : 'Monad';
}
