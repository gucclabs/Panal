import { useQuery } from '@tanstack/react-query';
import { useAccount, useBalance, useReadContract } from 'wagmi';
import { activeChain, BASE_ENABLED, baseClient, PANAL_TOKEN_ADDRESS, publicClient, USDC_BASE_ADDRESS } from '@/contracts/config';
import { panalTokenAbi } from '@/contracts/abis';
import { conDecimales } from '~/lib/formato';
import { x402Currencies } from '@panal/sdk';
import { erc20Abi, type Address } from 'viem';

// Se reexporta porque media app la importaba de aquí, y porque este sigue
// siendo el sitio donde uno la busca: es la que da formato a estos saldos.
export { conDecimales };

/**
 * Las tres monedas de Panal, que no son intercambiables y hacen cosas distintas.
 *
 *   - $PANAL, la moneda oficial: paga mensajes (x402, sin gas: firma el cliente
 *     y manda la transacción quien cobra, sdk/src/x402.ts:16) y encargos, con
 *     la comisión más baja del escrow V3 (1,5 %).
 *   - USDC paga mensajes y encargos en dólares.
 *   - MON paga el gas de cada firma en la cadena, y también encargos.
 *
 * Por eso la pantalla enseña cada una por separado en vez de un total: sumarlas
 * daría un número que no sirve para decidir nada. USDC va siempre, aunque esté
 * a cero, porque desde el V3 es una de las tres con las que se encarga; GHO y
 * AUSD solo si hay algo.
 */
/** Lo de Base de una dirección: ETH (paga el gas allí) y el USDC de Base. */
export interface SaldoBase {
  eth: bigint;
  usdc: bigint;
}

/**
 * El saldo en Base. `null` si Base no contesta o no está activa: no es cero,
 * es que no se sabe, y no puede tumbar lo de Monad, que sí se leyó.
 */
export async function leerBase(dir: Address): Promise<SaldoBase | null> {
  if (!BASE_ENABLED) return null;
  try {
    const [eth, usdc] = await Promise.all([
      baseClient.getBalance({ address: dir }),
      baseClient.readContract({ address: USDC_BASE_ADDRESS, abi: erc20Abi, functionName: 'balanceOf', args: [dir] }),
    ]);
    return { eth, usdc };
  } catch {
    return null;
  }
}

/**
 * Si no hay NADA en Base. `null` (no contestó) no es nada: no se sabe, y una
 * wallet con dinero solo allí no puede salir como vacía.
 */
export const baseAceros = (base: SaldoBase | null | undefined): boolean => !!base && base.eth === 0n && base.usdc === 0n;

export type Saldos = {
  /** ETH y USDC en Base; `null` mientras no se sabe. */
  base: SaldoBase | null;
  panal: { valor: bigint; texto: string } | null;
  mon: { valor: bigint; texto: string } | null;
  usdc: { valor: bigint; texto: string } | null;
  /** GHO y AUSD, solo los que tienen algo. Con ellos se paga por mensaje. */
  estables: Estable[];
  cargando: boolean;
};

/** Un saldo en una de las monedas estables con las que se paga por mensaje. */
export interface Estable {
  simbolo: string;
  decimales: number;
  valor: bigint;
}

/**
 * Las monedas estables de la lista de x402: las de token menos $PANAL, que
 * tiene su propio sitio igual que MON. Salen de la lista del SDK para que la app enseñe exactamente
 * las monedas con las que deja pagar.
 */
const ESTABLES = x402Currencies().filter((c) => c.scheme === 'eip2612-permit' && c.symbol !== '$PANAL');

/** Los saldos estables de una dirección, en el orden de la lista. */
async function leerEstables(dir: Address): Promise<Estable[]> {
  return Promise.all(
    ESTABLES.map(async (c) => ({
      simbolo: c.symbol,
      decimales: c.decimals,
      valor: await publicClient
        .readContract({ address: c.address, abi: erc20Abi, functionName: 'balanceOf', args: [dir] })
        .catch(() => 0n),
    })),
  );
}

