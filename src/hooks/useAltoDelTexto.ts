import { useLayoutEffect, useRef } from 'react';

/**
 * Un cuadro de texto que crece con lo que se escribe, hasta su `max-height`.
 *
 * El del chat se quedaba en una línea: en el teléfono, a la segunda ya no se
 * veía entero lo que se iba a mandar, y ahí cada mensaje se paga.
 */
export function useAltoDelTexto(valor: string) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // Escondido no mide nada: se queda con las líneas de `rows`. A lo que mide
    // el texto se le suman los bordes, que `scrollHeight` no los cuenta.
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [valor]);
  return ref;
}
