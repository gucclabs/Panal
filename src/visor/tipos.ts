/**
 * Panal — lo que el cuarto aislado le puede mandar a la página.
 *
 * El obrero (`obrero/`) lee un archivo que ha mandado otro. Se cuenta con que
 * uno hecho a propósito consiga engañarlo del todo, así que la página no se fía
 * de lo que llega: solo acepta estas formas, con estos topes, y lo copia campo a
 * campo (`leerVista`). Texto, números y píxeles; nunca HTML, ni un archivo que
 * vaya a interpretar.
 */

/** Por qué no se enseña un archivo. */
export type MotivoDeNo = 'formato' | 'cerrado' | 'roto' | 'grande' | 'tiempo' | 'navegador';

export class FalloAlVer extends Error {
  readonly motivo: MotivoDeNo;
  constructor(motivo: MotivoDeNo) {
    super(motivo);
    this.name = 'FalloAlVer';
    this.motivo = motivo;
  }
}

/** Un trozo de párrafo: el texto y, si lleva, 1 = negrita, 2 = cursiva, 3 = las dos. */
export type Trozo = [texto: string, estilo: number];

export type Bloque =
  | { t: 'titulo'; nivel: number; x: string }
  | { t: 'parrafo'; x: Trozo[]; lista: boolean }
  | { t: 'tabla'; filas: string[][] }
  /** La imagen número `i` del documento: se pide aparte. */
  | { t: 'imagen'; i: number }
  /** Empieza otra diapositiva. */
  | { t: 'corte'; n: number };

export interface HojaDeCalculo {
  nombre: string;
  filas: string[][];
  cortada: boolean;
}

export interface EntradaALaVista {
  nombre: string;
  tamano: number;
  /** Va con contraseña, o de un formato del que solo se saben los nombres: no se puede mirar. */
  cerrada: boolean;
}

export type Vista =
  | { tipo: 'imagen'; mapa: ImageBitmap; ancho: number; alto: number; animada: boolean }
  /** `medidas`: el ancho y el alto de cada página, en puntos. */
  | { tipo: 'pdf'; medidas: [number, number][]; paginas: number }
  | { tipo: 'texto'; texto: string; cortado: boolean; raros: boolean }
  | { tipo: 'documento'; bloques: Bloque[]; cortado: boolean; imagenes: number; sinLeer: boolean }
  | { tipo: 'hojas'; hojas: HojaDeCalculo[]; cortado: boolean }
  | { tipo: 'comprimido'; entradas: EntradaALaVista[]; total: number }
  /** Una página o un dibujo SVG: su código. La vista la pinta otro marco, sin scripts. */
  | { tipo: 'pagina'; fuente: string; svg: boolean; cortado: boolean; raros: boolean }
  | { tipo: 'medio'; video: boolean; mime: string };

/** Lo que dice un PDF por dentro: para revisarlo como se revisa un mensaje. */
export interface TextoDePdf {
  texto: string;
  enlaces: string[];
}

export const TOPES = {
  /** Lo que se enseña de un texto. */
  texto: 1_000_000,
  bloques: 6_000,
  trozos: 400,
  filas: 2_000,
  columnas: 80,
  celda: 2_000,
  celdas: 60_000,
  hojas: 30,
  entradas: 3_000,
  paginas: 2_000,
  imagenes: 200,
  nombre: 400,
  enlaces: 200,
  /** El lado más largo de un dibujo que se acepta. */
  lado: 5_000,
} as const;

/** Los únicos tipos con los que se reproduce un audio o un vídeo. */
export const MEDIOS = ['video/mp4', 'video/webm', 'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/wav', 'audio/flac', 'audio/aac'] as const;

const objeto = (x: unknown): Record<string, unknown> => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : {});
const texto = (x: unknown, max: number): string => (typeof x === 'string' ? x.slice(0, max) : '');
const entero = (x: unknown, max: number): number => (typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(0, Math.floor(x))) : 0);
const lista = <T>(x: unknown, max: number, de: (y: unknown) => T): T[] => (Array.isArray(x) ? x.slice(0, max).map(de) : []);

/** Un dibujo, si lo es de verdad y tiene un tamaño razonable. */
export function leerMapa(x: unknown): ImageBitmap | null {
  if (typeof ImageBitmap === 'undefined' || !(x instanceof ImageBitmap)) return null;
  return x.width > 0 && x.height > 0 && x.width <= TOPES.lado && x.height <= TOPES.lado ? x : null;
}

