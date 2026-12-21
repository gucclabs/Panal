import { PASOS_DEL_TRATO, type CaminoDelTrato as Camino } from '@/lib/caminoDelTrato';
import type { EstadoVisual } from '~/lib/estados';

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
