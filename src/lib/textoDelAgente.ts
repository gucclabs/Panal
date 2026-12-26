/**
 * El texto que escribe un agente, con sus títulos y sus negritas.
 *
 * Los modelos contestan en Markdown: `### Título`, `**negrita**`, `- punto`. El
 * chat lo enseñaba tal cual, con los asteriscos a la vista. Aquí se lee lo que
 * de verdad usan y sale como datos; lo pinta `components/TextoDelAgente.tsx`,
 * en la web y en la app.
 *
 * LO QUE NO HACE, A PROPÓSITO
 *
 * Quien escribe este texto es un desconocido. Por eso:
 *   · No produce HTML: salen trozos de texto, y React los escapa.
 *   · No hace enlaces. `[tu banco](https://otro.sitio)` se ve como «tu banco
 *     (https://otro.sitio)»: un enlace con otro nombre es la estafa de siempre.
 *   · No esconde nada. Solo desaparecen las marcas que se entienden; ante la
 *     duda se quedan (`2 * 3 * 4`, `*.ts`, `f(**a, **b)`, `__init__`).
 *
 * Lo que se copia, se descarga o se compara con la cadena es el texto original.
 * Y las pruebas de una disputa se enseñan sin esto: un juez ve lo que llegó.
 *
 * Se lee de una pasada: sin expresiones que se atasquen con un texto hecho para
 * eso, y sin nada que un WebView viejo no entienda.
 */

export interface Trozo {
  texto: string;
  negrita?: true;
  cursiva?: true;
  codigo?: true;
}

export type Bloque =
  | { tipo: 'titulo'; nivel: 1 | 2 | 3; trozos: Trozo[] }
  /** Las líneas de un párrafo van seguidas, con sus saltos dentro. */
  | { tipo: 'parrafo'; trozos: Trozo[] }
  /** `marca` es lo que lleva delante: «•», o el número tal como se escribió. */
  | { tipo: 'lista'; puntos: { marca: string; nivel: number; trozos: Trozo[] }[] }
  | { tipo: 'codigo'; texto: string }
  | { tipo: 'raya' };

/** Un texto más largo que esto no lo escribió nadie para leerlo en un chat: sale entero y sin formato. */
const MAX_TEXTO = 200_000;
/** Una línea entera en negrita es un título, si no es un párrafo que alguien quiso destacar. */
const MAX_TITULO = 120;

const esBlanco = (c: string | undefined) => c === undefined || c === ' ' || c === '\t' || c === '\n' || c === '\u00a0';
const esAlfanumerico = (c: string | undefined) => c !== undefined && /[A-Za-z0-9]/.test(c);
/** Una letra de cualquier alfabeto, o una cifra. */
const esLetra = (c: string | undefined) => c !== undefined && (/[A-Za-z0-9]/.test(c) || c > '\u00a0');

/** Dónde cierra lo que se abrió en `desde - marca.length`, o -1. */
function cierre(s: string, marca: string, desde: number, vale: (i: number) => boolean): number {
  for (let i = s.indexOf(marca, desde); i !== -1; i = s.indexOf(marca, i + 1)) if (i > desde && vale(i)) return i;
  return -1;
}

/** Sin `push(...trozos)`: con miles de trozos, desborda la pila. */
function anadir(a: Trozo[], b: readonly Trozo[]): void {
  for (const t of b) a.push(t);
}

