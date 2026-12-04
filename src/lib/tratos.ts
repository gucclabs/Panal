/**
 * Los tratos desde la web: hablar con el buzón y firmar.
 *
 * El formato (qué se firma, cómo se cifra la descripción) está en el SDK
 * (`sdk/src/tratos.ts`) y el buzón lo comprueba con su copia
 * (`bot/src/tratos.ts`). Aquí solo está lo de la web: las peticiones, las
 * firmas con la wallet y dónde se guarda la clave de cada trato.
 *
 * LA CLAVE
 *
 * Va en el fragmento del enlace (`#k=…`), que el navegador no manda a ningún
 * servidor. Se guarda también en este navegador, para que quien vuelva a la
 * página sin el enlace completo —desde el historial, o desde «Mis tratos»—
 * pueda seguir leyendo. Quien la pierda y no tenga el enlace ve los términos,
 * que van en claro, pero no la descripción.
 */

import type { Address, Hex } from 'viem';
import {
  accesoDeTrato,
  cifrarOferta,
  estadoDeTrato,
  hashDeOferta,
  mensajeDeAceptar,
  mensajeDeCancelar,
  mensajeDeOferta,
  type ContenidoDeOferta,
  type EstadoDeTrato,
  type RolDeTrato,
  type TerminosDeTrato,
  type Trato,
  verificadorDeAcceso,
  leerEnlaceDeTrato,
  esIdDeTrato,
  esClaveDeTrato,
} from '@panal/sdk';
import { BUZON_BASE } from '@/lib/botEndpoint';

export type TratoLeido = Trato & { estado: EstadoDeTrato };

type Firmar = (mensaje: string) => Promise<Hex>;

/** Un fallo del buzón, con su código para decir algo útil. */
export class ErrorDeTrato extends Error {
  readonly status: number;
  readonly codigo: string;
  constructor(status: number, codigo: string) {
    super(`trato ${status}: ${codigo}`);
    this.status = status;
    this.codigo = codigo;
  }
}

const url = (id: string, accion = '') => `${BUZON_BASE}/trato/${id}${accion ? `/${accion}` : ''}`;

async function pedir(u: string, cuerpo?: unknown): Promise<TratoLeido> {
  const res = await fetch(u, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: cuerpo === undefined ? undefined : { 'content-type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(15_000),
  });
  const datos = (await res.json().catch(() => ({}))) as Partial<TratoLeido> & { error?: string };
  if (!res.ok) throw new ErrorDeTrato(res.status, datos.error ?? 'error');
  // El estado se calcula aquí si no viene: un buzón anterior solo lo mandaba en
  // el GET, y sin él la página se quedaba sin saber qué enseñar.
  const trato = datos as TratoLeido;
  return { ...trato, estado: trato.estado ?? estadoDeTrato(trato) };
}

/**
 * El trato de un enlace pegado, o null. Vale el de la web
 * (`https://panal.lat/trato/<id>#k=<clave>`), el de la app (`panal://trato/…`)
 * y la ruta sola, pero siempre entero: sin la clave de detrás de `#k=` la
 * descripción no se puede leer. Lo lee el SDK, igual que la app y el buzón.
 */
export function tratoDeEnlace(texto: string): { id: string; clave: string } | null {
  const t = leerEnlaceDeTrato(texto);
  return t && esIdDeTrato(t.id) && esClaveDeTrato(t.clave) ? t : null;
}

/** El trato tal cual está en el buzón. null si no existe (o ya se borró). */
export async function leerTrato(id: string): Promise<TratoLeido | null> {
  try {
    return await pedir(url(id));
  } catch (err) {
    if (err instanceof ErrorDeTrato && err.status === 404) return null;
    throw err;
  }
}

/** Arma y firma una oferta: cifra el contenido con la clave del enlace y firma términos y sobre. */
async function ofertaFirmada(
  id: string,
  n: number,
  de: Address,
  rol: RolDeTrato,
  terminos: TerminosDeTrato,
  contenido: ContenidoDeOferta,
  clave: string,
  firmar: Firmar,
) {
  const sobre = cifrarOferta(contenido, clave, id);
  const hash = hashDeOferta(id, n, de, rol, terminos, sobre);
  const firma = await firmar(mensajeDeOferta(id, n, rol, terminos, hash));
  return { de, rol, terminos, sobre, firma };
}

export async function crearTrato(p: {
  id: string;
  clave: string;
  de: Address;
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  contenido: ContenidoDeOferta;
  firmar: Firmar;
}): Promise<TratoLeido> {
  const oferta = await ofertaFirmada(p.id, 1, p.de, p.rol, p.terminos, p.contenido, p.clave, p.firmar);
  // El verificador: con él, el buzón solo deja entrar a quien tenga el enlace entero.
  const verificador = verificadorDeAcceso(accesoDeTrato(p.clave, p.id));
  const t = await pedir(url(p.id), { rolDelCreador: p.rol, oferta, verificador });
  guardarClave(p.id, p.clave);
  return t;
}

