import { COLOR } from '~/lib/colores';

/**
 * El color del NOMBRE de cada moneda, el mismo en toda la app. La cifra va
 * siempre en miel; lo que cambia es su moneda, que va en el color de su red:
 * MON en el violeta de Monad, ETH en el azul de Base y $PANAL en la miel clara
 * de la casa. USDC está en las dos, así que va en blanco.
 */
export function colorDeMoneda(simbolo: string): string {
  if (simbolo === '$PANAL') return COLOR.mielClara;
  if (simbolo === 'MON') return COLOR.lila;
  if (simbolo === 'ETH') return COLOR.base;
  return COLOR.tinta;
}
