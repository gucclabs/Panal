/**
 * Lo que la campana guarda en este dispositivo: qué se ha leído y qué avisos se
 * quieren. Aparte del hook para que lo use también lo que no es una pantalla,
 * como los avisos del teléfono.
 */

import { interpretarPreferencias, type ClaseDeAviso, type Preferencias } from '@/lib/campana';

export const LEIDOS = 'panal:campana-leidos:v1';
export const PREFERENCIAS = 'panal:campana-clases:v1';

const oyentes = new Set<() => void>();

export function suscribir(f: () => void): () => void {
  oyentes.add(f);
  // Lo que se lee en otra pestaña también deja de contar en esta.
  window.addEventListener('storage', f);
  return () => {
    oyentes.delete(f);
    window.removeEventListener('storage', f);
  };
}

export function leer(clave: string): string | null {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}

export function guardar(clave: string, valor: string): void {
  try {
    localStorage.setItem(clave, valor);
  } catch {
    /* sin almacenamiento: vale hasta que se cierre */
  }
  oyentes.forEach((f) => f());
}

export function preferenciasDeAvisos(): Preferencias {
  return interpretarPreferencias(leer(PREFERENCIAS));
}

export function ponerPreferenciaDeAviso(clase: ClaseDeAviso, encendida: boolean): void {
  guardar(PREFERENCIAS, JSON.stringify({ ...preferenciasDeAvisos(), [clase]: encendida }));
}
