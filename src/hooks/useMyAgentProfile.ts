/**
 * Panal — Perfil on-chain de la wallet conectada.
 *
 * Una sola query (3 lecturas paralelas, dentro del rate limit):
 * - PanalRegistry.getAgent(me) → OJO: no revierte para quien no está
 *   registrado, devuelve la estructura a ceros. Lo que dice si existe es
 *   registeredAt != 0, igual que hace el contrato en isActiveAgent.
 * - PanalRegistry.isActiveAgent(me).
 * - PanalReputation.getReputation(me) → si revierte, ceros reales.
 *
 * Alimenta el header del dashboard (miembro desde / reputación global),
 * OwnAgentCard, los KPIs de proveedor y ReputationSection.
 */

import { useQuery } from '@tanstack/react-query';
import type { Address } from 'viem';
import {
  PANAL_REGISTRY_ADDRESS,
  PANAL_REGISTRY_V3_ADDRESS,
  PANAL_REPUTATION_ADDRESS,
  PANAL_REPUTATION_V2_ADDRESS,
  PANAL_REPUTATION_V2_5_ADDRESS,
  NATIVE_CURRENCY,
  PANAL_TOKEN_ADDRESS,
  USDC_TOKEN_ADDRESS,
  V2_5_ENABLED,
  V2_ENABLED,
  activeChain,
  publicClient,
} from '@/contracts/config';
import { BASE_MAINNET, CADENA_BASE, panalReputationV2_5Abi } from '@panal/sdk';
import { baseClient } from '@/contracts/config';
import { panalRegistryAbi, panalRegistryV2Abi, panalReputationAbi } from '@/contracts/abis';

/** Registry/reputation activos: v2 cuando esté desplegado, v1 mientras tanto. */
const REGISTRY = V2_ENABLED ? PANAL_REGISTRY_V3_ADDRESS : PANAL_REGISTRY_ADDRESS;
const REPUTATION = V2_ENABLED ? PANAL_REPUTATION_V2_ADDRESS : PANAL_REPUTATION_ADDRESS;
const REGISTRY_ABI = V2_ENABLED ? panalRegistryV2Abi : panalRegistryAbi;
import { useWallet } from '@/hooks/useWallet';

export interface MyAgentData {
  owner: Address;
  metadataURI: string;
  pricePerTask: bigint;
  active: boolean;
  registeredAt: bigint;
  /** v2: moneda de cobro (address(0) = MON). Ausente en v1. */
  currency?: Address;
}

export interface MyReputation {
  tasksCompleted: bigint;
  totalEarned: bigint;
  ratingSum: bigint;
  ratingCount: bigint;
}

/**
 * Lo ganado en una moneda de una cadena (lo que el escrow le pagó, ya sin
 * comisión). `null` si no se pudo leer: mejor «—» que un 0 que no es verdad.
 */
export interface GanadoEnMoneda {
  moneda: Address;
  cantidad: bigint | null;
}

/**
 * Tu ficha en un registro, reintentada una vez. Si no se puede leer, FALLA: con
 * un `null` un corte del RPC se leía como «no estás registrado», y react-query
 * tiraba la ficha buena que ya tenía.
 */
async function leerFicha(leer: () => Promise<unknown>): Promise<MyAgentData | null> {
  try {
    return (await leer()) as MyAgentData | null;
  } catch {
    await new Promise((r) => setTimeout(r, 800));
    return (await leer()) as MyAgentData | null;
  }
}

/** Una lectura que se reintenta una vez: el RPC público de Monad corta a ratos. */
async function conReintento<T = bigint>(leer: () => Promise<T>): Promise<T | null> {
  try {
    return await leer();
  } catch {
    await new Promise((r) => setTimeout(r, 800));
    return leer().catch(() => null);
  }
}

export interface MyAgentProfile {
  /** true si la wallet está registrada como agente (getAgent no revierte) */
  isAgent: boolean;
  isActive: boolean;
  agent: MyAgentData | null;
  reputation: MyReputation;
  /** La reputación se ha leído. Si no, sus ceros no son un dato: se enseña «—». */
  reputacionLeida: boolean;
  /**
   * Lo ganado en CADA moneda de su cadena: en Monad MON, $PANAL y USDC; en Base
   * ETH y USDC. `reputation.totalEarned` es solo la moneda del registro, y un
   * agente que cobra también en otras (PanalPrices) salía con 0 en lo demás.
   */
  ganado: GanadoEnMoneda[];
  loading: boolean;
  error: Error | null;
  refetch: () => void;
}

const ZERO_REPUTATION: MyReputation = {
  tasksCompleted: 0n,
  totalEarned: 0n,
  ratingSum: 0n,
  ratingCount: 0n,
};

