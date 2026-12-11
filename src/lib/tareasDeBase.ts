/**
 * Los encargos de una cuenta en el escrow de Base (los de los tratos que se
 * pagan ahí), para la web y la app.
 *
 * El indexador aún no lee Base: se recorren los últimos `MAX_TAREAS_BASE`
 * encargos con multicall, de cien en cien. Con los topes del escrow (2.000
 * USDC por encargo y 10.000 en total) y siendo solo tratos, quinientos cubren
 * de sobra lo abierto; cuando el indexador lea Base, esto pasa a ser el
 * respaldo, como el escaneo de Monad.
 */
import type { Address } from 'viem';
import { idDeBase, panalEscrowV2_5Abi, tareaV2_5DeLaCadena } from '@panal/sdk';
import { BASE_ENABLED, PANAL_ESCROW_BASE_ADDRESS, baseClient } from '@/contracts/config';

export const MAX_TAREAS_BASE = 500;

export type TareaDeBase = ReturnType<typeof tareaV2_5DeLaCadena>;

/** Las de Base en las que `yo` paga o cobra, con el número de fuera (`idDeBase`). */
export async function leerMisTareasDeBase(yo: Address): Promise<TareaDeBase[]> {
  if (!BASE_ENABLED) return [];
  const total = (await baseClient.readContract({
    address: PANAL_ESCROW_BASE_ADDRESS,
    abi: panalEscrowV2_5Abi,
    functionName: 'getTaskCount',
  })) as bigint;
  if (total === 0n) return [];
  const desde = total > BigInt(MAX_TAREAS_BASE) ? total - BigInt(MAX_TAREAS_BASE) : 0n;
  const yoLc = yo.toLowerCase();
  const mias: TareaDeBase[] = [];
  for (let inicio = desde; inicio < total; inicio += 100n) {
    const ids: bigint[] = [];
    for (let i = inicio; i < total && i < inicio + 100n; i++) ids.push(i);
    const filas = await baseClient.multicall({
      contracts: ids.map((id) => ({
        address: PANAL_ESCROW_BASE_ADDRESS,
        abi: panalEscrowV2_5Abi,
        functionName: 'getTask' as const,
        args: [id] as const,
      })),
      allowFailure: true,
    });
    filas.forEach((r, j) => {
      if (r.status !== 'success') return;
      const t = tareaV2_5DeLaCadena(idDeBase(ids[j]!), r.result as unknown as Record<string, unknown>);
      if (t.client.toLowerCase() === yoLc || t.worker.toLowerCase() === yoLc) mias.push(t);
    });
  }
  return mias;
}
