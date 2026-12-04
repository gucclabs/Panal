/**
 * Un teléfono con el «Sitio de escritorio» de Chrome activado.
 *
 * En ese modo Chrome no hace caso del `<meta name="viewport">`: dibuja la
 * página a 980 px de ancho y la encoge hasta el ancho de la pantalla, unos
 * 412 px. Todo queda al 42 %: el texto de 16 px se ve como de 7 px. Las
 * `@media` de ancho ven 980 y eligen la versión de tableta, y no hay forma de
 * cambiarlo desde la página.
 *
 * Lo que sí se puede: notarlo y agrandar la letra y los botones (la clase
 * `escritorio-en-movil` en `<html>`, ver index.css), y decir cómo volver a la
 * vista de móvil (`AvisoEscritorioEnMovil`). Se nota porque la pantalla es de
 * teléfono (`screen` sigue dando su ancho real, el de la pantalla) mientras la
 * página es ancha como la de un ordenador, y el puntero es un dedo.
 */

export function esEscritorioEnMovil(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  const tactil = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  const pantallaDeTelefono = Math.min(window.screen.width, window.screen.height) < 600;
  // El doble largo: un móvil girado (unos 900 px) no cuenta como escritorio.
  return tactil && pantallaDeTelefono && window.innerWidth >= 900 && window.innerWidth > window.screen.width * 1.6;
}

/** Pone o quita la clase al arrancar y cada vez que cambia el tamaño. */
export function vigilarEscritorioEnMovil(): void {
  const aplicar = () => document.documentElement.classList.toggle('escritorio-en-movil', esEscritorioEnMovil());
  aplicar();
  window.addEventListener('resize', aplicar, { passive: true });
}
