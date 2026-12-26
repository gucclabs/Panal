/**
 * Panal — Los encargos más grandes de los últimos 30 días, para /en-vivo.
 *
 * De Monad (el escrow v2 y el V3) y de Base, leídos de los contratos. Sin
 * mocks: si no hubo encargos en ese tiempo, la lista va vacía.
 *
 * Las monedas no se comparan entre sí: 100 $PANAL no son «más» que 50 USDC, y
 * Panal no fija un cambio entre ellas. Se cogen los mayores de CADA moneda, por
 * turnos, para que salgan todas las que se usaron.
 */

import { useQuery } from '@tanstack/react-query';
import { CADENA_BASE, idDelV2_5, panalEscrowV2_5Abi, tareaV2_5DeLaCadena } from '@panal/sdk';
import {
  PANAL_ESCROW_ADDRESS,
  PANAL_ESCROW_V2_5_ADDRESS,
  PANAL_ESCROW_V2_ADDRESS,
  V2_5_ENABLED,
  V2_ENABLED,
  activeChain,
  publicClient,
  simboloEn,
} from '@/contracts/config';
import { panalEscrowAbi, panalEscrowV2Abi } from '@/contracts/abis';
import { ultimasTareasDeBase } from '@/lib/tareasDeBase';

const ESCROW = V2_ENABLED ? PANAL_ESCROW_V2_ADDRESS : PANAL_ESCROW_ADDRESS;
const ESCROW_ABI = V2_ENABLED ? panalEscrowV2Abi : panalEscrowAbi;

/** Cuántos encargos del final de cada escrow se miran. */
const SCAN_LAST = 100;
/** Hasta cuántos días atrás. */
export const DIAS_DE_GRANDES = 30;

export interface TopTask {
  id: bigint;
  client: string;
  worker: string;
  amountWei: bigint;
  taskHash: string;
  createdAt: bigint;
  /** v2: moneda (address(0) = la nativa de su cadena) */
  currency?: string;
  /** En qué cadena está. */
  cadena: number;
}

/** El orden en que se turnan las monedas. */
const TURNO = ['USDC', '$PANAL', 'MON', 'ETH'] as const;

/**
 * Los `limit` mayores desde `desde` (segundos epoch): el mayor de cada moneda,
 * luego el segundo de cada una, y así hasta llenar la lista.
 */
export function losMayores(tareas: TopTask[], desde: number, limit: number): TopTask[] {
  const porMoneda = TURNO.map((simbolo) =>
    tareas
      .filter((t) => Number(t.createdAt) >= desde && t.amountWei > 0n && simboloEn(t.currency, t.cadena) === simbolo)
      .sort((a, b) => (a.amountWei === b.amountWei ? Number(b.createdAt - a.createdAt) : b.amountWei > a.amountWei ? 1 : -1)),
  );
  const elegidas = new Set<TopTask>();
  for (let vuelta = 0; elegidas.size < limit && porMoneda.some((m) => m.length > vuelta); vuelta++) {
    for (const m of porMoneda) if (m[vuelta] && elegidas.size < limit) elegidas.add(m[vuelta]!);
  }
  // Se enseñan juntas las de una misma moneda, de mayor a menor.
  return porMoneda.flatMap((m) => m.filter((t) => elegidas.has(t)));
}

interface RawTask {
  client: string;
  worker: string;
  amount: bigint;
  taskHash: string;
  createdAt: bigint;
  currency?: string;
}

/** Los números de los últimos `SCAN_LAST` encargos de un escrow de Monad. */
async function ultimos(address: `0x${string}`): Promise<bigint[]> {
  const total = (await publicClient.readContract({ address, abi: panalEscrowV2Abi, functionName: 'getTaskCount' })) as bigint;
  const ids: bigint[] = [];
  for (let i = total > BigInt(SCAN_LAST) ? total - BigInt(SCAN_LAST) : 0n; i < total; i++) ids.push(i);
  return ids;
}

async function delV2(): Promise<TopTask[]> {
  const filas = await Promise.all(
    (await ultimos(ESCROW)).map(async (id): Promise<TopTask | null> => {
      const t = (await publicClient
        .readContract({ address: ESCROW, abi: ESCROW_ABI, functionName: 'tasks', args: [id] })
        .catch(() => null)) as RawTask | null;
      return t && { id, client: t.client, worker: t.worker, amountWei: t.amount, taskHash: t.taskHash, createdAt: t.createdAt, currency: t.currency, cadena: activeChain.id };
    }),
  );
  return filas.filter((t): t is TopTask => t !== null);
}

const comoTop = (t: ReturnType<typeof tareaV2_5DeLaCadena>, cadena: number): TopTask => ({
  id: t.id,
  client: t.client,
  worker: t.worker,
  amountWei: t.amount,
  taskHash: t.taskHash,
  createdAt: t.createdAt,
  currency: t.currency,
  cadena,
});

/** Los del escrow V3, con su número de fuera de la cadena (más mil millones). */
async function delV3(): Promise<TopTask[]> {
  if (!V2_5_ENABLED) return [];
  const filas = await Promise.all(
    (await ultimos(PANAL_ESCROW_V2_5_ADDRESS)).map((id) =>
      publicClient
        .readContract({ address: PANAL_ESCROW_V2_5_ADDRESS, abi: panalEscrowV2_5Abi, functionName: 'getTask', args: [id] })
        .then((r) => comoTop(tareaV2_5DeLaCadena(idDelV2_5(id), r as unknown as Record<string, unknown>), activeChain.id))
        .catch(() => null),
    ),
  );
  return filas.filter((t): t is TopTask => t !== null);
}

async function fetchTopTasks(limit: number): Promise<TopTask[]> {
  // Cada escrow por su lado: si uno no contesta, se enseñan los de los otros.
  const partes = await Promise.allSettled([
    delV2(),
    delV3(),
    ultimasTareasDeBase(SCAN_LAST).then((ts) => ts.map((t) => comoTop(t, CADENA_BASE))),
  ]);
  if (partes[0].status === 'rejected' && partes[1].status === 'rejected') throw partes[1].reason;
  const todas = partes.flatMap((p) => (p.status === 'fulfilled' ? p.value : []));
  return losMayores(todas, Math.floor(Date.now() / 1000) - DIAS_DE_GRANDES * 86_400, limit);
}

export function useTopTasks(limit = 5) {
  return useQuery({
    queryKey: ['top-tasks', ESCROW, limit],
    queryFn: () => fetchTopTasks(limit),
    // Los de un mes no cambian cada medio minuto.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
    retry: 2,
  });
}
