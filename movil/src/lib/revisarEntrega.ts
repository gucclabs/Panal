/**
 * Panal — Lo que necesita la hoja de revisar un encargo entregado, o null.
 *
 * Hasta la 2.54 la hoja (aprobar y pagar, o disputar) solo se abría desde el
 * chat de agentes. A un encargo de un trato no se llega por ahí: quien pagaba
 * veía «Entregado» y no tenía dónde liberar el pago. Ahora la abren también el
 * trato pagado y el expediente, con la misma regla que el contrato
 * (`quePuede(...).aprobar`): solo quien paga, solo con la entrega hecha.
 */
import { useMemo } from 'react';
import type { RealTask } from '@/hooks/useMyTasks';
import { useAhora } from '@/hooks/useAhora';
import { cadenaDeTarea, simboloEn } from '@/contracts/config';
import { encargosDelCliente } from '@/lib/conversaciones';
import type { EncargoEnHilo } from '@/lib/conversaciones';
import { quePuede } from '@/lib/escrow';
import { esDelTablon } from '@/lib/tablonReglas';
import { getTaskBrief } from '@/lib/taskBriefs';

export interface PorRevisar {
  encargo: EncargoEnHilo;
  /** Dentro de la revisión todavía se puede disputar; pasada, el contrato ya no deja. */
  sePuedeDisputar: boolean;
}

export function useEncargoPorRevisar(tarea: RealTask | undefined): PorRevisar | null {
  const ahoraS = useAhora();
  const encargo = useMemo(
    () =>
      tarea && tarea.role === 'client' && !esDelTablon(tarea.client)
        ? (encargosDelCliente([tarea], (c) => simboloEn(c, cadenaDeTarea(tarea.id)), getTaskBrief)[0] ?? null)
        : null,
    [tarea],
  );
  if (!tarea || !encargo) return null;
  const puede = quePuede(
    {
      id: tarea.id,
      version: tarea.version,
      status: tarea.status,
      worker: tarea.worker,
      deadline: tarea.deadline,
      deliveredAt: tarea.deliveredAt,
      reviewWindow: tarea.reviewWindow,
    },
    ahoraS,
  );
  return puede.aprobar ? { encargo, sePuedeDisputar: puede.disputarComoCliente } : null;
}