function leerBloque(x: unknown): Bloque {
  const b = objeto(x);
  switch (b.t) {
    case 'titulo':
      return { t: 'titulo', nivel: Math.max(1, entero(b.nivel, 6)), x: texto(b.x, 4_000) };
    case 'tabla':
      return { t: 'tabla', filas: lista(b.filas, TOPES.filas, (f) => lista(f, TOPES.columnas, (c) => texto(c, TOPES.celda))) };
    case 'imagen':
      return { t: 'imagen', i: entero(b.i, TOPES.imagenes) };
    case 'corte':
      return { t: 'corte', n: entero(b.n, TOPES.paginas) };
    default:
      return {
        t: 'parrafo',
        lista: b.lista === true,
        x: lista(b.x, TOPES.trozos, (y): Trozo => (Array.isArray(y) ? [texto(y[0], 100_000), entero(y[1], 3)] : ['', 0])),
      };
  }
}

/** Lo que ha contestado el obrero, copiado campo a campo, o null si no tiene ninguna de las formas. */
export function leerVista(x: unknown): Vista | null {
  const v = objeto(x);
  switch (v.tipo) {
    case 'imagen': {
      const mapa = leerMapa(v.mapa);
      return mapa && { tipo: 'imagen', mapa, ancho: entero(v.ancho, 1e6), alto: entero(v.alto, 1e6), animada: v.animada === true };
    }
    case 'pdf': {
      const medidas = lista(v.medidas, TOPES.paginas, (m): [number, number] => {
        const [a, b] = Array.isArray(m) ? m : [];
        // Una página de 0 o de un kilómetro desharía la pantalla: se le da la forma de un folio.
        const bien = (n: unknown): n is number => typeof n === 'number' && n >= 10 && n <= 20_000;
        return bien(a) && bien(b) && a / b < 50 && b / a < 50 ? [a, b] : [595, 842];
      });
      return medidas.length ? { tipo: 'pdf', medidas, paginas: Math.max(medidas.length, entero(v.paginas, 1e6)) } : null;
    }
    case 'texto':
      return { tipo: 'texto', texto: texto(v.texto, TOPES.texto), cortado: v.cortado === true, raros: v.raros === true };
    case 'documento':
      return {
        tipo: 'documento',
        bloques: lista(v.bloques, TOPES.bloques, leerBloque),
        cortado: v.cortado === true,
        imagenes: entero(v.imagenes, TOPES.imagenes),
        sinLeer: v.sinLeer === true,
      };
    case 'hojas':
      return {
        tipo: 'hojas',
        cortado: v.cortado === true,
        hojas: lista(v.hojas, TOPES.hojas, (y) => {
          const h = objeto(y);
          return {
            nombre: texto(h.nombre, TOPES.nombre),
            filas: lista(h.filas, TOPES.filas, (f) => lista(f, TOPES.columnas, (c) => texto(c, TOPES.celda))),
            cortada: h.cortada === true,
          };
        }),
      };
    case 'comprimido':
      return {
        tipo: 'comprimido',
        total: entero(v.total, 1e9),
        entradas: lista(v.entradas, TOPES.entradas, (y) => {
          const e = objeto(y);
          return { nombre: texto(e.nombre, TOPES.nombre), tamano: entero(e.tamano, 1e15), cerrada: e.cerrada === true };
        }),
      };
    case 'pagina':
      return { tipo: 'pagina', fuente: texto(v.fuente, TOPES.texto), svg: v.svg === true, cortado: v.cortado === true, raros: v.raros === true };
    case 'medio': {
      const mime = MEDIOS.find((m) => m === v.mime);
      return mime ? { tipo: 'medio', video: v.video === true, mime } : null;
    }
    default:
      return null;
  }
}

export function leerTextoDePdf(x: unknown): TextoDePdf {
  const v = objeto(x);
  return { texto: texto(v.texto, 400_000), enlaces: lista(v.enlaces, TOPES.enlaces, (e) => texto(e, 2_000)).filter(Boolean) };
}

/** Una entrada de un comprimido, para verla en otro cuarto: aquí no se mira. */
export function leerEntradaSuelta(x: unknown): { nombre: string; archivo: Blob } | null {
  const v = objeto(x);
  return v.bytes instanceof ArrayBuffer ? { nombre: texto(v.nombre, TOPES.nombre), archivo: new Blob([v.bytes]) } : null;
}
