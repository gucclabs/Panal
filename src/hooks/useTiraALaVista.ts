/**
 * Una tira de pestañas que no cabe entera: la elegida, siempre a la vista.
 *
 * En un móvil la última se quedaba cortada por el borde aun estando elegida.
 * Mueve solo la tira de lado, nunca la página: `scrollIntoView` también subiría
 * a quien ya había bajado a leer.
 */
import { useEffect, useRef } from 'react';

const ELEGIDA = '[aria-selected="true"], [aria-pressed="true"], [aria-checked="true"]';
const AIRE = 8;

export function useTiraALaVista<E extends HTMLElement = HTMLDivElement>(elegida: unknown) {
  const tira = useRef<E>(null);
  useEffect(() => {
    const caja = tira.current;
    const boton = caja?.querySelector<HTMLElement>(ELEGIDA);
    if (!caja || !boton) return;
    const c = caja.getBoundingClientRect();
    const b = boton.getBoundingClientRect();
    if (b.left < c.left + AIRE) caja.scrollLeft -= c.left + AIRE - b.left;
    else if (b.right > c.right - AIRE) caja.scrollLeft += b.right - (c.right - AIRE);
  }, [elegida]);
  return tira;
}
