/**
 * De dónde se traen los anuncios (ver lib/anuncios.ts, que los comprueba).
 *
 * En la web, el archivo está en la misma dirección. En la app no: sus páginas
 * también dicen ser `https://panal.lat`, pero salen del propio APK, así que
 * pedirlo desde aquí daría el que venía dentro. La app pone al arrancar su forma
 * de traerlo, que sale por la parte nativa.
 */

import { leerAnuncios, MAX_BYTES_DE_ANUNCIOS, type Anuncio } from '@/lib/anuncios';
import { jsonConTope } from '@/lib/jsonConTope';

async function deLaWeb(): Promise<unknown> {
  // `no-cache`: que pregunte si ha cambiado, aunque lo tenga guardado.
  const res = await fetch('/anuncios.json', { cache: 'no-cache', signal: AbortSignal.timeout(8_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return jsonConTope(res, MAX_BYTES_DE_ANUNCIOS);
}

let origen: () => Promise<unknown> = deLaWeb;

export function traerAnunciosDe(otro: () => Promise<unknown>): void {
  origen = otro;
}

export async function traerAnuncios(): Promise<Anuncio[]> {
  return leerAnuncios(await origen());
}
