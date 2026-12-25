/**
 * La campana: todo lo que le ha pasado a una wallet en Panal, en una lista.
 *
 * ───────────────────────────────────────────────────────────────────────────
 * Aquí está QUÉ merece un aviso y cuándo; las palabras las pone cada interfaz,
 * en su idioma. Lo usan la web y la app, para que las dos digan lo mismo, y es
 * código sin red ni navegador: lo prueba `scripts/test-campana.ts`.
 *
 * De cada encargo sale UN aviso, el de cómo está ahora: tres avisos del mismo
 * encargo («te lo han encargado», «entregado», «cobrado») serían tres renglones
 * para contar uno. El número del encargo y el estado hacen su nombre, así que
 * cuando cambia de estado es otro aviso, y vuelve a estar sin leer.
 *
 * Nunca llevan el texto del encargo: un aviso acaba en la pantalla de bloqueo.
 * ───────────────────────────────────────────────────────────────────────────
 */

import { stripHiddenText } from '@panal/sdk';
import type { Anuncio } from '@/lib/anuncios';
import { estadoDeAnuncio } from '@/lib/anuncios';
import type { IdDeLogro, Logro, RegaloDeChat } from '@/lib/recompensas';

/** Un encargo como lo cuenta el indexador (`/index/tasks?address=…`). */
export interface EncargoDelIndice {
  id: string;
  cliente: string;
  trabajador: string | null;
  estado: 'open' | 'delivered' | 'completed' | 'disputed' | 'cancelled';
  /** Unidades mínimas de su moneda. */
  importe: bigint;
  moneda: string;
  /** Epoch, en segundos. */
  creado: number;
  cambio: number;
  aceptado: number | null;
  /** Cómo se cerró: 'Approved', 'Timeout', 'Rejected'… Los del escrow v2 no lo traen. */
  cierre: string | null;
  cadena: 'monad' | 'base';
}

const DIRECCION = /^0x[0-9a-fA-F]{40}$/;
const ESTADOS = new Set(['open', 'delivered', 'completed', 'disputed', 'cancelled']);

/** Los encargos de la respuesta del indexador, comprobados uno a uno. */
export function leerEncargosDelIndice(datos: unknown): EncargoDelIndice[] {
  const lista = datos && typeof datos === 'object' ? (datos as { tasks?: unknown }).tasks : null;
  if (!Array.isArray(lista)) return [];
  const hora = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : null);
  const out: EncargoDelIndice[] = [];
  for (const t of lista as Record<string, unknown>[]) {
    if (!t || typeof t.taskId !== 'string' || !/^\d{1,20}$/.test(t.taskId)) continue;
    if (typeof t.client !== 'string' || !DIRECCION.test(t.client)) continue;
    if (typeof t.status !== 'string' || !ESTADOS.has(t.status)) continue;
    const creado = hora(t.createdTs);
    if (creado === null) continue;
    out.push({
      id: t.taskId,
      cliente: t.client.toLowerCase(),
      trabajador: typeof t.worker === 'string' && DIRECCION.test(t.worker) && !/^0x0{40}$/.test(t.worker) ? t.worker.toLowerCase() : null,
      estado: t.status as EncargoDelIndice['estado'],
      importe: typeof t.amount === 'string' && /^\d{1,40}$/.test(t.amount) ? BigInt(t.amount) : 0n,
      moneda: typeof t.coin === 'string' && /^[$A-Za-z0-9]{1,10}$/.test(t.coin) ? t.coin : '',
      creado,
      cambio: hora(t.updatedTs) ?? creado,
      aceptado: hora(t.acceptedTs),
      cierre: typeof t.cierre === 'string' && /^[A-Za-z]{1,20}$/.test(t.cierre) ? t.cierre : null,
      cadena: t.cadena === 'base' ? 'base' : 'monad',
    });
  }
  return out;
}

/** Los cierres que decidió una disputa. */
export const CIERRES_DE_DISPUTA: ReadonlySet<string> = new Set(['Arbitrated', 'AutoArbitrated', 'DisputeExpired']);

export type ClaseDeAviso = 'dinero' | 'mensajes' | 'eventos' | 'recompensas' | 'panal';
export const CLASES_DE_AVISO: readonly ClaseDeAviso[] = ['dinero', 'mensajes', 'eventos', 'recompensas', 'panal'];

