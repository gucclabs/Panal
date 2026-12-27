/**
 * Word, Excel, PowerPoint y sus equivalentes de OpenDocument: lo que dicen, sin
 * abrirlos con su programa.
 *
 * Se leen las letras, las tablas y las imágenes que van dentro. Macros, campos,
 * objetos, plantillas y enlaces a cosas de fuera no se tocan: no hay con qué
 * ejecutarlos, y el cuarto no tiene red. Lo escondido (texto oculto, letras
 * blancas sobre blanco) sale como lo demás, que es justo lo que interesa ver.
 */
import { leerPrincipio, type Directorio, type Entrada, type LectorDeBytes } from '@panal/sdk/comprimidos';
import { FalloAlVer, TOPES, type Bloque, type HojaDeCalculo, type Trozo, type Vista } from '../tipos';
import { aTexto } from './texto';
import { atributo, leerXml } from './xml';

/** Lo que se descomprime de una parte del documento. */
const TOPE_PARTE = 24 * 1024 * 1024;

export interface Documento {
  vista: Vista;
  /** Las imágenes, en el orden en que salen: las pide la página una a una. */
  imagenes: Entrada[];
}

export type ClaseDeOficina = 'docx' | 'xlsx' | 'pptx' | 'odf';

/** Qué documento es, por lo que lleva dentro y no por su nombre. */
export function claseDeOficina(d: Directorio): ClaseDeOficina | null {
  const hay = (n: string) => d.entradas.some((e) => e.nombre === n);
  if (hay('[Content_Types].xml')) {
    if (hay('word/document.xml')) return 'docx';
    if (hay('xl/workbook.xml')) return 'xlsx';
    if (hay('ppt/presentation.xml')) return 'pptx';
  }
  return hay('content.xml') && hay('mimetype') ? 'odf' : null;
}

