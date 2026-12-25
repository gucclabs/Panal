/**
 * Los anuncios de Panal: eventos y descuentos con fecha, versiones y agentes
 * nuevos. Los enseñan la web y la app, en la campana y en su pestaña.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * DE DÓNDE SALEN
 *
 * De un archivo público, `panal.lat/anuncios.json` (`public/anuncios.json`),
 * con sus textos en los diez idiomas. Un archivo y no una lista escrita en el
 * código porque la app viaja entera dentro del APK: así un anuncio nuevo le
 * llega al teléfono sin sacar otra versión.
 *
 * QUÉ PUEDE HACER UN ANUNCIO, Y QUÉ NO
 *
 * Un anuncio es TEXTO y un destino de la propia Panal. Quien consiguiera
 * cambiar ese archivo podría escribir una mentira, pero no mandar a nadie fuera
 * («verifica tu wallet en…»): el destino tiene que ser una página de la lista
 * de abajo. Por eso no se admite ningún enlace, ni HTML, ni una imagen que no
 * sea de la carpeta de anuncios. Lo que no cuadre no se enseña.
 *
 * Sin i18next ni nada del navegador: lo prueban `scripts/test-anuncios.ts`.
 * ───────────────────────────────────────────────────────────────────────────
 */

/**
 * `evento`: algo con fecha que pide comprar —un descuento, un regalo—.
 * `novedad`: una versión o algo nuevo de Panal. `agente`: agentes nuevos.
 */
export type ClaseDeAnuncio = 'evento' | 'novedad' | 'agente';

export interface TextoDeAnuncio {
  /** Con la parte que va en miel entre asteriscos («80 % menos *en cinco agentes*»). */
  titulo: string;
  texto: string;
  /** La línea de la campana y de la notificación: corta. */
  aviso: string;
  boton: string;
}

/** Los precios normales de quienes rebajan, en una sola moneda. */
export interface Rebajas {
  /** El símbolo, como lo escribe la web: «USDC», «MON», «$PANAL». */
  moneda: string;
  /** Por wallet (en minúsculas): su precio normal, y si vende tamaños, el de cada uno en su orden. */
  antes: Record<string, number[]>;
}

export interface Anuncio {
  id: string;
  clase: ClaseDeAnuncio;
  /** Desde cuándo se enseña (epoch, ms). */
  publicado: number;
  /** Cuándo empieza y acaba lo que anuncia. Sin ellas, no tiene fechas. */
  desde: number | null;
  hasta: number | null;
  /**
   * El último día, como se dice (AAAA-MM-DD). Aparte de `hasta` porque el mundo
   * tiene varios: un descuento «del 25» acaba cuando es 26 en todas partes.
   */
  ultimoDia: string | null;
  /** Una página de Panal: `/mercado`, `/agente/0x…`, `/eventos#navidad-2026`. */
  enlace: string;
  /** El dibujo de la casa que lo acompaña. */
  pieza: DibujoDeAnuncio;
  /** El nombre de su imagen en `/anuncios/`, sin extensión. */
  imagen: string | null;
  /** Las wallets de los agentes que participan. */
  agentes: string[];
  /** Si es un descuento, lo que cuestan esos agentes sin él. Ver `lib/rebajas.ts`. */
  rebajas: Rebajas | null;
  textos: Partial<Record<string, TextoDeAnuncio>> & { en: TextoDeAnuncio };
}

/** Los dibujos que puede llevar: los que están en la web y dentro del APK. */
export const DIBUJOS = ['regalo', 'chat', 'telefono', 'agente', 'mercado', 'trato', 'reputacion', 'moneda', 'tablon', 'candado'] as const;
export type DibujoDeAnuncio = (typeof DIBUJOS)[number];

