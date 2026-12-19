/**
 * Panal — las cuentas de quien trabaja, compartidas entre el panel y el informe.
 *
 * Las dos pantallas enseñan lo mismo —lo cobrado, encargo por encargo— y cada
 * una lo pedía por su cuenta. Los eventos del indexador son TODOS los de
 * Panal, paginados, así que pedirlos dos veces al pasar del panel al informe
 * era bajar lo mismo dos veces. Con la misma clave de caché se bajan una.
 *
 * La dirección se comprueba antes de pedir nada: viene de la URL, y metida tal
 * cual en la consulta del indexador cualquiera podría colarle parámetros.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { armar, traerEventos, traerTareas } from '~/lib/informe';
import type { Cuentas } from '~/lib/informe';
import { esDireccion } from '~/lib/ficha';

export interface EstadoDeCuentas {
  data: Cuentas[] | undefined;
  isLoading: boolean;
  isError: boolean;
}

export function useCuentas(direccion: string | undefined): EstadoDeCuentas {
  const dir = (direccion ?? '').trim().toLowerCase();
  const valida = esDireccion(dir);

  const eventos = useQuery({
    queryKey: ['eventos-indexador'],
    enabled: valida,
    staleTime: 120_000,
    queryFn: traerEventos,
  });
  const tareas = useQuery({
    queryKey: ['tareas-indexadas', dir],
    enabled: valida,
    staleTime: 60_000,
    queryFn: () => traerTareas(dir),
  });

  const data = useMemo(
    () => (eventos.data && tareas.data ? armar(tareas.data, eventos.data, dir) : undefined),
    [eventos.data, tareas.data, dir],
  );

  return {
    data,
    isLoading: valida && (eventos.isLoading || tareas.isLoading),
    isError: eventos.isError || tareas.isError,
  };
}
