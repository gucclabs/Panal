/**
 * Qué decirle a alguien cuando algo de un trato no sale.
 *
 * Una firma rechazada no es un error: la persona dijo que no, y no se ha
 * enviado nada. Un «no es tu turno» es que la otra persona contestó antes. El
 * resto, un «prueba otra vez» con lo que se sepa.
 */

import type { TFunction } from 'i18next';
import { ErrorDeTrato, TratoManipulado } from '@/lib/tratos';

export function esRechazoDeFirma(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /reject|denied|user (cancel|refus)|cancelled/i.test(msg);
}

export function mensajeDeFallo(t: TFunction, err: unknown): string {
  if (esRechazoDeFirma(err)) return t('trato.errores.firma');
  // Lo que respondió el buzón no cuadra con las firmas: no se sigue.
  if (err instanceof TratoManipulado) return t('trato.errores.manipulado');
  if (err instanceof ErrorDeTrato) {
    if (err.codigo === 'not your turn' || err.codigo.startsWith('deal is')) return t('trato.errores.turno');
    // El buzón pide el acceso del enlace a quien entra por primera vez: sin él,
    // el enlace con que se abrió no llevaba la clave entera.
    if (err.codigo === 'no access') return t('trato.errores.incompleto');
    // Aceptar sin haber ofertado pide la prueba de que se tiene la clave, que
    // sale del enlace entero (o de la invitación).
    if (err.codigo === 'proof required') return t('trato.errores.incompleto');
    // Los de un trato dirigido a una dirección.
    const dirigido = falloDeDirigido(err.codigo);
    if (dirigido) return t(`trato.errores.${dirigido}`);
    if (err.status === 429) return t('trato.errores.muchos');
  }
  return t('trato.errores.generico');
}

/**
 * La clave de texto de un fallo al dirigir un trato a una dirección, o null.
 * La comparten la web y la app: cada una lo dice con sus textos.
 */
export function falloDeDirigido(
  codigo: string,
): 'sinClaveDestino' | 'bloqueado' | 'muchosDirigidos' | 'muchosConLaMisma' | 'muchosRecibidos' | 'aTiMismo' | null {
  if (codigo === 'recipient has no key') return 'sinClaveDestino';
  if (codigo === 'recipient blocked you') return 'bloqueado';
  if (codigo === 'too many direct deals today') return 'muchosDirigidos';
  if (codigo === 'too many open deals with this account') return 'muchosConLaMisma';
  if (codigo === 'recipient gets too many deals today') return 'muchosRecibidos';
  if (codigo === 'cannot deal with yourself') return 'aTiMismo';
  return null;
}
