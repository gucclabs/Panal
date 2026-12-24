/**
 * Lo que se le dice al modelo cuando una transacción quedó firmada y la red no
 * la ha confirmado.
 *
 * Es el momento peligroso: «Could not hire: …» suena a que no pasó nada, y lo
 * siguiente que hace un modelo es volver a intentarlo. Aquí se le dice que NO,
 * con la transacción para comprobarla.
 */
import { sinConfirmar } from '@panal/sdk';

/** El aviso, o null si el error no es de una transacción sin confirmar. */
export function avisoSinConfirmar(err: unknown, explorador: string): string | null {
  const s = sinConfirmar(err);
  if (!s) return null;
  const donde = `${explorador}/tx/${s.hash}`;
  return s.esPermiso
    ? `The token approval was signed but the network has not confirmed it yet (${donde}). NOTHING WAS PAID: the payment itself was never sent. Wait a minute and try again.`
    : `The transaction was signed and MAY HAVE GONE THROUGH, but the network has not confirmed it. Do NOT repeat it: check it first at ${donde}.`;
}

/** Si ese error pudo mover dinero: entonces cuenta como gastado, aunque no se sepa. */
export function pudoPagar(err: unknown): boolean {
  const s = sinConfirmar(err);
  return s !== null && !s.esPermiso;
}

/** El motivo de un fallo, para quien pidió la acción. */
export function motivoDe(err: unknown, explorador: string): string {
  return avisoSinConfirmar(err, explorador) ?? (err instanceof Error ? err.message : String(err));
}
