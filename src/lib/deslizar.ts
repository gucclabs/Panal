/**
 * Mover la lista donde está algo, y nada más.
 *
 * `scrollIntoView` mueve también las cajas de fuera, hasta las que no se pueden
 * deslizar con el dedo: la pantalla entera se quedaba corrida sin forma de
 * volverla a su sitio.
 */

/** La caja que se desliza donde está `el`; `null` si es la página misma. */
export function cajaDe(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/** Un campo, a la vista: lo justo para verlo entero. */
export function ponerALaVista(el: HTMLElement): void {
  const caja = cajaDe(el);
  if (!caja) return;
  const c = caja.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  // En las hojas de la app, los botones del final van pegados abajo y tapan.
  const botones = caja.querySelector('.acciones-hoja');
  const fondo = (botones && !botones.contains(el) ? botones.getBoundingClientRect().top : c.bottom) - 12;
  if (r.bottom > fondo) caja.scrollTop += Math.min(r.bottom - fondo, r.top - c.top - 12);
  else if (r.top < c.top + 12) caja.scrollTop -= c.top + 12 - r.top;
}

/** Algo a lo que se ha pedido ir: arriba del todo, desde donde se lee. */
export function llevarArriba(el: HTMLElement): void {
  const caja = cajaDe(el);
  if (!caja) return;
  const hasta = caja.scrollTop + el.getBoundingClientRect().top - caja.getBoundingClientRect().top - 12;
  const sinPrisa = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  caja.scrollTo({ top: hasta, behavior: sinPrisa ? 'smooth' : 'auto' });
}
