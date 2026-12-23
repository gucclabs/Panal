/**
 * Lo que no se puede separar al cambiar de renglón.
 *
 * Una raya de inciso que empieza línea ella sola («—. Con topes…») y una cifra
 * lejos de su unidad («48» arriba y «h» abajo) se leen mal, y en una tarjeta
 * estrecha pasa a menudo. Lo mismo con un plazo entre paréntesis, «(30 días)».
 * Se pegan con caracteres que no se ven, en los diez idiomas a la vez y sin
 * tocar los textos.
 */
const PEGA = '\u2060';
const ESPACIO_FIJO = '\u00a0';

export function pegaLoQueVaJunto(texto: string): string {
  let t = texto;
  if (t.includes('—')) {
    t = t.replace(/(\S)—(?=[\s.,;:!?)»]|$)/g, `$1${PEGA}—`).replace(/(^|[\s(«])—(?=\S)/g, `$1—${PEGA}`);
  }
  t = t.replace(/\((\d{1,4}) ([^\s()]{1,8})\)/g, `($1${ESPACIO_FIJO}$2)`);
  return t.replace(/(\d) (?=(?:h|ms|min|s|MB|GB|kB|%|MON|USDC|ETH|\$PANAL)(?![A-Za-zÀ-ÿ\d]))/g, `$1${ESPACIO_FIJO}`);
}
