/**
 * El color de cada moneda, el mismo en toda la app: $PANAL en miel (la moneda
 * oficial, el color de la marca), MON en el violeta de Monad y USDC en verde,
 * como las demás estables. Antes cada pantalla ponía el suyo a mano.
 * ETH (el de Base) en el azul de Base, para que no se confunda con MON.
 */
export function colorDeMoneda(simbolo: string): string {
  if (simbolo === '$PANAL') return '#E29A2E';
  if (simbolo === 'MON') return '#B7A8FC';
  if (simbolo === 'ETH') return '#8FA8FF';
  return '#7FC8A9';
}
