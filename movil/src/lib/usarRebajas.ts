import { useCallback } from 'react';
import { useRebajas } from '@/hooks/useAnuncios';
import type { PrecioDeAhora, Rebaja } from '@/lib/rebajas';
import { SIN_PAGOS } from '~/lib/canal';

/** Las rebajas de la web. En la versión de Play no se compra, y no se anuncian. */
export function useRebajasAqui(): (p: PrecioDeAhora) => Rebaja | null {
  const rebajaDe = useRebajas();
  return useCallback((p: PrecioDeAhora) => (SIN_PAGOS ? null : rebajaDe(p)), [rebajaDe]);
}
