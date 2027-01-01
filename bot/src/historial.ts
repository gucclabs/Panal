/**
 * Si una cuenta ya ha terminado algún encargo con otra, preguntándoselo al índice
 * que corre en este mismo servidor.
 *
 * La regla es la misma con la que la web y la app dicen «cuenta nueva»
 * (`esCuentaNueva`, en `src/lib/ficha-historial.ts`): encargarse algo a uno mismo
 * por el tablón no es historial.
 */
import type { Address } from 'viem';

const ESPERA_MS = 3_000;
/** Cuentas con historial que se recuerdan. Terminar un encargo no se deshace, así que no caducan. */
const RECORDADAS_MAX = 5_000;

/** Si en esa lista de encargos hay alguno terminado con otra cuenta. */
export function hayHistorial(datos: unknown): boolean {
  const lista = (datos as { tasks?: unknown } | null)?.tasks;
  if (!Array.isArray(lista)) return false;
  return lista.some((t: { status?: unknown; worker?: unknown; client?: unknown; realClient?: unknown } | null) => {
    if (t?.status !== 'completed') return false;
    return String(t.worker).toLowerCase() !== String(t.realClient ?? t.client).toLowerCase();
  });
}

/**
 * `indice`: la dirección de su API. Si no contesta, o contesta mal, es «no»: aquí
 * «no» solo quita los sitios reservados del día, y dar paso sin saberlo los
 * dejaría abiertos a cualquiera.
 */
export function historialDelIndice(indice: string, pedir: typeof fetch = fetch): (cuenta: Address) => Promise<boolean> {
  const conHistorial = new Set<string>();
  const base = indice.replace(/\/+$/, '');
  return async (cuenta) => {
    const yo = cuenta.toLowerCase();
    if (conHistorial.has(yo)) return true;
    try {
      const r = await pedir(`${base}/index/tasks?address=${yo}&limit=300&v=all&cadena=todas`, {
        signal: AbortSignal.timeout(ESPERA_MS),
      });
      if (!r.ok || !hayHistorial(await r.json())) return false;
    } catch (err) {
      console.warn(`[tratos] el índice no dice si una cuenta tiene historial: ${err instanceof Error ? err.message : err}`);
      return false;
    }
    if (conHistorial.size >= RECORDADAS_MAX) conHistorial.clear();
    conHistorial.add(yo);
    return true;
  };
}