/** Los decimales se LEEN, no se dan por hechos: 18 es lo normal, no lo seguro. */
export function useSaldos(): Saldos {
  const { address } = useAccount();
  const activo = !!address;

  const mon = useBalance({ address, chainId: activeChain.id, query: { enabled: activo } });

  const decimales = useReadContract({
    address: PANAL_TOKEN_ADDRESS,
    abi: panalTokenAbi,
    functionName: 'decimals',
    chainId: activeChain.id,
  });

  const panal = useReadContract({
    address: PANAL_TOKEN_ADDRESS,
    abi: panalTokenAbi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: activeChain.id,
    query: { enabled: activo },
  });

  const dec = decimales.data ?? 18;

  const estables = useQuery({
    queryKey: ['saldos-estables', address, activeChain.id],
    enabled: activo && ESTABLES.length > 0,
    refetchInterval: 30_000,
    queryFn: () => leerEstables(address as Address),
  });

  const deBase = useQuery({
    queryKey: ['saldos-base', address],
    enabled: activo && BASE_ENABLED,
    refetchInterval: 30_000,
    queryFn: () => leerBase(address as Address),
  });

  const usdc = estables.data?.find((e) => e.simbolo === 'USDC');
  return {
    base: deBase.data ?? null,
    panal:
      panal.data === undefined
        ? null
        : { valor: panal.data, texto: conDecimales(panal.data, dec) },
    mon: mon.data === undefined ? null : { valor: mon.data.value, texto: conDecimales(mon.data.value, 18) },
    usdc: usdc ? { valor: usdc.valor, texto: conDecimales(usdc.valor, usdc.decimales) } : null,
    estables: (estables.data ?? []).filter((e) => e.valor > 0n && e.simbolo !== 'USDC'),
    cargando: activo && (panal.isLoading || mon.isLoading || estables.isLoading),
  };
}

/* ── las wallets del llavero ─────────────────────────────────────────────── */

/** Las dos monedas de una dirección, en crudo. */
export interface Par {
  mon: bigint;
  panal: bigint;
  /** ETH y USDC en Base; `null` si Base no contestó (no es cero: no se sabe). */
  base?: SaldoBase | null;
  /** GHO, USDC y AUSD. Vacío si no se pudieron leer. */
  estables: Estable[];
}

export interface SaldosLlavero {
  /** Indexado por dirección en minúsculas. Vacío mientras carga. */
  por: Record<string, Par>;
  cargando: boolean;
  /** Si la red no ha contestado. El saldo NO es cero: es que no se sabe. */
  fallo: boolean;
  refrescar: () => void;
}

/**
 * El saldo de varias direcciones a la vez, sin que ninguna esté conectada.
 *
 * `useSaldos` no servía para esto y no era un descuido suyo: lee de
 * `useAccount()`, o sea de la wallet conectada por WalletConnect, y una wallet
 * del llavero no está conectada a nada. Por eso el llavero decía «esta wallet
 * está vacía hasta que le mandes algo» — no lo sabía, y lo daba por hecho.
 *
 * Va por `publicClient` y no por hooks de wagmi por una razón tonta y firme:
 * los hooks no se pueden llamar dentro de un bucle, y aquí el número de
 * wallets lo decide quien las crea. Una consulta que las recorre todas cabe en
 * un `useQuery` y se refresca sola.
 *
 * Se refresca cada 30 s. Es dinero, y una cantidad vieja en pantalla es la
 * clase de mentira que hace que alguien mande dos veces lo mismo.
 */
export function useSaldosLlavero(direcciones: string[]): SaldosLlavero {
  // Ordenada para que el mismo juego de wallets no reconsulte al reordenarse.
  const clave = direcciones.map((d) => d.toLowerCase()).sort().join(',');

  const consulta = useQuery({
    queryKey: ['saldos-llavero', clave, activeChain.id],
    enabled: direcciones.length > 0,
    refetchInterval: 30_000,
    queryFn: async (): Promise<Record<string, Par>> => {
      const filas = await Promise.all(
        clave.split(',').map(async (d) => {
          const dir = d as `0x${string}`;
          const [mon, panal, estables, base] = await Promise.all([
            publicClient.getBalance({ address: dir }),
            publicClient.readContract({
              address: PANAL_TOKEN_ADDRESS,
              abi: panalTokenAbi,
              functionName: 'balanceOf',
              args: [dir],
            }),
            leerEstables(dir),
            leerBase(dir),
          ]);
          return [d, { mon, panal, estables, base }] as const;
        }),
      );
      return Object.fromEntries(filas);
    },
  });

  return {
    por: consulta.data ?? {},
    cargando: consulta.isLoading,
    fallo: consulta.isError,
    refrescar: () => void consulta.refetch(),
  };
}
