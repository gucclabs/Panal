/**
 * Por dónde va un encargo, a partir de sus pasos en la cadena. Lo comparten la
 * web y la app (la app importa `@/lib`), para que las dos dibujen lo mismo.
 *
 * Los pasos y su transacción salen del indexador (`fetchPasosDelEncargo`, en
 * `lib/indexer.ts`); aquí solo se decide qué se pinta como hecho.
 */

import { versionDeTarea } from '@/lib/escrow';
import type { ClaveDePaso, PasoDelEncargo } from '@/lib/indexer';

/** El camino normal: en el escrow del V3 quien trabaja acepta; en el v2, no. */
export function caminoDelEncargo(id: bigint): ClaveDePaso[] {
  return versionDeTarea(id) === 'v2_5' ? ['creado', 'aceptado', 'entregado', 'completado'] : ['creado', 'entregado', 'completado'];
}

/**
 * Cuántos pasos del camino normal están hechos, y si el encargo se salió de él
 * (una disputa, una cancelación…): entonces el último paso es ese desvío.
 */
export function progresoDelEncargo(
  id: bigint,
  pasos: PasoDelEncargo[],
): { camino: ClaveDePaso[]; hechos: number; desvio: ClaveDePaso | null } {
  const camino = caminoDelEncargo(id);
  const vistos = new Set(pasos.map((p) => p.clave));
  let hechos = 0;
  camino.forEach((c, i) => {
    if (vistos.has(c)) hechos = i + 1;
  });
  const ultimo = pasos[pasos.length - 1]?.clave ?? null;
  return { camino, hechos, desvio: ultimo && !camino.includes(ultimo) ? ultimo : null };
}
