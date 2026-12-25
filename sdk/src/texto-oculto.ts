/**
 * Panal — lo que un texto lleva sin que se vea.
 *
 * ESTE ARCHIVO ESTÁ DOS VECES, igual byte a byte: en `sdk/src/` y en
 * `bot/src/`, que no depende del SDK. Una prueba del bot compara las dos
 * copias: si cambias una, copia la otra.
 *
 * Una persona lee «Traduce este párrafo». El modelo puede estar leyendo además
 * una orden escrita con caracteres que ninguna pantalla pinta: las etiquetas de
 * Unicode (U+E0000…) repiten todas las letras del teclado sin dibujo, y con
 * selectores de variación seguidos se esconde cualquier byte. Ni quien encarga
 * ni quien mira la conversación después lo ven.
 */

/** Las tres banderas que se escriben con etiquetas: Inglaterra, Escocia y Gales. */
const BANDERA =
  '\\u{1f3f4}\\u{e0067}\\u{e0062}(?:\\u{e0065}\\u{e006e}\\u{e0067}|\\u{e0073}\\u{e0063}\\u{e0074}|\\u{e0077}\\u{e006c}\\u{e0073})\\u{e007f}';
const ETIQUETAS = new RegExp(`${BANDERA}|[\\u{e0000}-\\u{e007f}]+`, 'gu');
/** Con uno se elige el dibujo de un emoji o de un ideograma; varios seguidos no eligen nada. */
const SELECTORES = /[\ufe00-\ufe0f\u{e0100}-\u{e01ef}]{2,}/gu;
/** Ocho invisibles seguidos no salen escribiendo: son bits. */
const ANCHO_CERO = /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufeff\uffa0]{8,}/g;
/** Lo que no se ve y no hace falta para leer. U+200C y U+200D sí hacen falta: el persa, el hindi y los emojis compuestos los usan. */
// eslint-disable-next-line no-control-regex -- son justo los que hay que quitar
const ESTORBOS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

const marca = (escondido: string) => `[hidden text removed: ${[...escondido].length} characters]`;

/**
 * El texto sin lo que no se ve, para dárselo a un modelo o enseñarlo en una
 * terminal.
 *
 * Lo escondido a propósito deja una marca: a quien revisa un código o un
 * documento le interesa saber que estaba. Lo que solo estorba —guiones blandos,
 * espacios de ancho cero, marcas que cambian el sentido de la lectura,
 * caracteres de control— se va sin decir nada.
 *
 * NO sirve para un texto cuyo hash se vaya a comprobar después: lo cambia.
 */
export function stripHiddenText(text: string): string {
  return text
    .replace(ETIQUETAS, (e) => (e.startsWith('\u{1f3f4}') ? e : marca(e)))
    .replace(ANCHO_CERO, marca)
    .replace(SELECTORES, (s) => ([...s].length < 4 ? [...s][0]! : marca(s)))
    .replace(/[\u2028\u2029]/g, '\n')
    .replace(ESTORBOS, '')
    .replace(/[\u200c\u200d]{2,}/g, (s) => s[0]!);
}
