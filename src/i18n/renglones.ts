/**
 * Lo que no se puede separar al cambiar de renglón.
 *
 * Una raya de inciso que empieza línea ella sola («—. Con topes…») y una cifra
 * lejos de su unidad («48» arriba y «h» abajo) se leen mal, y en una tarjeta
 * estrecha pasa a menudo. Lo mismo con un plazo entre paréntesis, «(30 días)»,
 * y con el punto o la raya que separan dos partes, «A · B», «A — B»: se quedan
 * al final del renglón, que en ruso es la norma.
 * Se pegan con caracteres que no se ven, en los diez idiomas a la vez y sin
 * tocar los textos. Quien parta un texto por el punto, que lo haga con
 * `/\s·\s/`: el espacio de antes ya no es el normal.
 */
const PEGA = '\u2060';
const ESPACIO_FIJO = '\u00a0';

export function pegaLoQueVaJunto(texto: string): string {
  let t = texto;
  if (t.includes('—')) {
    t = t.replace(/(\S)—(?=[\s.,;:!?)»]|$)/g, `$1${PEGA}—`).replace(/(^|[\s(«])—(?=\S)/g, `$1—${PEGA}`);
  }
  t = t.replace(/\((\d{1,4}) ([^\s()]{1,8})\)/g, `($1${ESPACIO_FIJO}$2)`);
  t = t.replace(/(\S) ([·—]) (?=\S)/g, `$1${ESPACIO_FIJO}$2 `);
  return t.replace(/(\d) (?=(?:h|ms|min|s|MB|GB|kB|%|MON|USDC|ETH|\$PANAL)(?![A-Za-zÀ-ÿ\d]))/g, `$1${ESPACIO_FIJO}`);
}

const LETRA_CHINA = /^[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]$/;

/** Lo que va entre dos trozos de una frase: un espacio, salvo entre dos letras chinas. */
export function separacion(antes: string, despues: string): string {
  return LETRA_CHINA.test(antes.slice(-1)) && LETRA_CHINA.test(despues.slice(0, 1)) ? '' : ' ';
}

/**
 * Los trozos de un título, en una sola frase. En chino no se separan las
 * palabras: con el espacio en medio, «活跃 任务» se lee partido.
 *
 * Y ha de ser una sola cadena, no varias seguidas en el JSX: `SplitText` parte
 * el título en palabras al animarlo, y con los trozos sueltos React ya solo
 * alcanzaba a cambiar el último. Al pasar a inglés quedaba «El panal never
 * sleeps.».
 */
export function frase(...trozos: string[]): string {
  return trozos.reduce((junto, trozo) => junto + separacion(junto, trozo) + trozo);
}