/** Las páginas a las que puede llevar un anuncio. */
const DESTINO =
  /^\/(?:mercado|tablon|tratos|chats|eventos|novedades|app|token|cik|en-vivo|crear-agente|hoja-de-ruta|agente\/0x[0-9a-fA-F]{40})(?:#[a-z0-9-]{1,40})?$/;

/** Si `ruta` es una página de Panal a la que un anuncio puede mandar. */
export function destinoValido(ruta: unknown): ruta is string {
  return typeof ruta === 'string' && DESTINO.test(ruta);
}

const MAX_ANUNCIOS = 40;
/** Lo que pesa el archivo como mucho: diez idiomas y cuarenta anuncios caben de sobra. */
export const MAX_BYTES_DE_ANUNCIOS = 256 * 1024;

/** Los caracteres que no se ven o le dan la vuelta al texto, y los saltos. */
// eslint-disable-next-line no-control-regex
const INVISIBLES = /[\u0000-\u001f\u007f\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

function texto(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const limpio = v.replace(INVISIBLES, ' ').trim();
  return limpio && limpio.length <= max ? limpio : null;
}

function momento(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(v)) return null;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : ms;
}

function leerTextos(v: unknown): Anuncio['textos'] | null {
  if (!v || typeof v !== 'object') return null;
  const out: Partial<Record<string, TextoDeAnuncio>> = {};
  for (const [idioma, crudo] of Object.entries(v as Record<string, unknown>).slice(0, 20)) {
    if (!/^[a-z]{2}$/.test(idioma) || !crudo || typeof crudo !== 'object') continue;
    const c = crudo as Record<string, unknown>;
    const titulo = texto(c.titulo, 90);
    const cuerpo = texto(c.texto, 320);
    const aviso = texto(c.aviso, 140);
    const boton = texto(c.boton, 40);
    if (titulo && cuerpo && aviso && boton) out[idioma] = { titulo, texto: cuerpo, aviso, boton };
  }
  // El inglés es el de quien no tenga el suyo: sin él no hay anuncio.
  return out.en ? (out as Anuncio['textos']) : null;
}

/**
 * Los precios normales. El de un agente que no participa o que está mal escrito
 * se ignora: se queda sin etiqueta de descuento, que es quedarse corto.
 */
function leerRebajas(v: unknown, agentes: readonly string[]): Rebajas | null {
  if (!v || typeof v !== 'object') return null;
  const { moneda, antes } = v as Record<string, unknown>;
  if (typeof moneda !== 'string' || !/^\$?[A-Z]{2,8}$/.test(moneda) || !antes || typeof antes !== 'object') return null;
  const participan = new Set(agentes.map((a) => a.toLowerCase()));
  const out: Record<string, number[]> = {};
  for (const [wallet, crudo] of Object.entries(antes as Record<string, unknown>).slice(0, 12)) {
    const k = wallet.toLowerCase();
    if (!participan.has(k) || !Array.isArray(crudo) || crudo.length === 0 || crudo.length > 8) continue;
    const precios = crudo.map((p) => (typeof p === 'string' && /^\d{1,9}(?:\.\d{1,6})?$/.test(p) ? Number(p) : 0));
    if (precios.every((p) => p > 0)) out[k] = precios;
  }
  return Object.keys(out).length > 0 ? { moneda, antes: out } : null;
}

/** Un anuncio del archivo, comprobado entero, o `null`. */
export function leerAnuncio(v: unknown): Anuncio | null {
  if (!v || typeof v !== 'object') return null;
  const a = v as Record<string, unknown>;
  if (typeof a.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,48}$/.test(a.id)) return null;
  if (a.clase !== 'evento' && a.clase !== 'novedad' && a.clase !== 'agente') return null;
  const publicado = momento(a.publicado);
  if (publicado === null || !destinoValido(a.enlace)) return null;
  const desde = a.desde === undefined ? null : momento(a.desde);
  const hasta = a.hasta === undefined ? null : momento(a.hasta);
  // Una fecha escrita y mal escrita lo tira: un descuento sin su final duraría siempre.
  if ((a.desde !== undefined && desde === null) || (a.hasta !== undefined && hasta === null)) return null;
  if (desde !== null && hasta !== null && hasta <= desde) return null;
  const ultimoDia = a.ultimoDia === undefined ? null : a.ultimoDia;
  if (ultimoDia !== null && (typeof ultimoDia !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(ultimoDia) || Number.isNaN(Date.parse(ultimoDia)))) return null;
  const pieza = DIBUJOS.find((d) => d === a.pieza);
  const textos = leerTextos(a.textos);
  if (!pieza || !textos) return null;
  const imagen = typeof a.imagen === 'string' && /^[a-z0-9][a-z0-9-]{0,40}$/.test(a.imagen) ? a.imagen : null;
  const agentes = Array.isArray(a.agentes)
    ? a.agentes.filter((x): x is string => typeof x === 'string' && /^0x[0-9a-fA-F]{40}$/.test(x)).slice(0, 12)
    : [];
  // Un descuento sin final duraría siempre: sin él, el anuncio sale pero no etiqueta a nadie.
  const rebajas = a.clase === 'evento' && hasta !== null ? leerRebajas(a.rebajas, agentes) : null;
  return { id: a.id, clase: a.clase, publicado, desde, hasta, ultimoDia, enlace: a.enlace, pieza, imagen, agentes, rebajas, textos };
}

