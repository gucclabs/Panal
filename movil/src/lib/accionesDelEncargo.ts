/**
 * Panal — Qué acción con dinero le toca a una parte de un encargo, con las
 * reglas del contrato. La usa `AccionDelEncargo` (expediente y trato pagado).
 */
import type { RealTask } from '@/hooks/useMyTasks';
import { ESTADO, disputaCaducada, quePuede, type TareaParaReglas } from '@/lib/escrow';

export type Que = 'recuperar' | 'cobrar' | 'cumplir' | 'cerrar';

/** Qué toca hacer con este encargo, o null. Puro: lo comprueba `scripts/test-acciones-del-encargo.ts`. */
export function queToca(
  t: Pick<RealTask, 'id' | 'version' | 'status' | 'worker' | 'deadline' | 'createdAt' | 'deliveredAt' | 'disputedAt' | 'aceptada' | 'acceptBy' | 'reviewWindow' | 'trabajadorSuspendido' | 'role'>,
  ahoraS: number,
  decision: { cumplible: boolean; enPie: boolean },
): Que | null {
  const reglas: TareaParaReglas = {
    id: t.id,
    version: t.version,
    status: t.status,
    worker: t.worker,
    deadline: t.deadline,
    createdAt: t.createdAt,
    deliveredAt: t.deliveredAt,
    disputedAt: t.disputedAt,
    aceptada: t.aceptada,
    acceptBy: t.acceptBy,
    reviewWindow: t.reviewWindow,
    trabajadorSuspendido: t.trabajadorSuspendido,
  };
  const puede = quePuede(reglas, ahoraS);
  if (t.role === 'client' && puede.cancelar) return 'recuperar';
  if (t.role === 'worker' && puede.liberar) return 'cobrar';
  // Las disputas, solo en el V3 (v2.5 y Base): las del v2 caducan con otras reglas
  // y se cierran desde el panel de panal.lat.
  if (t.version !== 'v2_5' || t.status !== ESTADO.EnDisputa) return null;
  if (decision.cumplible) return 'cumplir';
  // Con una decisión de los jueces autónomos en pie no se cierra por caducidad:
  // se espera a que sea firme y se cumple.
  if (!decision.enPie && disputaCaducada(reglas, ahoraS)) return 'cerrar';
  return null;
}
