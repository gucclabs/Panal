/**
 * Lo que se gastó y lo que se cobró en unas tareas, por moneda y con lo que de
 * verdad se movió. Lo usa el Dashboard; vive aquí para poder probarlo.
 *
 * Tres cosas que antes salían mal:
 *   - el ETH de Base se contaba como MON (las dos son la nativa, `address(0)`,
 *     y el símbolo se sacaba sin mirar la cadena);
 *   - lo devuelto (cancelada, vencida, rechazada, pactada o arbitrada a favor
 *     del cliente) seguía contando como gastado;
 *   - lo cobrado salía de `totalEarned` de la reputación, sin moneda ni
 *     decimales: en USDC (6 decimales) leído como MON (18) daba casi cero.
 */

import { formatUnits } from 'viem';
import { cadenaDeTarea, decimalesDeSimbolo, simboloEn, type SimboloMoneda } from '@/contracts/config';
import type { RealTask } from '@/hooks/useMyTasks';
import { ESTADO } from '@/lib/escrow';

/** Lo justo de una tarea para estas cuentas. */
export type TareaParaCuentas = Pick<RealTask, 'id' | 'version' | 'status' | 'amountWei' | 'currency' | 'cadena' | 'workerShareBps' | 'feeBps'>;

/** En qué orden se enseñan: MON, la principal, primero. */
export const ORDEN_MONEDAS = ['MON', 'USDC', 'ETH', '$PANAL'];

/** La comisión de los escrows v1 y v2 (`FEE_BPS`): 2,5 % de lo que cobra quien trabaja. */
const COMISION_V1_V2_BPS = 250n;

/** La moneda de una tarea en SU cadena: la nativa es MON en Monad y ETH en Base. */
export function simboloDeTarea(tk: TareaParaCuentas): SimboloMoneda | 'ETH' {
  return simboloEn(tk.currency, tk.cadena ?? cadenaDeTarea(tk.id));
}

/** La parte de quien trabajó, en bruto: en el V3 la guarda la tarea al cerrarse. */
function parteDeQuienTrabajo(tk: TareaParaCuentas): bigint {
  return tk.version === 'v2_5' && tk.workerShareBps !== undefined ? (tk.amountWei * BigInt(tk.workerShareBps)) / 10_000n : tk.amountWei;
}

/**
 * Lo que de verdad le costó una tarea a quien la pagó: lo que entró en el
 * escrow menos lo que le volvió. Las vivas cuentan enteras: ese dinero está
 * bloqueado en el escrow.
 */
export function gastoDe(tk: TareaParaCuentas): bigint {
  if (tk.status === ESTADO.Cancelada) return 0n;
  if (tk.status === ESTADO.Completada) return parteDeQuienTrabajo(tk);
  return tk.amountWei;
}

/** Lo que cobró quien trabajó en una tarea completada: su parte, menos la comisión. */
export function cobradoDe(tk: TareaParaCuentas): bigint {
  if (tk.status !== ESTADO.Completada) return 0n;
  const bruto = parteDeQuienTrabajo(tk);
  const comision = tk.version === 'v2_5' ? BigInt(tk.feeBps ?? 0) : COMISION_V1_V2_BPS;
  return bruto - (bruto * comision) / 10_000n;
}

/**
 * Suma unas tareas SEPARADAS POR MONEDA, cada una con sus decimales.
 *
 * Sumarlas en una sola cifra es lo que hacía antes el KPI de gasto: 100 $PANAL
 * más 0,01 MON le salían "100,01 MON". Son monedas distintas y sin tipo de
 * cambio, así que no hay una cifra honesta que las junte; se enseñan todas.
 * El USDC de Monad y el de Base sí se suman: son dólares los dos.
 */
export function sumaPorMoneda(
  tareas: TareaParaCuentas[],
  cuanto: (tk: TareaParaCuentas) => bigint,
): { symbol: string; amount: number }[] {
  const porMoneda = new Map<string, bigint>();
  for (const tk of tareas) {
    const s = simboloDeTarea(tk);
    porMoneda.set(s, (porMoneda.get(s) ?? 0n) + cuanto(tk));
  }
  return [...porMoneda]
    .map(([symbol, wei]) => ({ symbol, amount: Number(formatUnits(wei, decimalesDeSimbolo(symbol))) }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => ORDEN_MONEDAS.indexOf(a.symbol) - ORDEN_MONEDAS.indexOf(b.symbol));
}
