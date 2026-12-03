/**
 * Panal — los tratos en la app: lo que no es pantalla.
 *
 * Casi todo un trato vive en la capa que la app comparte con la web
 * (`@/lib/tratos`, `@/lib/pagarTrato`, `@/lib/registrarParaCobrar`). Aquí queda
 * lo que solo pasa en el teléfono (leer un enlace está aparte, en
 * `enlaceDeTrato.ts`, porque lo usa el puente y no necesita nada de esto):
 *
 *   - FIRMAR. La wallet del teléfono no firma lo que ninguna pantalla haya
 *     enseñado (`signingPolicy.ts`): un mensaje de trato se arma justo antes.
 *   - DECIR QUÉ FALLÓ, con los textos de la app.
 */

import { ErrorDeTrato } from '@/lib/tratos';
import { esRechazoDeFirma } from '@/lib/fallosDeTrato';
import { FirmaBloqueada, permitirMensajeDeTrato } from '~/lib/signingPolicy';
import type { Textos } from '~/i18n/idiomas';

/* ── firmar ──────────────────────────────────────────────────────────────── */

/**
 * La firma de una oferta, una aceptación o una cancelación: se arma el texto
 * exacto y se firma. Con la wallet del teléfono, sin armar no saldría; con una
 * de fuera, lo armado caduca sin usarse y firma ella, con su pantalla.
 */
export function firmaDeTrato(firmar: (mensaje: string) => Promise<`0x${string}`>) {
  return (mensaje: string): Promise<`0x${string}`> => {
    permitirMensajeDeTrato(mensaje);
    return firmar(mensaje);
  };
}

/* ── qué falló ───────────────────────────────────────────────────────────── */

/** `null`: no hay nada que decir (la persona dijo que no a la firma). */
export function falloDeTrato(T: Textos, err: unknown): string | null {
  if (err instanceof FirmaBloqueada) return T.comun.firmaBloqueada;
  if (esRechazoDeFirma(err)) return null;
  if (err instanceof ErrorDeTrato) {
    if (err.codigo === 'not your turn' || err.codigo.startsWith('deal is')) return T.trato.errores.turno;
    // Quien entra por primera vez trae el acceso del enlace; sin él, el enlace no estaba entero.
    if (err.codigo === 'no access') return T.trato.errores.incompleto;
    if (err.status === 429) return T.trato.errores.muchos;
  }
  return T.trato.errores.generico;
}
