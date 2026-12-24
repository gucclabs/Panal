/**
 * La comisión de un encargo nuevo, en puntos básicos (250 = 2,5 %), leída de la
 * lista de monedas de su cadena. Puede cambiar (con 48 h de aviso y un tope del
 * 5 %), y una constante aquí enseñaría la vieja justo antes de pagar.
 *
 * Mientras llega, o si no se puede leer, la de siempre: 1,5 % en $PANAL y 2,5 %
 * en el resto. La de un encargo ya creado no se pregunta aquí: es la que tenía
 * al crearse (`feeBps` de la tarea).
 */
import { useReadContract } from 'wagmi';
import type { Address } from 'viem';
import { BASE_MAINNET, CADENA_BASE, FEE_BPS_V2_5, panalCurrenciesAbi } from '@panal/sdk';
import { PANAL_CURRENCIES_ADDRESS, PANAL_TOKEN_ADDRESS, V2_5_ENABLED, activeChain } from '@/contracts/config';

/** La comisión de los escrows v1 y v2 (`FEE_BPS`), y la de siempre en el V3 fuera de $PANAL. */
const DE_SIEMPRE_BPS = 250;

export function useComisionBps(moneda: string | undefined, cadena: number = activeChain.id): number {
  const enBase = cadena === CADENA_BASE;
  const { data } = useReadContract({
    address: (enBase ? BASE_MAINNET.currencies : PANAL_CURRENCIES_ADDRESS) as Address,
    abi: panalCurrenciesAbi,
    functionName: 'info',
    args: [moneda as Address],
    chainId: cadena,
    query: { enabled: V2_5_ENABLED && !!moneda, staleTime: 10 * 60_000 },
  });
  const info = data as readonly [boolean, number, number, bigint] | undefined;
  if (info?.[0]) return Number(info[2]);
  return V2_5_ENABLED && !enBase && moneda?.toLowerCase() === PANAL_TOKEN_ADDRESS.toLowerCase() ? FEE_BPS_V2_5.panal : DE_SIEMPRE_BPS;
}
