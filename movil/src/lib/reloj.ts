/**
 * Panal — la hora para las esperas del PIN, de un reloj que no se adelanta.
 *
 * `Date.now()` es la hora del teléfono, y esa se cambia en Ajustes sin root:
 * con ella, adelantar el reloj una hora se saltaba una espera de una hora.
 * En Android se lee además el reloj del arranque (`android/.../Reloj.java`):
 * cuánto lleva encendido el teléfono, que solo avanza. Las cuentas están en
 * `faltaParaProbar` (llavero.ts).
 *
 * Fuera de Android —el navegador mientras se desarrolla, las pruebas en Node—
 * o si el plugin no contesta, solo hay hora de pared, como antes.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

/** Una lectura del reloj. */
export interface Reloj {
  /** `Date.now()`: siempre está, y es la que se puede cambiar. */
  pared: number;
  /** Milisegundos desde que se encendió el teléfono, contando el tiempo dormido. */
  desdeArranque?: number;
}

interface PluginReloj {
  leer(): Promise<{ desdeArranque: number }>;
}

const nativo = registerPlugin<PluginReloj>('Reloj');

/** Lo que vale de lo que devuelve el plugin; lo raro se queda fuera. */
export function lecturaValida(pared: number, r: { desdeArranque?: unknown } | null): Reloj {
  const desde = r?.desdeArranque;
  return typeof desde === 'number' && Number.isFinite(desde) && desde >= 0 ? { pared, desdeArranque: desde } : { pared };
}

/** Lee el reloj. Nunca lanza: sin plugin, solo la hora de pared. */
export async function leerReloj(): Promise<Reloj> {
  const pared = Date.now();
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Reloj')) return { pared };
  try {
    return lecturaValida(pared, await nativo.leer());
  } catch {
    return { pared };
  }
}