export type MotivoDeEncargo =
  // De quien paga
  | 'aceptado'
  | 'entregado'
  | 'liberado'
  | 'devuelto'
  // De quien trabaja
  | 'encargo'
  | 'cobrado'
  | 'cancelado'
  // De los dos
  | 'disputa'
  | 'resuelta'
  | 'acuerdo';

interface Base {
  /** Su nombre: el mismo aviso tiene siempre el mismo, y por él se sabe si está leído. */
  id: string;
  clase: ClaseDeAviso;
  /** Epoch, en ms. */
  cuando: number;
}

export type AvisoDeCampana = Base &
  (
    | { tipo: 'encargo'; motivo: MotivoDeEncargo; encargo: EncargoDelIndice; rol: 'cliente' | 'trabajador'; otra: string | null }
    | { tipo: 'trato'; motivo: 'oferta' | 'aceptado' | 'cancelado'; trato: string; importe: { cantidad: string; moneda: string } | null }
    | { tipo: 'mensaje'; encargo: string; rol: 'cliente' | 'trabajador'; otra: string | null }
    | { tipo: 'anuncio'; motivo: 'nuevo' | 'acaba'; anuncio: Anuncio }
    | { tipo: 'regalo'; motivo: 'nuevo' | 'acaba'; regalo: RegaloDeChat }
    | { tipo: 'logro'; logro: IdDeLogro }
  );

/** Una página escrita dentro de un nombre: «https:…», «www.…», «panal-ayuda.com». */
const CON_PAGINA = /https?:|www\.|[a-z0-9]\.[a-z]{2,24}(?![a-z0-9])/i;
const MAX_NOMBRE = 40;

/**
 * El nombre de un agente para un aviso, o `null` si hay que enseñar su dirección.
 *
 * El nombre lo escribe su dueño, pero el aviso lo da Panal: sale con su dibujo, y en
 * la pantalla de bloqueo. Uno con una página dentro («Soporte: verifica tu wallet en
 * panal-ayuda.com») no es un nombre, es el engaño entero.
 */
export function nombreParaAviso(nombre: string | null | undefined): string | null {
  const n = stripHiddenText(nombre ?? '').replace(/\s+/g, ' ').trim();
  if (!n || CON_PAGINA.test(n)) return null;
  const letras = [...n];
  return letras.length > MAX_NOMBRE ? `${letras.slice(0, MAX_NOMBRE - 1).join('').trim()}…` : n;
}

const DIA = 86_400_000;
/** Lo que dura un aviso en la lista. */
const VIDA = 45 * DIA;
const MAX_AVISOS = 80;

function motivoDe(e: EncargoDelIndice, rol: 'cliente' | 'trabajador'): MotivoDeEncargo | null {
  const paga = rol === 'cliente';
  switch (e.estado) {
    case 'open':
      if (!paga) return 'encargo';
      return e.aceptado !== null ? 'aceptado' : null;
    case 'delivered':
      return paga ? 'entregado' : null;
    case 'disputed':
      return 'disputa';
    case 'completed':
      if (e.cierre && CIERRES_DE_DISPUTA.has(e.cierre)) return 'resuelta';
      // Un pacto puede dejar cualquier parte a cada uno: no se dice «cobrado».
      if (e.cierre === 'Mutual') return 'acuerdo';
      // Aprobarlo lo hizo quien paga, y no hace falta contárselo; que se liberara solo, sí.
      if (!paga) return 'cobrado';
      return e.cierre === 'Timeout' ? 'liberado' : null;
    case 'cancelled':
      // Cancelarlo también lo hizo quien paga. Que se lo rechazaran o que venciera, no.
      if (!paga) return e.cierre === 'Rejected' ? null : 'cancelado';
      return e.cierre === 'Rejected' || e.cierre === 'Expired' ? 'devuelto' : null;
  }
}

export function avisosDeEncargos(encargos: readonly EncargoDelIndice[], yo: string): AvisoDeCampana[] {
  const mi = yo.toLowerCase();
  const out: AvisoDeCampana[] = [];
  for (const e of encargos) {
    const rol = e.cliente === mi ? 'cliente' : e.trabajador === mi ? 'trabajador' : null;
    if (!rol) continue;
    const motivo = motivoDe(e, rol);
    if (!motivo) continue;
    const s = motivo === 'aceptado' ? (e.aceptado ?? e.cambio) : motivo === 'encargo' ? e.creado : e.cambio;
    out.push({
      id: `encargo:${e.id}:${motivo}`,
      clase: 'dinero',
      cuando: s * 1000,
      tipo: 'encargo',
      motivo,
      encargo: e,
      rol,
      otra: rol === 'cliente' ? e.trabajador : e.cliente,
    });
  }
  return out;
}