/** La lista del archivo: los que valen, sin repetidos. Nunca lanza. */
export function leerAnuncios(datos: unknown): Anuncio[] {
  const lista = datos && typeof datos === 'object' ? (datos as { anuncios?: unknown }).anuncios : null;
  if (!Array.isArray(lista)) return [];
  const vistos = new Set<string>();
  const out: Anuncio[] = [];
  for (const crudo of lista.slice(0, MAX_ANUNCIOS)) {
    const a = leerAnuncio(crudo);
    if (!a || vistos.has(a.id)) continue;
    vistos.add(a.id);
    out.push(a);
  }
  return out;
}

/** `siempre`: no tiene fechas. */
export type EstadoDeAnuncio = 'pronto' | 'abierto' | 'terminado' | 'siempre';

export function estadoDeAnuncio(a: Pick<Anuncio, 'desde' | 'hasta'>, ahora = Date.now()): EstadoDeAnuncio {
  if (a.hasta !== null && ahora >= a.hasta) return 'terminado';
  if (a.desde !== null && ahora < a.desde) return 'pronto';
  return a.desde === null && a.hasta === null ? 'siempre' : 'abierto';
}

const DIA = 86_400_000;
/** Uno terminado se queda una semana, para quien llega tarde; uno sin fechas, tres meses. */
const TRAS_TERMINAR = 7 * DIA;
const SIN_FECHAS = 90 * DIA;

/** Los que se enseñan ahora: lo abierto primero, después lo más nuevo, y al final lo terminado. */
export function anunciosALaVista(todos: readonly Anuncio[], ahora = Date.now()): Anuncio[] {
  const peso: Record<EstadoDeAnuncio, number> = { abierto: 0, pronto: 1, siempre: 2, terminado: 3 };
  return todos
    .filter((a) => {
      if (a.publicado > ahora) return false;
      const e = estadoDeAnuncio(a, ahora);
      if (e === 'terminado') return ahora - (a.hasta ?? 0) < TRAS_TERMINAR;
      return e !== 'siempre' || ahora - a.publicado < SIN_FECHAS;
    })
    .sort((a, b) => {
      const [x, y] = [estadoDeAnuncio(a, ahora), estadoDeAnuncio(b, ahora)];
      if (peso[x] !== peso[y]) return peso[x] - peso[y];
      // De los abiertos, el que antes se acaba.
      if (x === 'abierto') return (a.hasta ?? Infinity) - (b.hasta ?? Infinity);
      return b.publicado - a.publicado;
    });
}

/** Sus textos en el idioma de quien mira; si no está, en inglés. */
export function textoDeAnuncio(a: Anuncio, idioma: string): TextoDeAnuncio {
  return a.textos[idioma.slice(0, 2).toLowerCase()] ?? a.textos.en;
}

/** El título sin las marcas de la parte en miel: para la campana y las notificaciones. */
export function tituloLiso(t: TextoDeAnuncio): string {
  return t.titulo.replace(/\*/g, '');
}

/**
 * Hasta cuándo, como se dice: su último día, y si es hoy (en el calendario de
 * quien mira, o porque le quedan menos de 24 horas). `null` si no tiene final.
 */
export function finDeAnuncio(a: Pick<Anuncio, 'hasta' | 'ultimoDia'>, idioma: string, ahora = Date.now()): { hoy: boolean; dia: string } | null {
  if (a.hasta === null) return null;
  // El final es el primer instante en que ya NO vale: un minuto antes todavía es su último día.
  const ultimo = a.ultimoDia ?? new Date(a.hasta - 60_000).toISOString().slice(0, 10);
  const d = new Date(ahora);
  const hoy = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  let dia = ultimo;
  try {
    // A mediodía y en UTC: el mismo día en todos los países.
    dia = new Date(`${ultimo}T12:00:00Z`).toLocaleDateString(idioma, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  } catch {
    /* un idioma que el navegador no conoce: la fecha tal cual */
  }
  return { hoy: hoy >= ultimo || a.hasta - ahora <= DIA, dia };
}
