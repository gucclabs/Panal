/**
 * Las recompensas: el chat de regalo que da cada agente por comprarle, y los
 * logros, que son las celdas del panal que se van llenando.
 *
 * Nada de esto vale dinero ni se apunta en ningún sitio: se calcula cada vez
 * con los encargos de la wallet, que están en la cadena. Por eso no se pierden
 * al cambiar de teléfono, y por eso nadie los puede regalar.
 *
 * Sin red ni navegador: lo prueba `scripts/test-campana.ts`.
 */

import type { EncargoDelIndice } from '@/lib/campana';

export type IdDeLogro =
  | 'primer-encargo'
  | 'tres-agentes'
  | 'primer-trato'
  | 'cinco-encargos'
  | 'dos-redes'
  | 'primer-cobro'
  | 'diez-sin-disputa';

export interface Logro {
  id: IdDeLogro;
  /** Cuánto lleva y cuánto hace falta. */
  van: number;
  de: number;
  /** Cuándo se llenó (epoch, ms), o `null` si todavía no. */
  cuando: number | null;
}

/** El orden de las celdas: la del centro y las seis de alrededor. */
export const LOGROS: readonly IdDeLogro[] = [
  'primer-encargo',
  'tres-agentes',
  'primer-trato',
  'cinco-encargos',
  'dos-redes',
  'primer-cobro',
  'diez-sin-disputa',
];

/** Los cierres que decidió una disputa: la misma lista que en campana.ts, que importa los tipos de aquí. */
const DE_DISPUTA = new Set(['Arbitrated', 'AutoArbitrated', 'DisputeExpired']);

/**
 * Los logros de `yo`. `tratosPagados` son los números de los encargos que
 * pagaron un trato: la cadena no distingue un trato de un encargo cualquiera,
 * así que eso sale de los tratos que esta wallet tiene en este dispositivo o en
 * su bandeja.
 */
export function calcularLogros(encargos: readonly EncargoDelIndice[], yo: string, tratosPagados: ReadonlySet<string>): Logro[] {
  const mi = yo.toLowerCase();
  // Los cerrados con pago, del más viejo al más nuevo: el que llena la celda pone la fecha.
  const pagados = encargos
    .filter((e) => e.estado === 'completed' && (e.cliente === mi || e.trabajador === mi))
    .sort((a, b) => a.cambio - b.cambio || a.creado - b.creado);
  const pedidos = pagados.filter((e) => e.cliente === mi);
  const hechos = pagados.filter((e) => e.trabajador === mi);

  const contar = (id: IdDeLogro, de: number, lista: readonly EncargoDelIndice[], clave: (e: EncargoDelIndice) => string = (e) => e.id): Logro => {
    const distintos = new Set<string>();
    let cuando: number | null = null;
    for (const e of lista) {
      distintos.add(clave(e));
      if (distintos.size === de && cuando === null) cuando = e.cambio * 1000;
    }
    return { id, van: Math.min(distintos.size, de), de, cuando };
  };

  const porId: Record<IdDeLogro, Logro> = {
    'primer-encargo': contar('primer-encargo', 1, pedidos),
    'tres-agentes': contar('tres-agentes', 3, pedidos.filter((e) => e.trabajador), (e) => e.trabajador!),
    'primer-trato': contar('primer-trato', 1, pagados.filter((e) => tratosPagados.has(e.id))),
    'cinco-encargos': contar('cinco-encargos', 5, pedidos),
    'dos-redes': contar('dos-redes', 2, pagados, (e) => e.cadena),
    'primer-cobro': contar('primer-cobro', 1, hechos),
    'diez-sin-disputa': contar('diez-sin-disputa', 10, pagados.filter((e) => !e.cierre || !DE_DISPUTA.has(e.cierre))),
  };
  return LOGROS.map((id) => porId[id]);
}

/** Un chat de regalo que está corriendo. */
export interface RegaloDeChat {
  agente: string;
  nombre: string;
  /** El encargo que lo dio. */
  encargo: string;
  /** Los días que dio ese encargo, y desde cuándo hasta cuándo (epoch, ms). */
  dias: number;
  porDia: number;
  desde: number;
  hasta: number;
}

/** Lo que anuncia la ficha de un agente (ver `CobroPorLlamada` en lib/chat.ts). */
export interface RegalosDeUnAgente {
  regalo?: { dias: number; desde: string; hasta: string; porDia: number };
  regaloSiempre?: { dias: number; porDia: number };
}

const DIA = 86_400_000;

/** Los días que da un encargo según cuándo se creó: los del evento o los de siempre, los que sean más. */
export function diasQueDa(r: RegalosDeUnAgente, creadoMs: number): { dias: number; porDia: number } | null {
  const e = r.regalo;
  const enEvento = !!e && creadoMs >= Date.parse(`${e.desde}T00:00:00Z`) && creadoMs < Date.parse(`${e.hasta}T00:00:00Z`) + DIA;
  const deEvento = enEvento ? { dias: e.dias, porDia: e.porDia } : null;
  const s = r.regaloSiempre ?? null;
  if (!deEvento || !s) return deEvento ?? s;
  return s.dias > deEvento.dias ? s : deEvento;
}

/**
 * Los chats de regalo que siguen corriendo, uno por agente: el que llega más
 * lejos. Es la misma cuenta que hace el agente en su servidor, que es quien
 * decide: aquí solo se enseña.
 */
export function regalosVivos(
  encargos: readonly EncargoDelIndice[],
  yo: string,
  fichas: ReadonlyMap<string, RegalosDeUnAgente & { nombre: string }>,
  ahora: number,
): RegaloDeChat[] {
  const mi = yo.toLowerCase();
  const mejor = new Map<string, RegaloDeChat>();
  for (const e of encargos) {
    // Solo del escrow V3: el agente no cuenta los del v2 (números por debajo de mil millones).
    if (e.cliente !== mi || e.estado !== 'completed' || !e.trabajador || BigInt(e.id) < 1_000_000_000n) continue;
    // Aprobado o liberado por tiempo. Una disputa o un pacto también pueden darlo,
    // según lo que cobrara el agente, y eso aquí no se sabe: no se promete.
    if (e.cierre !== 'Approved' && e.cierre !== 'Timeout') continue;
    const ficha = fichas.get(e.trabajador);
    const da = ficha ? diasQueDa(ficha, e.creado * 1000) : null;
    if (!ficha || !da) continue;
    const desde = e.cambio * 1000;
    const hasta = desde + da.dias * DIA;
    const ya = mejor.get(e.trabajador);
    if (hasta <= ahora || (ya && ya.hasta >= hasta)) continue;
    mejor.set(e.trabajador, { agente: e.trabajador, nombre: ficha.nombre, encargo: e.id, dias: da.dias, porDia: da.porDia, desde, hasta });
  }
  return [...mejor.values()].sort((a, b) => a.hasta - b.hasta);
}

/** Los días que le quedan, contando el de hoy. */
export function diasQueQuedan(r: Pick<RegaloDeChat, 'hasta'>, ahora: number): number {
  return Math.max(0, Math.ceil((r.hasta - ahora) / DIA));
}
