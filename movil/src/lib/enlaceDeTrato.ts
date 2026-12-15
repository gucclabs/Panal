/**
 * Panal — abrir un trato desde un enlace.
 *
 * El enlace de un trato es una página de panal.lat; en el teléfono llega por
 * WhatsApp o por correo y se abre en el navegador. La web ofrece «Abrir en la
 * app» (`panal://trato/<id>#k=<clave>`) y la app deja también pegarlo a mano.
 * Los tres caminos acaban en la ruta `/trato/<id>#k=<clave>`.
 *
 * Aparte de `tratos.ts` porque lo usa `enlacesNativos.ts`, que escucha los
 * enlaces desde que arranca la app, y no tiene por qué cargar nada más de los
 * tratos. Y SIN NADA NATIVO NI `~/`: las pruebas de la web
 * (`scripts/test-tratos.ts`) lo cargan en Node, sin la configuración de la app.
 */

import { esClaveDeTrato, esIdDeTrato, leerEnlaceDeTrato } from '@panal/sdk';

/**
 * El trato de un enlace, o `null`. Vale el de la web (`https://panal.lat/trato/…`),
 * el de la app (`panal://trato/…`) y la ruta sola, siempre con la clave detrás
 * de `#k=`: sin ella la descripción no se puede leer. Lee el SDK, para que un
 * enlace valga igual en la web, en la app y en el buzón.
 */
export function tratoDeEnlace(texto: string): { id: string; clave: string } | null {
  const t = leerEnlaceDeTrato(texto);
  return t && esIdDeTrato(t.id) && esClaveDeTrato(t.clave) ? t : null;
}

/** La ruta de la app para un trato, con su clave donde la busca la pantalla. */
export function rutaDeTrato(id: string, clave: string): string {
  return `/trato/${id}#k=${clave}`;
}

/* ── un enlace `panal://trato/…` que llega de fuera ───────────────────────── */

/**
 * La ruta pendiente de abrir. El enlace puede llegar antes de que haya
 * pantallas (la app se abre CON él), así que se guarda y la app la recoge en
 * cuanto monta; si ya estaba abierta, la recoge al momento.
 */
let pendiente: string | null = null;
const oyentes = new Set<() => void>();

/**
 * Con cada `panal://` que llega (`enlacesNativos.ts`). `true` si era de un trato.
 *
 * El botón de la web manda la clave en la consulta (`?k=`), porque en un
 * `intent://` el `#` es de Android; a mano puede llegar con `#k=`. Valen las dos.
 */
export function abrirEnlaceDeTrato(url: string): boolean {
  if (!/^panal:\/\/trato\//i.test(url)) return false;
  const t = tratoDeEnlace(url.includes('#') ? url : url.replace('?k=', '#k='));
  if (!t) return true; // de un trato, pero roto: no se abre nada
  pendiente = rutaDeTrato(t.id, t.clave);
  oyentes.forEach((f) => f());
  return true;
}

/** La ruta pendiente, una sola vez. */
export function recogerEnlaceDeTrato(): string | null {
  const r = pendiente;
  pendiente = null;
  return r;
}

export function alLlegarEnlaceDeTrato(f: () => void): () => void {
  oyentes.add(f);
  return () => oyentes.delete(f);
}
