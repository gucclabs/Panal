/**
 * Escribir a soporte, desde la web y desde la app.
 *
 * Es un correo normal que se abre ya empezado —el asunto con el número del
 * encargo, y al final la versión de la app— en el programa de correo de cada
 * uno. Panal no manda nada por su cuenta: la persona ve lo que va a enviar y
 * decide si lo envía.
 */

/** La dirección de soporte. Para lo de los datos personales está privacy@. */
export const CORREO_SOPORTE = 'support@panal.lat';

/**
 * El enlace `mailto:` con el asunto y las líneas del final ya puestas.
 *
 * Los saltos van como CRLF (RFC 6068): con un `\n` suelto, hay programas de
 * correo que juntan las líneas.
 */
export function correoASoporte({ asunto, pie }: { asunto: string; pie?: string }): string {
  const partes = [`subject=${encodeURIComponent(asunto)}`];
  if (pie) partes.push(`body=${encodeURIComponent(`\r\n\r\n—\r\n${pie}`)}`);
  return `mailto:${CORREO_SOPORTE}?${partes.join('&')}`;
}

/** La página de ayuda para un encargo. El número va detrás de la `#`: no llega a ningún servidor. */
export function ayudaPara(taskId: bigint): string {
  return `/ayuda#encargo=${taskId}`;
}

/**
 * El encargo que pide la dirección (`#encargo=12`), o `null`.
 *
 * La `#` la puede escribir cualquiera en un enlace, y lo que salga de aquí se
 * enseña en la página y va al asunto del correo: solo cifras, y pocas.
 */
export function encargoPedido(hash: string): bigint | null {
  const m = /^#encargo=(\d{1,15})$/.exec(hash);
  return m ? BigInt(m[1]) : null;
}
