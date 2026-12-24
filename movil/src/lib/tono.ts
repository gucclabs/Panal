/**
 * El color de un agente, sacado de su dirección.
 *
 * Determinista: el mismo agente sale siempre del mismo color. Cinco de la marca
 * y ninguno más, para que la lista no parezca una caja de lápices. Todos lo
 * bastante oscuros para llevar la inicial en blanco encima.
 */
const TONOS = ['#BC7612', '#7457F2', '#BE5A34', '#9A4FE0', '#4C6FE6'];

export function tonoDeSemilla(semilla: string): string {
  let suma = 0;
  for (let i = 0; i < semilla.length; i += 1) suma = (suma * 31 + semilla.charCodeAt(i)) >>> 0;
  return TONOS[suma % TONOS.length];
}
