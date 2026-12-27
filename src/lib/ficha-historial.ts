/**
 * Las reseñas y los movimientos de la ficha de un agente, montados con lo que
 * da el índice.
 *
 * Salen de sus ENCARGOS y no solo de los eventos. El evento con el que se cierra
 * un encargo no dice quién era el cliente ni en qué moneda se pagó —el del v2
 * trae al agente, el del V3 ni eso—, y leyendo solo el evento la ficha firmaba
 * cada reseña con la dirección del propio agente, enseñaba en MON lo cobrado en
 * $PANAL y no llegaba a enseñar ninguna reseña del V3.
 *
 * Puro: sin red ni React. Se prueba en `scripts/test-ficha.ts`.
 */

import type { IndexedEvent, TareaDeAgente } from '@/lib/indexer';

const MONEDA_DE_LA_CADENA = '0x0000000000000000000000000000000000000000';

/** Cierres del V3 sin trabajo hecho: cancelado, vencido y rechazado (`CierreV2_5` del SDK). */
const SIN_ENTREGA = new Set([6, 7, 8]);

/**
 * Si esa cuenta no ha terminado nunca un encargo con otra, con lo que contesta el
 * índice (`fetchEncargosDe`). Sin respuesta es «no»: no se avisa sin saberlo.
 */
export function esCuentaNueva(datos: unknown): boolean {
  const lista = (datos as { tasks?: unknown } | null)?.tasks;
  if (!Array.isArray(lista)) return false;
  // Con `clienteDe`: encargarse algo a uno mismo por el tablón no es historial.
  return !(lista as (TareaDeAgente | null)[]).some(
    (t) => t?.status === 'completed' && String(t.worker).toLowerCase() !== String(clienteDe(t)).toLowerCase(),
  );
}

/** Quien encargó de verdad: en los del tablón, el del encargo y no el contrato. */
export const clienteDe = (t: TareaDeAgente): string => t.realClient ?? t.client;

/** El evento que cierra un encargo con su nota. El `DisputeResolved` del V3 no: su cierre va aparte, en `TaskClosed`. */
const esElCierre = (ev: IndexedEvent): boolean =>
  ev.event === 'TaskCompleted' ||
  ev.event === 'TaskClosed' ||
  (ev.event === 'DisputeResolved' && ev.args['workerPaid'] !== undefined);

export interface Resena {
  /** El número del encargo. */
  id: string;
  cliente: string;
  nota: number;
  ts: number;
  cadena: 'monad' | 'base';
  /** La transacción que la dejó escrita. Ausente si el índice no la ha dado: se enseña sin enlace. */
  tx?: string;
}

/**
 * Las reseñas que cuenta el contrato de reputación, de la más nueva a la más
 * vieja. Una disputa del v2 devuelta entera no la apunta ahí (la del V3 sí).
 */
export function resenasDe(tareas: TareaDeAgente[], eventos: IndexedEvent[]): Resena[] {
  const tx = new Map<string, string>();
  for (const ev of eventos) if (esElCierre(ev)) tx.set(String(ev.args['taskId'] ?? ''), ev.txHash);
  return tareas
    .filter((t) => t.status === 'completed' && t.rating !== undefined && t.rating >= 1 && t.rating <= 5)
    .filter((t) => !!t.cierre || t.clientRefunded === undefined || t.clientRefunded !== t.amount)
    .map((t) => ({
      id: t.taskId,
      cliente: clienteDe(t),
      nota: t.rating!,
      ts: t.updatedTs,
      cadena: t.cadena ?? ('monad' as const),
      ...(tx.has(t.taskId) ? { tx: tx.get(t.taskId)! } : {}),
    }))
    .sort((a, b) => b.ts - a.ts);
}

/** Cómo va el encargo de un movimiento. `null`: el movimiento no es de un encargo (un precio, un retiro). */
export type SituacionDelEncargo = 'enCurso' | 'completado' | 'disputa' | 'cancelado' | null;

export interface Movimiento {
  id: string;
  tx: string;
  ts: number;
  cadena: 'monad' | 'base';
  evento: string;
  /** Un cierre del V3 en el que no hubo trabajo: es una cancelación y no un pago. */
  sinEntrega: boolean;
  cliente: string | null;
  /** En unidades mínimas, con su moneda. `null` si no mueve dinero o no se sabe en qué moneda. */
  importe: { cuanto: bigint; moneda: string } | null;
  situacion: SituacionDelEncargo;
}

const SITUACION: Record<TareaDeAgente['status'], Exclude<SituacionDelEncargo, null>> = {
  open: 'enCurso',
  delivered: 'enCurso',
  completed: 'completado',
  disputed: 'disputa',
  cancelled: 'cancelado',
};

const entero = (x: unknown): bigint | null => (x !== undefined && /^\d+$/.test(String(x)) ? BigInt(String(x)) : null);

export function movimientosDe(eventos: IndexedEvent[], tareas: TareaDeAgente[]): Movimiento[] {
  const deId = new Map(tareas.map((t) => [t.taskId, t]));
  return eventos.map((ev) => {
    const deEscrow = ev.contract === 'escrow' || ev.contract === 'escrow25';
    const tarea = deEscrow ? deId.get(String(ev.args['taskId'] ?? '')) : undefined;
    const cierre = ev.event === 'TaskClosed';
    const sinEntrega = cierre && SIN_ENTREGA.has(Number(ev.args['reason'] ?? 0));
    const cuanto = sinEntrega ? null : entero(ev.args['workerPaid'] ?? ev.args['amount']);
    const dicha = ev.args['currency'] ?? ev.args['token'];
    // Sin moneda en el evento, la de su encargo; sin su encargo, no se supone.
    const moneda = dicha !== undefined ? String(dicha) || MONEDA_DE_LA_CADENA : (tarea?.currency ?? null);
    const cliente = tarea ? clienteDe(tarea) : ev.args['client'] !== undefined ? String(ev.args['client']) : null;
    return {
      id: ev.id,
      tx: ev.txHash,
      ts: ev.ts,
      cadena: ev.cadena ?? 'monad',
      evento: ev.event,
      sinEntrega,
      cliente,
      importe: cuanto !== null && moneda !== null ? { cuanto, moneda } : null,
      situacion: tarea ? SITUACION[tarea.status] : null,
    };
  });
}