export async function contraofertar(p: {
  trato: Trato;
  clave: string;
  de: Address;
  rol: RolDeTrato;
  terminos: TerminosDeTrato;
  contenido: ContenidoDeOferta;
  firmar: Firmar;
}): Promise<TratoLeido> {
  const n = p.trato.ofertas.length + 1;
  const oferta = await ofertaFirmada(p.trato.id, n, p.de, p.rol, p.terminos, p.contenido, p.clave, p.firmar);
  const t = await pedir(url(p.trato.id, 'oferta'), { ...oferta, acceso: accesoDeTrato(p.clave, p.trato.id) });
  guardarClave(p.trato.id, p.clave);
  return t;
}

/**
 * Acepta la última oferta, que tiene que ser de la otra parte. Con el acceso
 * del enlace: si quien acepta entra por primera vez, el buzón lo pide.
 */
export async function aceptarTrato(
  trato: Trato,
  clave: string | null,
  por: Address,
  firmar: Firmar,
): Promise<TratoLeido> {
  const ultima = trato.ofertas[trato.ofertas.length - 1]!;
  const hash = hashDeOferta(trato.id, ultima.n, ultima.de, ultima.rol, ultima.terminos, ultima.sobre);
  const firma = await firmar(mensajeDeAceptar(trato.id, ultima.n, ultima.terminos, hash));
  const acceso = clave ? accesoDeTrato(clave, trato.id) : undefined;
  return pedir(url(trato.id, 'acepto'), { por, n: ultima.n, firma, acceso });
}

export async function cancelarTrato(id: string, por: Address, firmar: Firmar): Promise<TratoLeido> {
  const firma = await firmar(mensajeDeCancelar(id));
  return pedir(url(id, 'cancelo'), { por, firma });
}

/** Le dice al buzón qué encargo paga el trato. Lo comprueba él en la cadena. */
export async function apuntarEncargo(id: string, taskId: bigint): Promise<TratoLeido> {
  return pedir(url(id, 'tarea'), { taskId: taskId.toString() });
}

/* ── las claves de este navegador ──────────────────────────────────────── */

const ALMACEN = 'panal:tratos';
/** Más que esto no se guarda: los más viejos se van primero. */
const MAX_GUARDADOS = 100;

interface Guardado {
  clave: string;
  ts: number;
}

function leerAlmacen(): Record<string, Guardado> {
  try {
    const crudo = localStorage.getItem(ALMACEN);
    const v = crudo ? (JSON.parse(crudo) as unknown) : {};
    return v && typeof v === 'object' ? (v as Record<string, Guardado>) : {};
  } catch {
    return {};
  }
}

export function guardarClave(id: string, clave: string): void {
  try {
    const todos = leerAlmacen();
    todos[id] = { clave, ts: Date.now() };
    const orden = Object.entries(todos).sort((a, b) => b[1].ts - a[1].ts).slice(0, MAX_GUARDADOS);
    localStorage.setItem(ALMACEN, JSON.stringify(Object.fromEntries(orden)));
  } catch {
    // Sin almacenamiento (modo privado): queda el enlace, que es lo que manda.
  }
}

export function claveGuardada(id: string): string | null {
  return leerAlmacen()[id]?.clave ?? null;
}

/** Los tratos de este navegador, del más reciente al más viejo. */
export function tratosGuardados(): { id: string; clave: string; ts: number }[] {
  return Object.entries(leerAlmacen())
    .map(([id, g]) => ({ id, clave: g.clave, ts: g.ts }))
    .sort((a, b) => b.ts - a.ts);
}

/** El importe de unos términos en el idioma de la página: «35 USDC», «0,5 MON». */
export function importeLegible(t: TerminosDeTrato, idioma: string): string {
  return `${new Intl.NumberFormat(idioma, { maximumFractionDigits: 18 }).format(Number(t.precio))} ${t.moneda}`;
}

/** Unos días en el idioma de la página: «5 días», «1 day». */
export function diasLegibles(n: number, idioma: string): string {
  try {
    return new Intl.NumberFormat(idioma, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(n);
  } catch {
    return `${n} d`;
  }
}

/**
 * Quita los separadores de miles del idioma de quien escribe, SOLO cuando no
 * hay duda: el SDK lee una coma o un punto como decimal, y en español «5.50»
 * es cinco con cincuenta, no quinientos cincuenta.
 *
 * Se quitan si el texto lleva también el decimal del idioma («1.000,5») o si
 * tiene la forma exacta de unos miles («1.500» en español, «1,500» en inglés).
 * En cualquier otro caso se deja como está, y debajo del campo se ve el
 * importe tal como se va a firmar.
 */
export function sinMiles(texto: string, idioma: string): string {
  const partes = new Intl.NumberFormat(idioma).formatToParts(1_000_000.5);
  const miles = partes.find((p) => p.type === 'group')?.value;
  const decimal = partes.find((p) => p.type === 'decimal')?.value ?? '.';
  const t = texto.trim().replace(/\s/g, '');
  if (!miles || miles === decimal || /\s/.test(miles) || !t.includes(miles)) return t;
  const g = miles.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const soloMiles = new RegExp(`^\\d{1,3}(${g}\\d{3})+$`).test(t);
  return soloMiles || t.includes(decimal) ? t.split(miles).join('') : t;
}
