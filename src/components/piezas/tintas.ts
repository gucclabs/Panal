import { CADENA_BASE } from '@panal/sdk';
import { activeChain } from '@/contracts/config';

/**
 * Los colores del texto que habla de una red: violeta, Monad; azul, Base.
 *
 * Son para lo que PASA en ella —una transacción, un bloque, un contrato, su
 * explorador, su moneda—, nunca para un título ni para quien trabaja: eso va en
 * blanco o en miel (index.css). Y solo para la letra: ningún fondo ni botón.
 */
export const TINTA_MONAD = 'text-monad-mist';
export const TINTA_BASE = 'text-azul';

export function tintaDeCadena(cadena: number = activeChain.id): string {
  return cadena === CADENA_BASE ? TINTA_BASE : TINTA_MONAD;
}

/**
 * Una moneda, en el color de la red en la que se mueve. $PANAL, en la miel clara
 * de la casa, y lo que suma las dos redes (`cadena` en `null`), sin color de
 * ninguna. Lo que no es una moneda («%», «min») se queda como esté.
 */
export function tintaDeMoneda(simbolo: string, cadena?: number | null): string | undefined {
  switch (simbolo.trim()) {
    case 'MON':
      return TINTA_MONAD;
    case 'ETH':
      return TINTA_BASE;
    case 'USDC':
      return cadena === null ? undefined : tintaDeCadena(cadena);
    case '$PANAL':
    case 'PANAL':
      return 'text-honey-clara';
    default:
      return undefined;
  }
}