class Partes {
  readonly #lector: LectorDeBytes;
  readonly #porNombre = new Map<string, Entrada>();
  constructor(lector: LectorDeBytes, d: Directorio) {
    this.#lector = lector;
    for (const e of d.entradas) if (!this.#porNombre.has(e.nombre)) this.#porNombre.set(e.nombre, e);
  }
  entrada(nombre: string): Entrada | undefined {
    return this.#porNombre.get(nombre);
  }
  /** El XML de una parte, o null si no está. Si es enorme, su principio. */
  async xml(nombre: string): Promise<{ xml: string; cortado: boolean } | null> {
    const e = this.entrada(nombre);
    if (!e) return null;
    if (e.cifrada) throw new FalloAlVer('cerrado');
    const b = await leerPrincipio(this.#lector, e, TOPE_PARTE);
    return b && { xml: aTexto(b), cortado: e.descomprimido > b.length };
  }
  /** Los enlaces de una parte a otras del mismo documento: `rId3` → `word/media/image1.png`. */
  async relaciones(de: string): Promise<Map<string, string>> {
    const corte = de.lastIndexOf('/') + 1;
    const carpeta = de.slice(0, corte);
    const x = await this.xml(`${carpeta}_rels/${de.slice(corte)}.rels`);
    const mapa = new Map<string, string>();
    if (x) {
      leerXml(x.xml, {
        abre: (n, a) => {
          if (n !== 'Relationship' || atributo(a, 'TargetMode') === 'External') return;
          const id = atributo(a, 'Id');
          const destino = atributo(a, 'Target');
          if (id && destino && mapa.size < 20_000) mapa.set(id, ruta(carpeta, destino));
        },
      });
    }
    return mapa;
  }
}

/** Una ruta relativa dentro del documento, resuelta. */
function ruta(carpeta: string, destino: string): string {
  if (destino.startsWith('/')) return destino.slice(1);
  const partes = carpeta.split('/').filter(Boolean);
  for (const p of destino.split('/')) {
    if (p === '..') partes.pop();
    else if (p !== '.') partes.push(p);
  }
  return partes.join('/');
}

/** Va juntando párrafos, tablas e imágenes hasta su tope. */
class Hoja {
  readonly bloques: Bloque[] = [];
  readonly imagenes: Entrada[] = [];
  sinLeer = false;
  lleno = false;
  #letras = 0;
  /** Las tablas abiertas: la de dentro de una celda se queda en texto. */
  #tablas: { filas: string[][]; celda: string | null; repetida: number }[] = [];
  #trozos: Trozo[] | null = null;
  #nivel = 0;
  #lista = false;

  pon(b: Bloque): void {
    if (this.bloques.length >= TOPES.bloques || this.#letras > TOPES.texto) this.lleno = true;
    else this.bloques.push(b);
  }
  abreParrafo(nivel = 0, lista = false): void {
    if (this.#trozos) this.cierraParrafo();
    this.#trozos = [];
    this.#nivel = nivel;
    this.#lista = lista;
  }
  esTitulo(nivel: number): void {
    this.#nivel = nivel;
  }
  esLista(): void {
    this.#lista = true;
  }
  escribe(t: string, estilo = 0): void {
    if (!this.#trozos || !t || this.lleno) return;
    this.#letras += t.length;
    if (this.#letras > TOPES.texto) this.lleno = true;
    const ultimo = this.#trozos[this.#trozos.length - 1];
    if (ultimo && (ultimo[1] === estilo || this.#trozos.length >= TOPES.trozos)) ultimo[0] += t;
    else this.#trozos.push([t, estilo]);
  }
  cierraParrafo(): void {
    const trozos = this.#trozos;
    this.#trozos = null;
    if (!trozos) return;
    const texto = trozos.map((x) => x[0]).join('');
    const tabla = this.#tablas[this.#tablas.length - 1];
    if (tabla) {
      if (tabla.celda !== null) tabla.celda += (tabla.celda && texto ? '\n' : '') + texto;
    } else if (texto.trim()) {
      this.pon(this.#nivel ? { t: 'titulo', nivel: this.#nivel, x: texto } : { t: 'parrafo', x: trozos, lista: this.#lista });
    }
  }
  abreTabla(): void {
    this.#tablas.push({ filas: [], celda: null, repetida: 1 });
  }
  abreFila(): void {
    this.#tablas[this.#tablas.length - 1]?.filas.push([]);
  }
  abreCelda(repetida = 1): void {
    const t = this.#tablas[this.#tablas.length - 1];
    if (t) {
      t.celda = '';
      t.repetida = repetida;
    }
  }
  cierraCelda(): void {
    const t = this.#tablas[this.#tablas.length - 1];
    if (!t || t.celda === null) return;
    const fila = t.filas[t.filas.length - 1];
    // Una celda vacía «repetida» mil veces es relleno hasta el borde de la hoja.
    const veces = t.celda ? Math.min(t.repetida, TOPES.columnas) : 1;
    for (let i = 0; fila && i < veces && fila.length < TOPES.columnas; i++) fila.push(t.celda.slice(0, TOPES.celda));
    t.celda = null;
  }
  cierraTabla(): void {
    const t = this.#tablas.pop();
    if (!t) return;
    const filas = t.filas.filter((f) => f.some((c) => c.trim())).slice(0, TOPES.filas);
    // Sin las celdas vacías del final: una hoja de cálculo las declara hasta el borde.
    for (const f of filas) while (f.length > 1 && !f[f.length - 1]!.trim()) f.pop();
    const fuera = this.#tablas[this.#tablas.length - 1];
    if (fuera) {
      if (fuera.celda !== null) fuera.celda += filas.map((f) => f.join(' · ')).join('\n');
    } else if (filas.length) this.pon({ t: 'tabla', filas });
  }
  imagen(e: Entrada | undefined): void {
    if (!e) return;
    if (!/\.(?:png|jpe?g|jfif|gif|webp|bmp|avif)$/i.test(e.nombre)) {
      this.sinLeer = true;
      return;
    }
    if (this.imagenes.length >= TOPES.imagenes) return;
    this.pon({ t: 'imagen', i: this.imagenes.length });
    this.imagenes.push(e);
  }
  vista(cortado: boolean): Vista {
    return { tipo: 'documento', bloques: this.bloques, cortado: cortado || this.lleno, imagenes: this.imagenes.length, sinLeer: this.sinLeer };
  }
}

const apagado = (a: string): boolean => /^(?:0|false|off|none)$/.test(atributo(a, 'val') ?? '');

/** Word y PowerPoint comparten el modelo: párrafos (`p`) con tramos (`r`) y letras (`t`). */
function leerParrafos(xml: string, h: Hoja, imagen: (id: string) => Entrada | undefined, diapositiva: boolean): void {
  let estilo = 0;
  let enLetras = false;
  let mudo = 0;
  let titulo = false;
  leerXml(xml, {
    basta: () => h.lleno,
    abre: (n, a, vacia) => {
      // Lo de un `Fallback` es lo mismo que ya salió, para programas viejos.
      if (n === 'Fallback' && !vacia) mudo++;
      if (mudo) return;
      if (n === 'p' && !vacia) h.abreParrafo(diapositiva && titulo ? 2 : 0);
      else if (n === 't') enLetras = !vacia;
      else if (n === 'r') estilo = 0;
      else if (n === 'b' && !diapositiva) estilo = apagado(a) ? estilo & 2 : estilo | 1;
      else if (n === 'i' && !diapositiva) estilo = apagado(a) ? estilo & 1 : estilo | 2;
      else if (n === 'rPr' && diapositiva) estilo = (atributo(a, 'b') === '1' ? 1 : 0) | (atributo(a, 'i') === '1' ? 2 : 0);
      else if (n === 'tab' && !diapositiva) h.escribe('\t', estilo);
      else if (n === 'br' || n === 'cr') h.escribe('\n', estilo);
      else if (n === 'pStyle') {
        const v = atributo(a, 'val') ?? '';
        const m = /^(?:heading|t[ií]?tulo|titre|überschrift|berschrift|заголовок|标题)\s?([1-6])/i.exec(v);
        if (m) h.esTitulo(Number(m[1]));
        else if (/^(?:title|t[ií]tulo|titre|titel)$/i.test(v)) h.esTitulo(1);
        else if (/list/i.test(v)) h.esLista();
      } else if (n === 'numPr') h.esLista();
      else if (n === 'ph') titulo = /^(?:title|ctrTitle)$/.test(atributo(a, 'type') ?? '');
      else if (n === 'tbl') h.abreTabla();
      else if (n === 'tr') h.abreFila();
      else if (n === 'tc') h.abreCelda();
      else if (n === 'blip' || n === 'imagedata') {
        const id = atributo(a, 'embed') ?? atributo(a, 'id');
        if (id) h.imagen(imagen(id));
      }
    },
    cierra: (n) => {
      if (n === 'Fallback') mudo = Math.max(0, mudo - 1);
      else if (mudo) return;
      else if (n === 't') enLetras = false;
      else if (n === 'p') h.cierraParrafo();
      else if (n === 'sp') titulo = false;
      else if (n === 'tc') h.cierraCelda();
      else if (n === 'tbl') h.cierraTabla();
    },
    texto: (t) => {
      if (enLetras && !mudo) h.escribe(t, estilo);
    },
  });
  h.cierraParrafo();
}

async function leerDocx(p: Partes): Promise<Documento> {
  const h = new Hoja();
  const rel = await p.relaciones('word/document.xml');
  const x = await p.xml('word/document.xml');
  if (!x) throw new FalloAlVer('roto');
  leerParrafos(x.xml, h, (id) => p.entrada(rel.get(id) ?? ''), false);
  return { vista: h.vista(x.cortado), imagenes: h.imagenes };
}

/** Las partes que nombra una lista del documento (`sldId`, `sheet`), en su orden. */
async function enOrden(p: Partes, de: string, etiqueta: string): Promise<{ nombre: string; parte: string }[]> {
  const x = await p.xml(de);
  if (!x) throw new FalloAlVer('roto');
  const rel = await p.relaciones(de);
  const salida: { nombre: string; parte: string }[] = [];
  leerXml(x.xml, {
    abre: (n, a) => {
      if (n !== etiqueta) return;
      const id = /(?:^|\s)[\w]+:id\s*=\s*["']([^"']+)["']/.exec(a)?.[1] ?? '';
      const parte = rel.get(id);
      if (parte) salida.push({ nombre: atributo(a, 'name') ?? '', parte });
    },
  });
  return salida;
}

async function leerPptx(p: Partes): Promise<Documento> {
  const h = new Hoja();
  const diapositivas = await enOrden(p, 'ppt/presentation.xml', 'sldId');
  let cortado = false;
  for (const [i, d] of diapositivas.entries()) {
    if (h.lleno || i >= 500) {
      cortado = true;
      break;
    }
    h.pon({ t: 'corte', n: i + 1 });
    const x = await p.xml(d.parte);
    const rel = await p.relaciones(d.parte);
    if (x) leerParrafos(x.xml, h, (id) => p.entrada(rel.get(id) ?? ''), true);
  }
  return { vista: h.vista(cortado), imagenes: h.imagenes };
}

/** «BC» → 54: la columna de una celda. */
function columna(ref: string): number {
  let n = 0;
  for (const c of ref) {
    const k = c.charCodeAt(0) - 64;
    if (k < 1 || k > 26) break;
    n = n * 26 + k;
  }
  return n - 1;
}

/** El número de serie de Excel, como fecha: 45292 → 2024-01-01. */
export function fechaDeExcel(n: number, desde1904: boolean): string {
  if (!(n >= 0 && n < 2_958_466)) return String(n);
  // El 29 de febrero de 1900 no existió, pero para Excel sí: antes de él, un día más.
  const dias = desde1904 ? n + 1462 : n < 60 ? n + 1 : n;
  const iso = new Date(Math.round((dias - 25_569) * 86_400) * 1000).toISOString();
  const hora = n % 1 ? iso.slice(11, 19) : '';
  return n < 1 && hora ? hora : hora ? `${iso.slice(0, 10)} ${hora}` : iso.slice(0, 10);
}

async function leerXlsx(p: Partes): Promise<Documento> {
  // Los textos que comparten las celdas, y qué estilos son de fecha.
  const letras: string[] = [];
  const s = await p.xml('xl/sharedStrings.xml');
  if (s) {
    let una: string | null = null;
    let enT = false;
    let fonetica = false;
    let total = 0;
    leerXml(s.xml, {
      basta: () => letras.length > 500_000 || total > 8_000_000,
      abre: (n, _a, vacia) => {
        if (n === 'si') {
          una = '';
          if (vacia) letras.push('');
        } else if (n === 't') enT = !vacia;
        else if (n === 'rPh') fonetica = !vacia;
      },
      cierra: (n) => {
        if (n === 'si') {
          letras.push((una ?? '').slice(0, TOPES.celda));
          total += una?.length ?? 0;
          una = null;
        } else if (n === 't') enT = false;
        else if (n === 'rPh') fonetica = false;
      },
      texto: (t) => {
        if (enT && !fonetica && una !== null && una.length < TOPES.celda) una += t;
      },
    });
  }
  const deFecha: boolean[] = [];
  const estilos = await p.xml('xl/styles.xml');
  if (estilos) {
    const propios = new Map<string, boolean>();
    let enCeldas = false;
    leerXml(estilos.xml, {
      abre: (n, a) => {
        if (n === 'numFmt') propios.set(atributo(a, 'numFmtId') ?? '', /[dmyhs]/i.test((atributo(a, 'formatCode') ?? '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')));
        else if (n === 'cellXfs') enCeldas = true;
        else if (n === 'xf' && enCeldas && deFecha.length < 100_000) {
          const id = atributo(a, 'numFmtId') ?? '0';
          const k = Number(id);
          deFecha.push(propios.get(id) ?? ((k >= 14 && k <= 22) || (k >= 27 && k <= 36) || (k >= 45 && k <= 47) || (k >= 50 && k <= 58)));
        }
      },
      cierra: (n) => {
        if (n === 'cellXfs') enCeldas = false;
      },
    });
  }
  const libro = await p.xml('xl/workbook.xml');
  const desde1904 = /<(?:\w+:)?workbookPr[^>]{0,400}\sdate1904\s*=\s*["'](?:1|true)["']/.test(libro?.xml.slice(0, 20_000) ?? '');

  const hojas: HojaDeCalculo[] = [];
  const todas = await enOrden(p, 'xl/workbook.xml', 'sheet');
  let celdas = 0;
  for (const { nombre, parte } of todas.slice(0, TOPES.hojas)) {
    const x = await p.xml(parte);
    if (!x) continue;
    const filas: string[][] = [];
    let lleno = false;
    let ref = '';
    let clase = '';
    let estilo = 0;
    let valor = '';
    let formula = '';
    let enValor = false;
    let enFormula = false;
    leerXml(x.xml, {
      basta: () => lleno,
      abre: (n, a, vacia) => {
        if (n === 'row') {
          const r = Number(atributo(a, 'r')) || filas.length + 1;
          // Los huecos se guardan como filas vacías, sin pasarse: quien mira quiere ver dónde está cada cosa.
          while (filas.length < Math.min(r - 1, TOPES.filas)) filas.push([]);
          if (filas.length >= TOPES.filas || celdas >= TOPES.celdas) lleno = true;
          else filas.push([]);
        } else if (n === 'c') {
          ref = atributo(a, 'r') ?? '';
          clase = atributo(a, 't') ?? '';
          estilo = Number(atributo(a, 's')) || 0;
          valor = '';
          formula = '';
        } else if (n === 'v' || n === 't') enValor = !vacia;
        else if (n === 'f') enFormula = !vacia;
      },
      cierra: (n) => {
        if (n === 'v' || n === 't') enValor = false;
        else if (n === 'f') enFormula = false;
        else if (n === 'c' && !lleno) {
          const fila = filas[filas.length - 1];
          const i = ref ? columna(ref) : (fila?.length ?? 0);
          if (!fila || i < 0) return;
          if (i >= TOPES.columnas) return;
          while (fila.length < i) fila.push('');
          const numero = Number(valor);
          fila[i] = (
            clase === 's'
              ? (letras[numero] ?? '')
              : clase === 'b'
                ? valor === '1'
                  ? 'TRUE'
                  : 'FALSE'
                : clase === '' && valor && deFecha[estilo] && Number.isFinite(numero)
                  ? fechaDeExcel(numero, desde1904)
                  : valor || (formula ? `=${formula}` : '')
          ).slice(0, TOPES.celda);
          celdas++;
        }
      },
      texto: (t) => {
        if (enValor && valor.length < 40_000) valor += t;
        else if (enFormula && formula.length < 4_000) formula += t;
      },
    });
    while (filas.length && !filas[filas.length - 1]!.some(Boolean)) filas.pop();
    hojas.push({ nombre, filas, cortada: lleno || x.cortado });
  }
  if (!hojas.length) throw new FalloAlVer('roto');
  return { vista: { tipo: 'hojas', hojas, cortado: todas.length > TOPES.hojas }, imagenes: [] };
}

/** Texto, hojas y presentaciones de OpenDocument: los tres dicen lo suyo en `content.xml`. */
async function leerOdf(p: Partes): Promise<Documento> {
  const x = await p.xml('content.xml');
  if (!x) throw new FalloAlVer('roto');
  const deCalculo = /<office:spreadsheet[\s>]/.test(x.xml);
  const h = new Hoja();
  const hojas: HojaDeCalculo[] = [];
  let hoja: HojaDeCalculo | null = null;
  let enTexto = 0;
  let enLista = 0;
  let anotacion = 0;
  let pagina = 0;
  leerXml(x.xml, {
    basta: () => h.lleno,
    abre: (n, a, vacia) => {
      if (n === 'annotation' || n === 'tracked-changes') anotacion += vacia ? 0 : 1;
      if (anotacion) return;
      if ((n === 'h' || n === 'p') && !vacia) {
        h.abreParrafo(n === 'h' ? Math.min(6, Number(atributo(a, 'outline-level')) || 1) : 0, enLista > 0);
        enTexto++;
      } else if (n === 's') h.escribe(' '.repeat(Math.min(100, Number(atributo(a, 'c')) || 1)));
      else if (n === 'tab') h.escribe('\t');
      else if (n === 'line-break') h.escribe('\n');
      else if (n === 'list' && !vacia) enLista++;
      else if (n === 'page' && !vacia) h.pon({ t: 'corte', n: ++pagina });
      else if (n === 'image') h.imagen(p.entrada((atributo(a, 'href') ?? '').replace(/^\.\//, '')));
      else if (n === 'table' && !vacia) {
        if (deCalculo) hoja = { nombre: atributo(a, 'name') ?? '', filas: [], cortada: false };
        h.abreTabla();
      } else if (n === 'table-row') h.abreFila();
      else if (n === 'table-cell' || n === 'covered-table-cell') {
        h.abreCelda(Number(atributo(a, 'number-columns-repeated')) || 1);
        if (vacia) h.cierraCelda();
      }
    },
    cierra: (n) => {
      if (n === 'annotation' || n === 'tracked-changes') anotacion = Math.max(0, anotacion - 1);
      else if (anotacion) return;
      else if (n === 'h' || n === 'p') {
        enTexto = Math.max(0, enTexto - 1);
        h.cierraParrafo();
      } else if (n === 'list') enLista = Math.max(0, enLista - 1);
      else if (n === 'table-cell' || n === 'covered-table-cell') h.cierraCelda();
      else if (n === 'table') {
        h.cierraTabla();
        const ultima = h.bloques[h.bloques.length - 1];
        if (hoja) {
          if (ultima?.t === 'tabla') {
            h.bloques.pop();
            hoja.filas = ultima.filas;
          }
          if (hojas.length < TOPES.hojas) hojas.push(hoja);
          hoja = null;
        }
      }
    },
    texto: (t) => {
      if (enTexto && !anotacion) h.escribe(t.replace(/\s+/g, ' '));
    },
  });
  if (deCalculo) return { vista: { tipo: 'hojas', hojas, cortado: x.cortado || h.lleno }, imagenes: [] };
  return { vista: h.vista(x.cortado), imagenes: h.imagenes };
}

export async function leerOficina(clase: ClaseDeOficina, lector: LectorDeBytes, d: Directorio): Promise<Documento> {
  const p = new Partes(lector, d);
  if (clase === 'docx') return leerDocx(p);
  if (clase === 'pptx') return leerPptx(p);
  if (clase === 'xlsx') return leerXlsx(p);
  return leerOdf(p);
}