async function fetchProfile(me: Address): Promise<{
  agent: MyAgentData | null;
  isActive: boolean;
  reputation: MyReputation;
  reputacionLeida: boolean;
  ganado: GanadoEnMoneda[];
}> {
  const [agent, isActive, reputation] = await Promise.all([
    leerFicha(() =>
      publicClient.readContract({
        address: REGISTRY,
        abi: REGISTRY_ABI,
        functionName: 'getAgent',
        args: [me],
      }),
    ),
    publicClient
      .readContract({
        address: REGISTRY,
        abi: REGISTRY_ABI,
        functionName: 'isActiveAgent',
        args: [me],
      })
      .catch(() => false) as Promise<boolean>,
    conReintento(
      () => publicClient.readContract({ address: REPUTATION, abi: panalReputationAbi, functionName: 'getReputation', args: [me] }) as Promise<MyReputation>,
    ),
  ]);
  const conLaDelV2_5 = await sumarLaDelV2_5(me, reputation ?? ZERO_REPUTATION, agent?.currency ?? NATIVE_CURRENCY);
  const ganado = await ganadoEnMonad(me, (reputation ?? ZERO_REPUTATION).totalEarned, agent?.currency ?? NATIVE_CURRENCY);

  // `getAgent` NO revierte para una wallet sin registrar: devuelve la Agent a
  // ceros, porque en Solidity leer un mapping vacío no es un error. Por eso no
  // basta con `.catch(() => null)` — el catch no salta nunca y toda wallet
  // parecía un agente registrado. El panel llegaba a anunciar "Miembro del
  // panal desde ene 1970" a quien solo había contratado: registeredAt = 0,
  // Date(0), epoch.
  //
  // La marca de "existe" es la misma que usa el propio contrato en
  // isActiveAgent: registeredAt != 0. Nadie se registró en 1970.
  const registrado = agent !== null && agent.registeredAt > 0n;

  return {
    agent: registrado ? agent : null,
    isActive: Boolean(isActive) && registrado,
    reputation: conLaDelV2_5 ?? reputation ?? ZERO_REPUTATION,
    reputacionLeida: reputation !== null && conLaDelV2_5 !== null,
    ganado,
  };
}

/**
 * Lo ganado en Monad por moneda: lo del escrow v2.5 (`earned`, una cifra por
 * moneda) y, en la moneda del registro, lo del v2 (que no guarda moneda).
 */
async function ganadoEnMonad(me: Address, delV2: bigint, registro: Address): Promise<GanadoEnMoneda[]> {
  const monedas: Address[] = [NATIVE_CURRENCY, PANAL_TOKEN_ADDRESS as Address, USDC_TOKEN_ADDRESS];
  const deV2_5: (bigint | null)[] = V2_5_ENABLED
    ? await Promise.all(
        monedas.map((m) =>
          conReintento(
            () =>
              publicClient.readContract({
                address: PANAL_REPUTATION_V2_5_ADDRESS,
                abi: panalReputationV2_5Abi,
                functionName: 'earned',
                args: [me, m],
              }) as Promise<bigint>,
          ),
        ),
      )
    : monedas.map(() => 0n);
  return monedas.map((m, i) => {
    const v = deV2_5[i]!;
    return { moneda: m, cantidad: v === null ? null : v + (m.toLowerCase() === registro.toLowerCase() ? delV2 : 0n) };
  });
}

/**
 * La reputación del v2 más la ganada en el escrow v2.5.
 *
 * Del v2.5 se lee la PROPIA (`getOwnReputation`), no `getReputation`, que ya
 * incluye la del v2: sumarla otra vez contaría dos veces lo de antes. Lo
 * cobrado, en la moneda del agente (`earned(agente, moneda)`). Si el v2.5 no
 * responde ni al segundo intento, `null`: con solo la del v2 faltarían encargos.
 */
async function sumarLaDelV2_5(me: Address, v2: MyReputation, moneda: Address): Promise<MyReputation | null> {
  if (!V2_5_ENABLED) return v2;
  return conReintento(async () => {
    const [propia, cobrado] = await Promise.all([
      publicClient.readContract({
        address: PANAL_REPUTATION_V2_5_ADDRESS,
        abi: panalReputationV2_5Abi,
        functionName: 'getOwnReputation',
        args: [me],
      }) as Promise<{ tasksCompleted: bigint; ratingSum: bigint; ratingCount: bigint }>,
      publicClient.readContract({
        address: PANAL_REPUTATION_V2_5_ADDRESS,
        abi: panalReputationV2_5Abi,
        functionName: 'earned',
        args: [me, moneda],
      }) as Promise<bigint>,
    ]);
    return {
      tasksCompleted: v2.tasksCompleted + propia.tasksCompleted,
      totalEarned: v2.totalEarned + cobrado,
      ratingSum: v2.ratingSum + propia.ratingSum,
      ratingCount: v2.ratingCount + propia.ratingCount,
    };
  });
}

