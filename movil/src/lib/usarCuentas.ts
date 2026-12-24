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
import { armar, traerEventos, traerTareas, type Red } from '~/lib/informe';
import type { Cuentas } from '~/lib/informe';
import { BASE_ENABLED } from '@/contracts/config';
import { esDireccion } from '~/lib/ficha';

export interface EstadoDeCuentas {
  data: Cuentas[] | undefined;
  isLoading: boolean;
  /** No se pudo leer NADA. */
  isError: boolean;
  /** Las redes que no se pudieron leer: a lo de `data` le falta esa parte, y se dice. */
  faltan: Red[];
}

/** Lo de una cadena: sus eventos (de todos, en la misma caché) y las tareas de esta dirección. */
function useRed(red: Red, dir: string, activa: boolean) {
  const eventos = useQuery({
    queryKey: ['eventos-indexador', red],
    enabled: activa,
    staleTime: 120_000,
    queryFn: () => traerEventos(red),
  });
  const tareas = useQuery({
    queryKey: ['tareas-indexadas', red, dir],
    enabled: activa,
    staleTime: 60_000,
    queryFn: () => traerTareas(dir, red),
  });
  return {
    eventos: eventos.data,
    tareas: tareas.data,
    cargando: activa && (eventos.isLoading || tareas.isLoading),
    // Con lo de antes en la mano, un refresco que falla no deja a nadie sin cuentas.
    falla: activa && ((eventos.isError && !eventos.data) || (tareas.isError && !tareas.data)),
  };
}

export function useCuentas(direccion: string | undefined): EstadoDeCuentas {
  const dir = (direccion ?? '').trim().toLowerCase();
  const valida = esDireccion(dir);
  const monad = useRed('monad', dir, valida);
  const base = useRed('base', dir, valida && BASE_ENABLED);

  const data = useMemo(() => {
    const leidas = [monad, base].filter((r) => r.eventos && r.tareas);
    if (leidas.length === 0) return undefined;
    // Los números de Base son otros (desde dos mil millones), así que las dos
    // listas se juntan sin que se pisen; las monedas se separan en `armar`.
    return armar(leidas.flatMap((r) => r.tareas!), leidas.flatMap((r) => r.eventos!), dir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monad.eventos, monad.tareas, base.eventos, base.tareas, dir]);

  const faltan: Red[] = [...(monad.falla ? ['monad' as const] : []), ...(base.falla ? ['base' as const] : [])];
  return {
    // Se espera a las dos: enseñar primero la mitad haría bailar los totales.
    data: monad.cargando || base.cargando ? undefined : data,
    isLoading: monad.cargando || base.cargando,
    isError: !monad.cargando && !base.cargando && data === undefined && faltan.length > 0,
    faltan,
  };
}
