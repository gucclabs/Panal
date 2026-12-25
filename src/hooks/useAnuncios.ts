/**
 * Los anuncios, una vez para todos: la campana, los eventos y la etiqueta de
 * descuento de cada agente miran la misma copia.
 */

import { useCallback, useMemo } from 'react';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useAhora } from '@/hooks/useAhora';
import { anunciosALaVista, type Anuncio } from '@/lib/anuncios';
import { traerAnuncios } from '@/lib/anunciosRemotos';
import { rebajaDe, type PrecioDeAhora, type Rebaja } from '@/lib/rebajas';

const MIN = 60_000;
const NINGUNO: Anuncio[] = [];

export const consultaDeAnuncios = queryOptions({
  queryKey: ['campana', 'anuncios'],
  queryFn: traerAnuncios,
  staleTime: 10 * MIN,
  refetchInterval: 30 * MIN,
  retry: 1,
});

/** Los que se enseñan ahora. `ahora` se refresca solo: lo que acaba, se va sin recargar. */
export function useAnuncios(): { anuncios: Anuncio[]; ahora: number; cargando: boolean } {
  const ahora = useAhora(MIN) * 1000;
  const { data, isLoading } = useQuery(consultaDeAnuncios);
  const anuncios = useMemo(() => anunciosALaVista(data ?? NINGUNO, ahora), [data, ahora]);
  return { anuncios, ahora, cargando: isLoading };
}

/** Pregunta qué rebaja tiene un precio. Una función y no el resultado: hay pantallas con varios. */
export function useRebajas(): (p: PrecioDeAhora) => Rebaja | null {
  const { anuncios, ahora } = useAnuncios();
  return useCallback((p: PrecioDeAhora) => rebajaDe(anuncios, p, ahora), [anuncios, ahora]);
}
