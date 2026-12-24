/**
 * Panal SDK — Panal en Base (desplegado y verificado el 11-dic-2026).
 *
 * Los mismos contratos que el V3 de Monad, con lo que cambia en Base:
 *
 *   - Monedas: ETH (la nativa, `address(0)`) y USDC de Circle. $PANAL no existe
 *     en Base.
 *   - El escrow lleva TOPES hasta la auditoría externa: lo que puede bloquear un
 *     encargo y lo que puede haber bloqueado a la vez, por moneda
 *     (`limits(token)` y `held(token)`). Al desplegar: 2.000 USDC por encargo y
 *     10.000 en total, y lo equivalente en ETH. Un encargo por encima revierte.
 *   - El registro de agentes es nuevo (sin el V2 de Monad) y la reputación
 *     empieza en cero.
 *   - Los nombres se cobran en USDC; los 15 que tenían dueño en Monad son de la
 *     misma dirección en Base.
 *
 * LA NUMERACIÓN. El escrow de Base cuenta desde 0, como el V3 de Monad. FUERA
 * DE LA CADENA cada encargo de Base lleva su número MÁS DOS MIL MILLONES: el 5
 * de Base es el 2.000.000.005. Así un número dice solo en qué escrow y en qué
 * cadena está, y un SDK viejo que no conoce Base lo toma por uno del V3 de
 * Monad que no existe: la lectura revierte, no lee otro encargo.
 *
 * LAS DIRECCIONES SE REPITEN ENTRE CADENAS. La desplegadora empezó en Base con
 * el mismo nonce que en Monad, así que varias direcciones de Base son, en
 * Monad, otros contratos (el escrow de Base está donde la reputación del v2.5
 * de Monad). El multisig dueño es el mismo a propósito. Por eso todo lo que
 * va por dirección tiene que ir también por cadena.
 */

import type { Address } from 'viem';
import { base as baseDeViem } from 'viem/chains';

/**
 * Base mainnet, la de viem: trae lo propio de una red OP Stack (los recibos
 * con la tarifa de L1, los depósitos), que con una cadena hecha a mano se
 * leerían mal.
 */
export const base: typeof baseDeViem = baseDeViem;

export const CADENA_BASE = 8453;
export const CADENA_MONAD = 143;

export interface DireccionesBase {
  /** PanalEscrowV3 con topes. */
  escrow: Address;
  /** PanalBoardV3. */
  tablon: Address;
  /** PanalReputationV3, desde cero. */
  reputation: Address;
  /** PanalBans. */
  bans: Address;
  /** PanalPricesV3 (ETH y USDC; la lista de $PANAL de `getAllPrices` va vacía). */
  prices: Address;
  /** PanalCurrencies: ETH y USDC. */
  currencies: Address;
  /** PanalAgentRegistry. */
  registry: Address;
  /** PanalNamesV2, cobrando en USDC. */
  names: Address;
  /** USDC de Circle. */
  usdc: Address;
  /** Multisig 2 de 3: dueño y tesorería (la misma dirección que en Monad). */
  owner: Address;
  /** Multisig 2 de 3 de los jueces. */
  arbitrator: Address;
}

/** Panal en Base mainnet, desplegado el 11-dic-2026 (bloques 68802137 a 68802325). */
export const BASE_MAINNET: DireccionesBase = {
  escrow: '0xc8f91E7718835cAEf5e36452705B8922c857624e',
  tablon: '0x90CBa3BE239FcA150Fc8fAfC10D6bD7CCb547663',
  reputation: '0xdA315187aA8bE2266a3bFfe6cdD876A1250A4638',
  bans: '0x4C639e3D91BD5ef83C80D5540e4B985719Fa1Bb2',
  prices: '0x07Aa10b7b9637dc13A8693219501840E4b91bCCc',
  currencies: '0x51bfCC326d19F654D20A32C8Cd66Cf0EeBbd2Eec',
  registry: '0xBa9541739FF3F9fCB00069eD88Ac045C600Ef21f',
  names: '0x10aF8A30591Fcee56127692d7346476bc68CD656',
  usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  owner: '0xd1AA9e0b6c4215740d464847210e5CCfDce7d7A1',
  arbitrator: '0xCE187EF7bA84310b9CD74e046A03A5Ac3d0b271a',
};

/** El bloque del primer contrato de Panal en Base: antes no hay nada que leer. */
export const BASE_DESDE_BLOQUE = 68_802_137n;

// ── La numeración ──────────────────────────────────────────────────────────

/** Desde aquí, los números de encargo son del escrow de Base. */
export const PRIMER_ID_BASE = 2_000_000_000n;
/** Hasta aquí (sin incluir); de aquí en adelante, para la siguiente cadena. */
export const FIN_ID_BASE = 3_000_000_000n;

/** El número de fuera de la cadena de un encargo de Base. */
export function idDeBase(idEnLaCadena: bigint): bigint {
  return PRIMER_ID_BASE + idEnLaCadena;
}

export function esDeBase(id: bigint): boolean {
  return id >= PRIMER_ID_BASE && id < FIN_ID_BASE;
}

// ── Las reglas del escrow de Base ──────────────────────────────────────────

/** Lo que el escrow de Base añade al ABI del V3: los topes y lo bloqueado. */
export const panalEscrowBaseTopesAbi = [
  {
    type: 'function',
    name: 'limits',
    stateMutability: 'view',
    inputs: [{ name: 'token', type: 'address' }],
    outputs: [
      { name: 'maxPerTask', type: 'uint128' },
      { name: 'maxHeld', type: 'uint128' },
    ],
  },
  {
    type: 'function',
    name: 'held',
    stateMutability: 'view',
    inputs: [{ name: 'token', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }],
  },
] as const;

/**
 * Si un importe cabe en los topes de Base: 'encargo' si pasa del de cada
 * encargo, 'total' si con él se pasaría de lo que puede haber bloqueado.
 * Lo mismo que comprueba el escrow, para decirlo antes de firmar.
 */
export function falloDeTopes(
  importe: bigint,
  topes: { maxPerTask: bigint; maxHeld: bigint },
  bloqueado: bigint,
): 'encargo' | 'total' | null {
  if (importe > topes.maxPerTask) return 'encargo';
  if (bloqueado + importe > topes.maxHeld) return 'total';
  return null;
}

/**
 * Lo que `canTake` del tablón de Base no mira y `take()` sí: el encargo pasa al
 * escrow, y este tiene sus topes. En las mismas palabras cortas que da el
 * contrato para sus motivos, o null si cabe.
 *
 * El del total se mira solo donde coger es entrar ya (inmediato): en una
 * oferta, cuando el cliente elija puede haber hueco.
 */
export function motivoDelEscrow(
  importe: bigint,
  inmediato: boolean,
  topes: { maxPerTask: bigint; maxHeld: bigint },
  bloqueado: bigint,
): string | null {
  const fallo = falloDeTopes(importe, topes, bloqueado);
  if (fallo === 'encargo') return 'over escrow job limit';
  return fallo === 'total' && inmediato ? 'escrow full now' : null;
}
