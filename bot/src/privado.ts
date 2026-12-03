/**
 * Panal Bot — fichas privadas (las de quien solo cobra tratos).
 *
 * Copia deliberada de `sdk/src/privado.ts`, como `tipo.ts`: el bot no depende
 * del SDK. `scripts/test-privado.ts` compara las dos. El porqué está en el SDK.
 */

const TOKEN = 'privado';

/** true si este segmento de la ficha es el token. */
export function esTokenPrivado(segmento: string): boolean {
  return segmento.trim().toLowerCase() === TOKEN;
}

/** true si la ficha es privada: no se enseña en el mercado ni en el catálogo. */
export function esFichaPrivada(metadataURI: string | null | undefined): boolean {
  if (!metadataURI) return false;
  return metadataURI.split('·').some(esTokenPrivado);
}
