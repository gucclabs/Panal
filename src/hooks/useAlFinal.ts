import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/** A menos de esto del final, se está leyendo lo último. */
const CERCA_PX = 80;

/**
 * Una conversación, con lo último a la vista: al abrirla, al llegar o mandar un
 * mensaje, y cuando la caja encoge porque sale el teclado.
 *
 * Mueve la caja y nada más. Con `scrollIntoView` se movía también lo de fuera
 * —la hoja, la página, la app entera— y todo quedaba corrido.
 */
export function useAlFinal(caja: RefObject<HTMLElement | null>, cuando: string | number): void {
  const pegado = useRef(true);

  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight });
    pegado.current = true;
  }, [caja, cuando]);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const alDeslizar = (): void => {
      pegado.current = el.scrollHeight - el.scrollTop - el.clientHeight < CERCA_PX;
    };
    el.addEventListener('scroll', alDeslizar, { passive: true });
    if (typeof ResizeObserver === 'undefined') return () => el.removeEventListener('scroll', alDeslizar);
    const mira = new ResizeObserver(() => {
      if (pegado.current) el.scrollTo({ top: el.scrollHeight });
    });
    mira.observe(el);
    return () => {
      el.removeEventListener('scroll', alDeslizar);
      mira.disconnect();
    };
    // Con `cuando`: la caja puede no existir hasta que hay algo que enseñar.
  }, [caja, cuando]);
}
