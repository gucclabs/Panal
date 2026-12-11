/**
 * Leer un encargo del escrow de Base.
 *
 * Aparte de `base.ts` porque necesita `v2_5.ts`, que ya importa `base.ts`: así
 * no hay ciclo. El escrow de Base es el mismo V3 que el de Monad (con topes),
 * así que la tarea se lee con el mismo ABI y sale con la misma forma
 * (`TareaV2_5`); lo que cambia es la cadena, la dirección y las monedas.
 *
 * `PanalClient` es de UNA cadena (Monad) y no sabe leer estos: con un número de
 * Base lanza un error que manda aquí, en vez de leer otro contrato y devolver
 * una tarea vacía como si existiera.
 */
import type { Address, PublicClient } from 'viem';
import { BASE_MAINNET, PRIMER_ID_BASE, esDeBase, type DireccionesBase } from './base.js';
import { panalEscrowV2_5Abi } from './v2_5-abi.js';
import { tareaV2_5DeLaCadena, type TareaV2_5 } from './v2_5.js';

const CERO = '0x0000000000000000000000000000000000000000';

/** La moneda de un encargo de Base: ETH (la nativa) o USDC. `null` si es otra. */
export function monedaEnBase(currency: Address, direcciones: DireccionesBase = BASE_MAINNET): { simbolo: string; decimales: number } | null {
  if (currency.toLowerCase() === CERO) return { simbolo: 'ETH', decimales: 18 };
  if (currency.toLowerCase() === direcciones.usdc.toLowerCase()) return { simbolo: 'USDC', decimales: 6 };
  return null;
}

/**
 * Un encargo de Base por su número de fuera de la cadena (desde dos mil
 * millones). `null` si ese número aún no existe en el escrow. `cliente` tiene
 * que ser de Base: con uno de Monad se leería otro contrato.
 */
export async function leerTareaDeBase(
  cliente: Pick<PublicClient, 'readContract'>,
  id: bigint,
  direcciones: DireccionesBase = BASE_MAINNET,
): Promise<TareaV2_5 | null> {
  if (!esDeBase(id)) throw new Error(`El encargo #${id} no es de Base: los de Base van desde el ${PRIMER_ID_BASE}.`);
  const enLaCadena = id - PRIMER_ID_BASE;
  const total = (await cliente.readContract({
    address: direcciones.escrow,
    abi: panalEscrowV2_5Abi,
    functionName: 'getTaskCount',
  })) as bigint;
  if (enLaCadena >= total) return null;
  const raw = (await cliente.readContract({
    address: direcciones.escrow,
    abi: panalEscrowV2_5Abi,
    functionName: 'getTask',
    args: [enLaCadena],
  })) as Record<string, unknown>;
  return tareaV2_5DeLaCadena(id, raw);
}
