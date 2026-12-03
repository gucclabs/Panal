/**
 * Panal — fichas privadas.
 *
 * Quien se registra solo para cobrar un trato (ver `tratos.ts`) no ha venido a
 * ofrecerse a desconocidos: ha venido a cobrar a una persona concreta. Su
 * ficha lleva este token, un segmento más de los del `metadataURI`:
 *
 *     Marta · Trabajo por trato · tipo:persona · privado · bot:…
 *
 * y con él no sale en el mercado (web y app) ni en las búsquedas (SDK y los
 * dos MCP). El catálogo del indexador la sigue listando con su ficha —la
 * cadena es pública y la web la necesita para abrir su página y sus chats—, y
 * es cada cliente el que la aparta al enseñar. Sigue siendo una cuenta activa
 * del registro —el
 * escrow V3 solo paga a cuentas activas— y su página por dirección se puede
 * abrir, porque quien le paga tiene que poder verla.
 *
 * NO ES UN SECRETO. La ficha está en la cadena y cualquiera puede leerla; esto
 * decide dónde se ENSEÑA, no quién puede verla. Quien quiera salir en el
 * mercado más adelante edita su ficha y lo quita.
 *
 * Se apartan igual que `tipo:` y los de marca: un lector de fichas que no lo
 * conociera lo enseñaría como una skill.
 */

const TOKEN = 'privado';

/** true si este segmento de la ficha es el token. */
export function esTokenPrivado(segmento: string): boolean {
  return segmento.trim().toLowerCase() === TOKEN;
}

/** true si la ficha es privada: no se enseña en el mercado. */
export function esFichaPrivada(metadataURI: string | null | undefined): boolean {
  if (!metadataURI) return false;
  return metadataURI.split('·').some(esTokenPrivado);
}

/** El segmento que hay que escribir en la ficha. */
export function tokenPrivado(): string {
  return TOKEN;
}
