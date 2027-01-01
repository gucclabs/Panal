/**
 * Las cuentas de la foto del mes, sin leer nada: recibe los encargos ya leídos de
 * todos los contratos y dice cuántos hay, cómo acabaron, cuánto se pagó y quién
 * los pagó. Aparte de `foto-del-mes.ts` para poder probarlo sin nodos.
 */
import { formatUnits } from 'viem';
import { TaskStatus } from '../sdk/src/index.ts';

export type Categoria = 'team' | 'unconfirmed' | 'collaborator';

/** Un encargo de cualquiera de los contratos, con lo que la foto necesita. */
export interface EncargoDeLaFoto {
  /** Quien paga de verdad: en los del tablón, no el contrato. */
  cliente: string;
  estado: TaskStatus;
  importe: bigint;
  /** El símbolo de su moneda y sus decimales: USDC tiene 6; MON, ETH y $PANAL, 18. */
  moneda: string;
  decimales: number;
}

export function contarEncargos(encargos: EncargoDeLaFoto[], categoriaDe: Map<string, Categoria>, agentes: Set<string>) {
  const porEstado: Record<string, number> = {};
  const volumen: Record<string, { total: bigint; decimales: number }> = {};
  const porPagador = {
    team: { created: 0, completed: 0 },
    unconfirmed: { created: 0, completed: 0 },
    collaborator: { created: 0, completed: 0 },
    outside: { created: 0, completed: 0, byRegisteredAgents: 0, distinctWallets: 0 },
  };
  const deFuera = new Set<string>();
  for (const t of encargos) {
    const estado = TaskStatus[t.estado] ?? String(t.estado);
    porEstado[estado] = (porEstado[estado] ?? 0) + 1;
    const completado = t.estado === TaskStatus.Completed;
    if (completado) {
      const v = (volumen[t.moneda] ??= { total: 0n, decimales: t.decimales });
      // Dos monedas con el mismo nombre y distintos decimales darían una suma sin sentido.
      if (v.decimales !== t.decimales) throw new Error(`${t.moneda}: ${v.decimales} y ${t.decimales} decimales en la misma suma`);
      v.total += t.importe;
    }
    const quien = t.cliente.toLowerCase();
    const cat = categoriaDe.get(quien) ?? 'outside';
    porPagador[cat].created++;
    if (completado) porPagador[cat].completed++;
    if (cat === 'outside') {
      deFuera.add(quien);
      if (agentes.has(quien)) porPagador.outside.byRegisteredAgents++;
    }
  }
  porPagador.outside.distinctWallets = deFuera.size;
  return {
    creados: encargos.length,
    porEstado,
    volumen: Object.fromEntries(Object.entries(volumen).map(([k, v]) => [k, formatUnits(v.total, v.decimales)])),
    porPagador,
  };
}