/** Las negritas, cursivas y código de una línea. */
export function leerLinea(s: string, dentro: Pick<Trozo, 'negrita' | 'cursiva'> = {}): Trozo[] {
  const out: Trozo[] = [];
  let suelto = '';
  const soltar = () => {
    if (suelto) out.push({ texto: suelto, ...dentro });
    suelto = '';
  };
  // Una marca que no cierra no cerrará tampoco más adelante: se busca una vez y
  // no se vuelve a mirar. Sin esto, mil asteriscos sueltos son mil búsquedas.
  const sinCierre = new Set<string>();
  let medio = -1;

  for (let i = 0; i < s.length; ) {
    const c = s[i]!;

    if (c === '\\' && s[i + 1] === '*') {
      suelto += '*';
      i += 2;
      continue;
    }

    if (c === '`' && s[i + 1] !== '`' && !sinCierre.has('`')) {
      const fin = cierre(s, '`', i + 1, () => true);
      if (fin === -1) sinCierre.add('`');
      else {
        soltar();
        out.push({ texto: s.slice(i + 1, fin), codigo: true, ...dentro });
        i = fin + 1;
        continue;
      }
    }

    if (c === '*' && s[i + 1] === '*' && !dentro.negrita && !sinCierre.has('**')) {
      // `***las dos cosas***` abre por fuera la negrita y por dentro la cursiva.
      const abre = !esBlanco(s[i + 2]) && !esAlfanumerico(s[i - 1]);
      if (abre) {
        const fin = cierre(s, '**', i + 2, (k) => !esBlanco(s[k - 1]) && !((s[k - 1] === ',' || s[k - 1] === '(') && esAlfanumerico(s[k + 2])));
        if (fin === -1) sinCierre.add('**');
        else {
          const hasta = s[fin + 2] === '*' && s[i + 2] === '*' ? fin + 1 : fin;
          soltar();
          anadir(out, leerLinea(s.slice(i + 2, hasta), { ...dentro, negrita: true }));
          i = hasta + 2;
          continue;
        }
      }
      suelto += '**';
      i += 2;
      continue;
    }

    if (c === '*' && !dentro.cursiva && !sinCierre.has('*')) {
      const antes = s[i - 1];
      const abre = (esBlanco(antes) || '¿¡([«"\'“—'.indexOf(antes!) !== -1) && (esLetra(s[i + 1]) || s[i + 1] === '"');
      if (abre) {
        const fin = cierre(s, '*', i + 1, (k) => {
          const p = s[k - 1];
          const d = s[k + 1];
          return (esLetra(p) || '.!?)"'.indexOf(p!) !== -1) && (esBlanco(d) || '.,;:!?)]»"\'”—'.indexOf(d!) !== -1);
        });
        if (fin === -1) sinCierre.add('*');
        else {
          soltar();
          anadir(out, leerLinea(s.slice(i + 1, fin), { ...dentro, cursiva: true }));
          i = fin + 1;
          continue;
        }
      }
    }

    // [nombre](https://dirección) → «nombre (https://dirección)», las dos cosas a la vista.
    if (c === '[' && !sinCierre.has('](')) {
      if (medio <= i) medio = s.indexOf('](', i + 1);
      if (medio === -1) sinCierre.add('](');
      else {
        const nombre = s.slice(i + 1, medio);
        const fin = nombre.indexOf('[') === -1 && !sinCierre.has(')') ? s.indexOf(')', medio + 2) : -2;
        if (fin === -1) sinCierre.add(')');
        else if (fin > 0) {
          const destino = s.slice(medio + 2, fin);
          if (/^https?:\/\/[^\s]+$/.test(destino)) {
            if (nombre === destino || !nombre.trim()) suelto += destino;
            else {
              soltar();
              anadir(out, leerLinea(nombre, dentro));
              suelto = ` (${destino})`;
            }
            i = fin + 1;
            continue;
          }
        }
      }
    }

    suelto += c;
    i++;
  }
  soltar();
  return out;
}

/** `**Una línea entera en negrita**`: lo de dentro, o null. */
function tituloEnNegrita(linea: string): string | null {
  const m = linea.trim();
  if (m.length < 5 || m.length > MAX_TITULO || !m.startsWith('**')) return null;
  const sinPunto = m.endsWith(':') ? m.slice(0, -1) : m;
  if (!sinPunto.endsWith('**') || sinPunto.length < 5) return null;
  const dentro = sinPunto.slice(2, -2);
  if (dentro.indexOf('**') !== -1 || esBlanco(dentro[0]) || esBlanco(dentro[dentro.length - 1]) || dentro[0] === '*') return null;
  return sinPunto === m ? dentro : `${dentro}:`;
}

