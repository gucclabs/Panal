/**
 * Avisar cuando nadie ha tocado la app en un rato.
 *
 * Es el reloj de la sesión (`ProveedorWallet`) para lo que no es la sesión: la
 * pantalla del llavero abre con su propio PIN y su llave vivía aparte, así que
 * se quedaba abierta —con las doce palabras delante, si era el caso— hasta tocar
 * el candado o salir. Mismas reglas: con una MARCA y no con un temporizador,
 * porque en segundo plano Android los estrangula, y se comprueba también al
 * volver a la app.
 */
import { useEffect, useRef } from 'react';
import { INACTIVIDAD_MS } from '~/lib/sesion';

export function useInactividad(activo: boolean, alCaducar: () => void, ms: number = INACTIVIDAD_MS): void {
  const ultimo = useRef(alCaducar);
  useEffect(() => {
    ultimo.current = alCaducar;
  });
  useEffect(() => {
    if (!activo) return;
    let marca = Date.now();
    const usar = (): void => {
      // Volver y tocar llega antes que el repaso: el rato ya pasado no se perdona.
      if (Date.now() - marca >= ms) ultimo.current();
      else marca = Date.now();
    };
    const mirar = (): void => {
      if (Date.now() - marca >= ms) ultimo.current();
    };
    const eventos = ['pointerdown', 'keydown', 'touchstart'] as const;
    for (const e of eventos) window.addEventListener(e, usar, { capture: true, passive: true });
    const reloj = window.setInterval(mirar, 15_000);
    document.addEventListener('visibilitychange', mirar);
    return () => {
      for (const e of eventos) window.removeEventListener(e, usar, { capture: true });
      window.clearInterval(reloj);
      document.removeEventListener('visibilitychange', mirar);
    };
  }, [activo, ms]);
}