/** Lo que hace falta de un trato para avisar (ver `TratoLeido` en lib/tratos.ts). */
export interface TratoParaAvisar {
  id: string;
  estado: string;
  creador: string;
  otra: string | null;
  ofertas: readonly { n: number; de: string; ts: number; terminos: { precio: string; moneda: string } }[];
  aceptado?: { por: string; ts: number };
  cancelado?: { por: string; ts: number };
}

export function avisosDeTratos(tratos: readonly TratoParaAvisar[], yo: string): AvisoDeCampana[] {
  const mi = yo.toLowerCase();
  const mia = (a: string | null | undefined) => !!a && a.toLowerCase() === mi;
  const out: AvisoDeCampana[] = [];
  const vistos = new Set<string>();
  for (const t of tratos) {
    // Solo los que ya son de esta wallet: uno abierto con el enlace, sin otra
    // parte todavía, no es de quien lo mira.
    if (vistos.has(t.id) || (!mia(t.creador) && !mia(t.otra))) continue;
    vistos.add(t.id);
    const ultima = t.ofertas[t.ofertas.length - 1];
    const importe = ultima ? { cantidad: ultima.terminos.precio, moneda: ultima.terminos.moneda } : null;
    const poner = (motivo: 'oferta' | 'aceptado' | 'cancelado', ts: number, n = '') =>
      out.push({ id: `trato:${t.id}:${motivo}${n}`, clase: 'dinero', cuando: ts, tipo: 'trato', motivo, trato: t.id, importe });
    if (t.estado === 'negociando' && ultima && !mia(ultima.de)) poner('oferta', ultima.ts, `:${ultima.n}`);
    else if (t.estado === 'aceptado' && t.aceptado && !mia(t.aceptado.por)) poner('aceptado', t.aceptado.ts);
    else if (t.estado === 'cancelado' && t.cancelado && !mia(t.cancelado.por)) poner('cancelado', t.cancelado.ts);
  }
  return out;
}

/** Los eventos y las novedades. De un evento de varios días, otro aviso el último. */
export function avisosDeAnuncios(anuncios: readonly Anuncio[], ahora: number): AvisoDeCampana[] {
  const out: AvisoDeCampana[] = [];
  for (const a of anuncios) {
    const estado = estadoDeAnuncio(a, ahora);
    if (a.publicado > ahora || estado === 'terminado') continue;
    const clase: ClaseDeAviso = a.clase === 'evento' ? 'eventos' : 'panal';
    const cuando = Math.max(a.publicado, estado === 'abierto' ? (a.desde ?? 0) : 0);
    const acaba = a.hasta !== null ? a.hasta - DIA : null;
    if (acaba !== null && ahora >= acaba && acaba - cuando > 2 * DIA) {
      out.push({ id: `anuncio:${a.id}:acaba`, clase, cuando: acaba, tipo: 'anuncio', motivo: 'acaba', anuncio: a });
    } else {
      out.push({ id: `anuncio:${a.id}`, clase, cuando, tipo: 'anuncio', motivo: 'nuevo', anuncio: a });
    }
  }
  return out;
}

export function avisosDeRecompensas(regalos: readonly RegaloDeChat[], logros: readonly Logro[], ahora: number): AvisoDeCampana[] {
  const out: AvisoDeCampana[] = [];
  for (const r of regalos) {
    if (r.hasta <= ahora) continue;
    const acaba = r.hasta - 2 * DIA;
    const nombre = `regalo:${r.agente}:${r.encargo}`;
    if (ahora >= acaba && r.dias > 3) out.push({ id: `${nombre}:acaba`, clase: 'recompensas', cuando: acaba, tipo: 'regalo', motivo: 'acaba', regalo: r });
    else out.push({ id: nombre, clase: 'recompensas', cuando: r.desde, tipo: 'regalo', motivo: 'nuevo', regalo: r });
  }
  for (const l of logros) {
    if (l.cuando !== null) out.push({ id: `logro:${l.id}`, clase: 'recompensas', cuando: l.cuando, tipo: 'logro', logro: l.id });
  }
  return out;
}