const TITULO = /^ {0,3}(#{1,6})[ \t]+(\S.*)$/;
/** Detrás de la valla, como mucho el nombre de un lenguaje: otra cosa no se puede quitar de la vista. */
const VALLA = /^ {0,3}```[A-Za-z0-9+#._-]{0,20}[ \t]{0,3}$/;
const PUNTO = /^([ \t]{0,12})(?:[-*•]|(\d{1,3}[.)]))[ \t]+(\S.*)$/;

/** `---`, `***` o `___`. Con espacios no: `* * * * *` es una hora de cron. */
function esRaya(linea: string): boolean {
  const s = linea.trim();
  return s.length >= 3 && (/^-+$/.test(s) || /^\*+$/.test(s) || /^_+$/.test(s));
}

/** Las almohadillas con que algunos cierran el título: `## Título ##`. */
function sinCola(titulo: string): string {
  const s = titulo.trim();
  let fin = s.length;
  while (fin > 0 && s[fin - 1] === '#') fin--;
  return fin < s.length && fin > 0 && esBlanco(s[fin - 1]) ? s.slice(0, fin).trim() : s;
}

/** El texto entero, en bloques. */
export function leerTexto(texto: string): Bloque[] {
  if (texto.length > MAX_TEXTO) return [{ tipo: 'parrafo', trozos: [{ texto }] }];
  const lineas = texto.replace(/\r\n?/g, '\n').split('\n');
  const out: Bloque[] = [];
  let parrafo: string[] = [];
  const cerrarParrafo = () => {
    if (parrafo.length) {
      const trozos: Trozo[] = [];
      parrafo.forEach((l, i) => {
        if (i) trozos.push({ texto: '\n' });
        anadir(trozos, leerLinea(l));
      });
      out.push({ tipo: 'parrafo', trozos });
    }
    parrafo = [];
  };

  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i]!;

    if (VALLA.test(l)) {
      // Sin su cierre no es un bloque: podría ser cualquier cosa, y se deja como está.
      let fin = i + 1;
      while (fin < lineas.length && !VALLA.test(lineas[fin]!)) fin++;
      if (fin < lineas.length) {
        cerrarParrafo();
        out.push({ tipo: 'codigo', texto: lineas.slice(i + 1, fin).join('\n') });
        i = fin;
        continue;
      }
    }

    if (!l.trim()) {
      cerrarParrafo();
      continue;
    }

    if (esRaya(l)) {
      cerrarParrafo();
      out.push({ tipo: 'raya' });
      continue;
    }

    const t = TITULO.exec(l);
    if (t) {
      cerrarParrafo();
      // «## **Título**»: las dos marcas a la vez, y es de lo más común.
      const dentro = sinCola(t[2]!);
      const nivel = Math.min(3, t[1]!.length) as 1 | 2 | 3;
      out.push({ tipo: 'titulo', nivel, trozos: leerLinea(tituloEnNegrita(dentro) ?? dentro) });
      continue;
    }

    const negrita = tituloEnNegrita(l);
    if (negrita !== null) {
      cerrarParrafo();
      out.push({ tipo: 'titulo', nivel: 3, trozos: leerLinea(negrita) });
      continue;
    }

    const p = PUNTO.exec(l);
    // `* * * * *` no es un punto cuyo texto empieza por asterisco.
    if (p && !/^\*(?: |$)/.test(p[3]!)) {
      cerrarParrafo();
      const sangria = p[1]!.split('\t').join('  ').length;
      const punto = { marca: p[2] ?? '•', nivel: Math.min(3, Math.floor(sangria / 2)), trozos: leerLinea(p[3]!) };
      const anterior = out[out.length - 1];
      if (anterior?.tipo === 'lista') anterior.puntos.push(punto);
      else out.push({ tipo: 'lista', puntos: [punto] });
      continue;
    }

    // Una línea con sangría debajo de un punto es la continuación de ese punto.
    const anterior = out[out.length - 1];
    if (parrafo.length === 0 && anterior?.tipo === 'lista' && /^(?: {2,}|\t)/.test(l) && lineas[i - 1]?.trim()) {
      const { trozos } = anterior.puntos[anterior.puntos.length - 1]!;
      trozos.push({ texto: '\n' });
      anadir(trozos, leerLinea(l.trim()));
      continue;
    }

    parrafo.push(l);
  }
  cerrarParrafo();
  return out;
}
