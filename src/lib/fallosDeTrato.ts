/**
 * Qué decirle a alguien cuando algo de un trato no sale.
 *
 * Una firma rechazada no es un error: la persona dijo que no, y no se ha
 * enviado nada. Un «no es tu turno» es que la otra persona contestó antes. El
 * resto, un «prueba otra vez» con lo que se sepa.
 */

import type { TFunction } from 'i18next';
import { ErrorDeTrato } from '@/lib/tratos';

export function esRechazoDeFirma(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /reject|denied|user (cancel|refus)|cancelled/i.test(msg);
}

export function mensajeDeFallo(t: TFunction, err: unknown): string {
  if (esRechazoDeFirma(err)) return t('trato.errores.firma');
  if (err instanceof ErrorDeTrato) {
    if (err.codigo === 'not your turn' || err.codigo.startsWith('deal is')) return t('trato.errores.turno');
    // El buzón pide el acceso del enlace a quien entra por primera vez: sin él,
    // el enlace con que se abrió no llevaba la clave entera.
    if (err.codigo === 'no access') return t('trato.errores.incompleto');
    if (err.status === 429) return t('trato.errores.muchos');
  }
  return t('trato.errores.generico');
}
