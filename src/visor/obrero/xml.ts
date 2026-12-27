/**
 * Un lector de XML corto y con tope, para los documentos de Office y ODF.
 *
 * No es un analizador completo a propósito: sin entidades propias, sin DTD
 * (un documento con `<!DOCTYPE` o `<!ENTITY` no se lee: son los ataques de
 * siempre contra quien lee XML) y sin nada que se busque fuera.
 */
import { FalloAlVer } from '../tipos';

const ENTIDADES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function sinEntidades(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,4}));/gi, (todo, hex: string, dec: string, nombre: string) => {
    if (nombre) return ENTIDADES[nombre.toLowerCase()] ?? todo;
    const n = hex ? Number.parseInt(hex, 16) : Number(dec);
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : '';
  });
}

/** El valor de un atributo, por su nombre local: `val` encuentra `w:val`. */
export function atributo(atributos: string, nombre: string): string | null {
  const m = new RegExp(`(?:^|[\\s:])${nombre}\\s{0,4}=\\s{0,4}(?:"([^"]*)"|'([^']*)')`).exec(atributos);
  return m ? sinEntidades(m[1] ?? m[2] ?? '') : null;
}

export interface AlLeer {
  /** `nombre`, sin su prefijo: `w:p` es `p`. Con `vacia`, no habrá `cierra`. */
  abre?(nombre: string, atributos: string, vacia: boolean): void;
  cierra?(nombre: string): void;
  texto?(t: string): void;
  /** Para dejar de leer: ya hay bastante. */
  basta?(): boolean;
}

/** Dónde acaba una etiqueta: el primer `>` fuera de comillas. */
function finDeEtiqueta(s: string, p: number): number {
  for (let i = p; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 62) return i;
    if (c === 34 || c === 39) {
      i = s.indexOf(c === 34 ? '"' : "'", i + 1);
      if (i < 0) return -1;
    }
  }
  return -1;
}

export function leerXml(xml: string, al: AlLeer): void {
  if (/<!(?:DOCTYPE|ENTITY)/i.test(xml.slice(0, 20_000))) throw new FalloAlVer('roto');
  for (let p = 0; ; ) {
    const a = xml.indexOf('<', p);
    if (a < 0) break;
    if (a > p) al.texto?.(sinEntidades(xml.slice(p, a)));
    const c = xml[a + 1];
    if (c === '!') {
      const esCdata = xml.startsWith('<![CDATA[', a);
      const fin = xml.indexOf(esCdata ? ']]>' : '-->', a + 3);
      if (fin < 0) break;
      if (esCdata) al.texto?.(xml.slice(a + 9, fin));
      p = fin + 3;
      continue;
    }
    if (c === '?') {
      const fin = xml.indexOf('?>', a);
      if (fin < 0) break;
      p = fin + 2;
      continue;
    }
    const fin = finDeEtiqueta(xml, a + 1);
    if (fin < 0) break;
    if (c === '/') {
      const n = xml.slice(a + 2, fin).trim();
      al.cierra?.(n.slice(n.indexOf(':') + 1));
    } else {
      const vacia = xml[fin - 1] === '/';
      const dentro = xml.slice(a + 1, vacia ? fin - 1 : fin);
      const corte = dentro.search(/\s/);
      const n = corte < 0 ? dentro : dentro.slice(0, corte);
      al.abre?.(n.slice(n.indexOf(':') + 1), corte < 0 ? '' : dentro.slice(corte), vacia);
    }
    p = fin + 1;
    if (al.basta?.()) break;
  }
}