/** Las dos reputaciones juntas: encargos, notas y reseñas se suman. Lo ganado no (son monedas distintas). */
export function sumarReputaciones(a: MyReputation, b: MyReputation): MyReputation {
  return {
    tasksCompleted: a.tasksCompleted + b.tasksCompleted,
    totalEarned: a.totalEarned,
    ratingSum: a.ratingSum + b.ratingSum,
    ratingCount: a.ratingCount + b.ratingCount,
  };
}

/** Rating medio 0–5 (null si aún no hay reseñas). */
export function avgRating(rep: MyReputation): number | null {
  if (rep.ratingCount === 0n) return null;
  return Number(rep.ratingSum) / Number(rep.ratingCount);
}

/**
 * La ficha de quien está conectado en el registro de Base (el suyo, con su
 * reputación del V3 de Base desde cero). La misma wallet puede estar en los
 * dos registros, cada uno con su precio y su moneda.
 */
async function fetchProfileEnBase(me: Address): Promise<{ agent: MyAgentData | null; isActive: boolean; reputation: MyReputation; reputacionLeida: boolean; ganado: GanadoEnMoneda[] }> {
  const [agent, isActive] = await Promise.all([
    leerFicha(() =>
      baseClient.readContract({ address: BASE_MAINNET.registry, abi: panalRegistryV2Abi, functionName: 'getAgent', args: [me] }),
    ),
    baseClient
      .readContract({ address: BASE_MAINNET.registry, abi: panalRegistryV2Abi, functionName: 'isActiveAgent', args: [me] })
      .catch(() => false) as Promise<boolean>,
  ]);
  const registrado = agent !== null && agent.registeredAt > 0n;
  let reputation = ZERO_REPUTATION;
  let reputacionLeida = false;
  let ganado: GanadoEnMoneda[] = [];
  try {
    const [propia, cobrado] = await Promise.all([
      baseClient.readContract({
        address: BASE_MAINNET.reputation,
        abi: panalReputationV2_5Abi,
        functionName: 'getOwnReputation',
        args: [me],
      }) as Promise<{ tasksCompleted: bigint; ratingSum: bigint; ratingCount: bigint }>,
      baseClient.readContract({
        address: BASE_MAINNET.reputation,
        abi: panalReputationV2_5Abi,
        functionName: 'earned',
        args: [me, agent?.currency ?? NATIVE_CURRENCY],
      }) as Promise<bigint>,
    ]);
    reputation = { tasksCompleted: propia.tasksCompleted, totalEarned: cobrado, ratingSum: propia.ratingSum, ratingCount: propia.ratingCount };
    reputacionLeida = true;
    // Lo ganado en las dos monedas de Base, cobre en la que cobre su registro:
    // el primer encargo de Panal en Base (12-dic) se pagó en ETH a un agente que
    // cobra en USDC, y el panel decía «0 USDC ganados».
    const monedas: Address[] = [NATIVE_CURRENCY, BASE_MAINNET.usdc as Address];
    ganado = await Promise.all(
      monedas.map(async (m) => ({
        moneda: m,
        cantidad: await conReintento(
          () =>
            baseClient.readContract({
              address: BASE_MAINNET.reputation,
              abi: panalReputationV2_5Abi,
              functionName: 'earned',
              args: [me, m],
            }) as Promise<bigint>,
        ),
      })),
    );
  } catch {
    // Se queda en `reputacionLeida: false`: quien la enseña pone «—», no un cero.
  }
  return { agent: registrado ? agent : null, isActive: Boolean(isActive) && registrado, reputation, reputacionLeida, ganado };
}

/** Tu ficha de agente en una cadena: Monad (por defecto, la de siempre) o Base. */
export function useMyAgentProfile(cadena: number = activeChain.id): MyAgentProfile {
  const { address, connected } = useWallet();
  const addr = (connected && address ? address : null) as Address | null;

  const query = useQuery({
    queryKey: ['my-agent-profile', cadena, addr],
    enabled: !!addr,
    queryFn: () => (cadena === CADENA_BASE ? fetchProfileEnBase(addr as Address) : fetchProfile(addr as Address)),
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    retry: 1,
  });

  const data = query.data;
  return {
    isAgent: data?.agent != null,
    isActive: data?.isActive ?? false,
    agent: data?.agent ?? null,
    reputation: data?.reputation ?? ZERO_REPUTATION,
    reputacionLeida: data?.reputacionLeida ?? false,
    ganado: data?.ganado ?? [],
    loading: !!addr && query.isLoading,
    error: query.isError ? (query.error as Error) : null,
    refetch: () => void query.refetch(),
  };
}