/** Todo junto: lo más nuevo primero, sin lo del futuro ni lo muy viejo. */
export function ordenar(avisos: readonly AvisoDeCampana[], ahora: number): AvisoDeCampana[] {
  return avisos
    .filter((a) => a.cuando <= ahora + 60_000 && ahora - a.cuando < VIDA)
    .sort((a, b) => b.cuando - a.cuando || (a.id < b.id ? -1 : 1))
    .slice(0, MAX_AVISOS);
}

/** «Hoy», «Ayer» y lo anterior, por el día del dispositivo. */
export function porDias(avisos: readonly AvisoDeCampana[], ahora: number): { dia: 'hoy' | 'ayer' | 'antes'; avisos: AvisoDeCampana[] }[] {
  const medianoche = new Date(ahora);
  medianoche.setHours(0, 0, 0, 0);
  const hoy = medianoche.getTime();
  // Un día antes en el calendario y no 24 h: los días de cambio de hora tienen 23 o 25.
  medianoche.setDate(medianoche.getDate() - 1);
  const ayer = medianoche.getTime();
  const grupos = { hoy: [] as AvisoDeCampana[], ayer: [] as AvisoDeCampana[], antes: [] as AvisoDeCampana[] };
  for (const a of avisos) grupos[a.cuando >= hoy ? 'hoy' : a.cuando >= ayer ? 'ayer' : 'antes'].push(a);
  return (['hoy', 'ayer', 'antes'] as const).filter((d) => grupos[d].length > 0).map((d) => ({ dia: d, avisos: grupos[d] }));
}

/* ── lo leído ───────────────────────────────────────────────────────────── */

export interface Leidos {
  /** Lo de antes de este momento se da por leído: la primera vez, el pasado no es noticia. */
  desde: number;
  ids: string[];
}

/** La primera vez que se abre: lo de los dos últimos días cuenta como nuevo. */
export const leidosAlEmpezar = (ahora: number): Leidos => ({ desde: ahora - 2 * DIA, ids: [] });

export function interpretarLeidos(crudo: string | null, ahora: number): Leidos {
  try {
    const v = JSON.parse(crudo ?? '') as Partial<Leidos>;
    if (typeof v.desde === 'number' && Array.isArray(v.ids)) {
      return { desde: v.desde, ids: v.ids.filter((x): x is string => typeof x === 'string').slice(-400) };
    }
  } catch {
    /* vacío o roto: como la primera vez */
  }
  return leidosAlEmpezar(ahora);
}

export function estaLeido(a: Pick<AvisoDeCampana, 'id' | 'cuando'>, l: Leidos): boolean {
  return a.cuando < l.desde || l.ids.includes(a.id);
}

export function marcarLeidos(l: Leidos, ids: readonly string[]): Leidos {
  const nuevos = ids.filter((id) => !l.ids.includes(id));
  return nuevos.length ? { desde: l.desde, ids: [...l.ids, ...nuevos].slice(-400) } : l;
}

/* ── qué avisos quiere ──────────────────────────────────────────────────── */

export type Preferencias = Record<ClaseDeAviso, boolean>;

/** Todo menos las novedades de Panal: esas solo a quien las pida. */
export const PREFERENCIAS_DE_FABRICA: Preferencias = { dinero: true, mensajes: true, eventos: true, recompensas: true, panal: false };

export function interpretarPreferencias(crudo: string | null): Preferencias {
  try {
    const v = JSON.parse(crudo ?? '') as Partial<Record<ClaseDeAviso, unknown>>;
    const out = { ...PREFERENCIAS_DE_FABRICA };
    for (const c of CLASES_DE_AVISO) if (typeof v[c] === 'boolean') out[c] = v[c];
    return out;
  } catch {
    return { ...PREFERENCIAS_DE_FABRICA };
  }
}

/** Los que cuentan para el número de la campana: sin leer y de una clase encendida. */
export function sinLeer(avisos: readonly AvisoDeCampana[], l: Leidos, p: Preferencias): AvisoDeCampana[] {
  return avisos.filter((a) => p[a.clase] && !estaLeido(a, l));
}
