import { PASOS_DEL_TRATO, type CaminoDelTrato as Camino } from '@/lib/caminoDelTrato';
import type { EstadoVisual } from '@/lib/estados';
import type { NombreDePieza } from '@/components/piezas/Pieza';

/** En cuál de los seis estados de la app cae un trato. */
export function estadoDelTrato({ hechos, desvio }: Camino): EstadoVisual {
  if (desvio === 'disputa') return 'disputa';
  if (desvio === 'resuelto') return 'aprobado';
  if (desvio) return 'cancelado';
  const paso = PASOS_DEL_TRATO[Math.max(0, hechos - 1)];
  if (paso === 'cobrado') return 'aprobado';
  if (paso === 'entregado') return 'entregado';
  return paso === 'propuesto' ? 'pendiente' : 'enCurso';
}

/**
 * El dibujo de un trato. Hasta que se paga no hay dinero en garantía: son dos
 * personas poniéndose de acuerdo, y no la celda con miel de un encargo.
 */
export function dibujoDelTrato(camino: Camino): NombreDePieza {
  const estado = estadoDelTrato(camino);
  if (estado === 'disputa') return 'disputa';
  if (estado === 'cancelado') return 'cancelado';
  if (estado === 'aprobado') return 'pago';
  if (estado === 'entregado') return 'entrega';
  return PASOS_DEL_TRATO[Math.max(0, camino.hechos - 1)] === 'pagado' ? 'garantia' : 'trato';
}
