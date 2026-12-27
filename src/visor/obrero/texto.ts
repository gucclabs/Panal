/** Leer texto: su codificación, y los caracteres que no se ven, a la vista. */
import { TOPES } from '../tipos';

/** UTF-8, UTF-16 con marca o sin ella y, si nada cuadra, el de Windows, que no falla nunca. */
export function aTexto(b: Uint8Array): string {
  let tabla = 'utf-8';
  if (b[0] === 0xff && b[1] === 0xfe) tabla = 'utf-16le';
  else if (b[0] === 0xfe && b[1] === 0xff) tabla = 'utf-16be';
  else if (b.length >= 40) {
    // Sin marca: las letras corrientes dejan un cero en cada par.
    let pares = 0;
    let impares = 0;
    for (let i = 0; i < 40; i += 2) {
      if (b[i] === 0) pares++;
      if (b[i + 1] === 0) impares++;
    }
    if (impares >= 16 && pares <= 2) tabla = 'utf-16le';
    else if (pares >= 16 && impares <= 2) tabla = 'utf-16be';
  }
  if (tabla === 'utf-8') {
    // El final puede venir cortado por la mitad de una letra: hasta tres bytes de margen.
    for (let quita = 0; quita < 4 && quita <= b.length; quita++) {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, b.length - quita));
      } catch {
        // No es UTF-8, o no hasta aquí.
      }
    }
    tabla = 'windows-1252';
  }
  return new TextDecoder(tabla).decode(b);
}

/** Si unos bytes son texto: sin ceros sueltos ni apenas caracteres de control. */
export function pareceTexto(b: Uint8Array): boolean {
  const n = Math.min(b.length, 4096);
  if (!n) return true;
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true;
  let raros = 0;
  let ceros = 0;
  for (let i = 0; i < n; i++) {
    const c = b[i]!;
    if (c === 0) ceros++;
    else if (c < 9 || (c > 13 && c < 27) || (c > 27 && c < 32) || c === 127) raros++;
  }
  // UTF-16 sin marca: la mitad son ceros, y todos en el mismo lado del par.
  if (ceros) return ceros > n * 0.4 && ceros < n * 0.55 && raros === 0;
  return raros * 100 <= n;
}

/**
 * Lo que no se ve: anchos cero, marcas que dan la vuelta al texto, rellenos y las
 * etiquetas de Unicode. U+200C, U+200D, U+200E y U+200F van aparte: el persa, el
 * hindi, el árabe y los emojis compuestos los necesitan, y ahí no se marcan.
 */
