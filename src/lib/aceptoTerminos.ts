/**
 * Si quien usa este navegador (o este teléfono) ya vio y aceptó los términos al
 * conectar su wallet.
 *
 * Conectar es el momento en que se empieza a usar Panal de verdad, y los
 * términos lo dicen: «al conectarla aceptas estos términos». Para que eso sea
 * cierto, la primera vez se enseñan ANTES de conectar, aunque solo haya una
 * wallet y antes se conectara directo. Después ya no se vuelve a preguntar,
 * hasta que cambie la versión de los términos.
 *
 * Se guarda en el propio aparato: no hay cuentas, y no tiene que viajar a
 * ningún servidor.
 */
export const VERSION_TERMINOS = '2026-12-11';
const CLAVE = 'panal-terminos-aceptados';

export function terminosAceptados(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(CLAVE) === VERSION_TERMINOS;
  } catch {
    return false;
  }
}

export function aceptarTerminos(): void {
  try {
    localStorage.setItem(CLAVE, VERSION_TERMINOS);
  } catch {
    /* sin almacenamiento (modo privado): se volverá a enseñar, que no hace daño */
  }
}
