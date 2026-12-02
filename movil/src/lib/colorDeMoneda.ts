/**
 * El color de cada moneda, el mismo en toda la app: $PANAL en miel (la moneda
 * oficial, el color de la marca), MON en el violeta de Monad y USDC en verde,
 * como las demás estables. Antes cada pantalla ponía el suyo a mano.
 */
export function colorDeMoneda(simbolo: string): string {
  if (simbolo === '$PANAL') return '#E29A2E';
  if (simbolo === 'MON') return '#B7A8FC';
  return '#7FC8A9';
}