// eslint-disable-next-line no-control-regex, no-misleading-character-class -- se buscan justo esos, uno a uno
const INVISIBLES = /[\u0000-\u0008\u000b\u000e-\u001a\u001c-\u001f\u007f-\u0084\u0086-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u2800\u3164\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu;
// eslint-disable-next-line no-misleading-character-class -- son tramos de alfabetos, no letras compuestas
const QUE_LOS_USA = /[\u0590-\u08ff\u0900-\u0dff\u0e80-\u0fff\u1780-\u17ff\ufb1d-\ufdff\ufe0f\ufe70-\ufefc\u2190-\u2bff\u{1f000}-\u{1faff}]/u;

/** El texto con lo invisible escrito («⟨U+202E⟩»), y si llevaba algo. */
export function conLoInvisible(s: string): { texto: string; raros: boolean } {
  let raros = false;
  const sinMarca = s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
  const texto = sinMarca.replace(/\r\n?/g, '\n').replace(INVISIBLES, (c, p: number, todo: string) => {
    const n = c.codePointAt(0)!;
    if (n >= 0x200c && n <= 0x200f && QUE_LOS_USA.test(todo.slice(Math.max(0, p - 2), p) + todo.slice(p + 1, p + 3))) return c;
    raros = true;
    return `⟨U+${n.toString(16).toUpperCase().padStart(4, '0')}⟩`;
  });
  return { texto, raros };
}

/** Un texto listo para enseñar: leído, con lo invisible a la vista y cortado en su tope. */
export function textoALaVista(b: Uint8Array, entero: boolean): { texto: string; cortado: boolean; raros: boolean } {
  const leido = aTexto(b);
  const { texto, raros } = conLoInvisible(leido.slice(0, TOPES.texto));
  return { texto: texto.slice(0, TOPES.texto), cortado: !entero || leido.length > TOPES.texto || texto.length > TOPES.texto, raros };
}

/**
 * Un CSV o un TSV en filas. El separador es el que más sale en la primera línea
 * fuera de comillas.
 */
export function filasDeCsv(s: string): { filas: string[][]; cortada: boolean } {
  const primera = s.slice(0, 4_000).split('\n', 1)[0]!.replace(/"[^"]*"/g, '');
  const sep = [',', ';', '\t', '|'].map((c) => [c, primera.split(c).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const filas: string[][] = [[]];
  let celda = '';
  let dentro = false;
  let total = 0;
  const cierraCelda = () => {
    const f = filas[filas.length - 1]!;
    if (f.length < TOPES.columnas) f.push(celda.slice(0, TOPES.celda));
    celda = '';
    total++;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (dentro) {
      if (c === '"' && s[i + 1] === '"') {
        celda += '"';
        i++;
      } else if (c === '"') dentro = false;
      else celda += c;
    } else if (c === '"' && !celda) dentro = true;
    else if (c === sep) cierraCelda();
    else if (c === '\n') {
      cierraCelda();
      if (filas.length >= TOPES.filas || total >= TOPES.celdas) return { filas, cortada: i < s.length - 1 };
      filas.push([]);
    } else celda += c;
  }
  if (celda || filas[filas.length - 1]!.length) cierraCelda();
  else filas.pop();
  return { filas, cortada: false };
}

/** Lo que se lee de un RTF al abrirlo: sus letras. Ni objetos, ni imágenes, ni campos. */
export function textoDeRtf(rtf: string): string {
  const MUDOS = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'objdata', 'themedata', 'datastore', 'xmlnstbl', 'latentstyles', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'fldinst', 'filetbl']);
  const PALABRA: Record<string, string> = { par: '\n', line: '\n', sect: '\n', page: '\n', row: '\n', cell: '\t', tab: '\t', emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”' };
  const latin = new TextDecoder('windows-1252');
  const pila: { mudo: boolean; uc: number }[] = [];
  let mudo = false;
  let uc = 1;
  let salta = 0;
  let salida = '';
  for (let i = 0; i < rtf.length && salida.length < TOPES.texto; ) {
    const c = rtf[i]!;
    if (c === '{') {
      pila.push({ mudo, uc });
      if (pila.length > 500) break;
      i++;
    } else if (c === '}') {
      const antes = pila.pop();
      if (antes) ({ mudo, uc } = antes);
      i++;
    } else if (c === '\\') {
      const sig = rtf[i + 1] ?? '';
      if (sig === "'") {
        if (salta > 0) salta--;
        else if (!mudo) salida += latin.decode(Uint8Array.of(Number.parseInt(rtf.slice(i + 2, i + 4), 16) || 63));
        i += 4;
      } else if (/[a-z]/i.test(sig)) {
        const m = /^([a-z]{1,32})(-?\d{1,10})? ?/i.exec(rtf.slice(i + 1, i + 46))!;
        const palabra = m[1]!;
        const n = m[2] ? Number(m[2]) : null;
        i += 1 + m[0].length;
        if (palabra === 'bin' && n) i += Math.max(0, n);
        else if (palabra === 'uc') uc = Math.min(8, Math.max(0, n ?? 1));
        else if (palabra === 'u' && n !== null) {
          if (!mudo) salida += String.fromCharCode(n & 0xffff);
          salta = uc;
        } else if (MUDOS.has(palabra)) mudo = true;
        else if (!mudo && PALABRA[palabra]) salida += PALABRA[palabra];
      } else {
        if (sig === '*') mudo = true;
        else if (!mudo && '\\{}'.includes(sig)) salida += sig;
        else if (!mudo && sig === '~') salida += ' ';
        i += 2;
      }
    } else {
      if (salta > 0 && c !== '\n' && c !== '\r') salta--;
      else if (!mudo && c !== '\n' && c !== '\r') salida += c;
      i++;
    }
  }
  return salida;
}
