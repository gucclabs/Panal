import { useEffect, useState } from 'react';
import type { Campana } from '@/hooks/useCampana';

const NINGUNO: ReadonlySet<string> = new Set();

/**
 * Lo que estaba sin leer mientras se mira la lista. Verla ya es leerla, así que
 * el número de la campana se va; el punto de cada aviso se queda hasta que se
 * cierra, para que se vea cuáles eran los nuevos.
 */
export function useNuevosMientrasMira(c: Campana, mirando: boolean): ReadonlySet<string> {
  const [vistos, setVistos] = useState(NINGUNO);
  const { nuevos, marcar } = c;
  useEffect(() => {
    if (!mirando || nuevos.size === 0) return;
    const id = setTimeout(() => {
      setVistos((v) => new Set([...v, ...nuevos]));
      marcar([...nuevos]);
    }, 400);
    return () => clearTimeout(id);
  }, [mirando, nuevos, marcar]);
  useEffect(() => {
    if (!mirando) return;
    // Al dejar de mirar, los de ahora ya no son nuevos.
    return () => setVistos(NINGUNO);
  }, [mirando]);
  if (!mirando) return NINGUNO;
  return nuevos.size > 0 ? new Set([...vistos, ...nuevos]) : vistos;
}
