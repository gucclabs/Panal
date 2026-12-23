import { useEffect, useRef, type RefObject } from 'react';
import type { Portada } from './portada/escena';

interface Props {
  /** El hueco que la página le deja al logo. */
  sitio: RefObject<HTMLElement | null>;
  /** El `h1`: las letras 3D se ponen justo encima. */
  titulo: RefObject<HTMLElement | null>;
  /** El bloque de texto entero. */
  texto: RefObject<HTMLElement | null>;
  idioma: string;
  /** Se cumple cuando el titular ya está quieto en su sitio. */
  lista: Promise<void>;
  /** Sin 3D: que la página ponga el dibujo. */
  falla: () => void;
}

/**
 * El fondo de la portada, en 3D (ver `portada/escena.ts`).
 *
 * three se descarga aparte y cuando la página ya se ve: el titular, el texto y
 * los botones no lo esperan.
 */
export default function Portada3D({ sitio, titulo, texto, idioma, lista, falla }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const portada = useRef<Portada | null>(null);
  const avisa = useRef(falla);
  useEffect(() => {
    avisa.current = falla;
  }, [falla]);

  useEffect(() => {
    let viva = true;
    void (async () => {
      try {
        const { crearPortada } = await import('./portada/escena');
        await lista;
        await document.fonts.ready;
        if (!viva || !caja.current || !sitio.current || !titulo.current || !texto.current) return;
        const hecha = await crearPortada({
          caja: caja.current,
          sitio: sitio.current,
          titulo: titulo.current,
          texto: texto.current,
          falla: () => avisa.current(),
        });
        if (!viva) hecha?.libera();
        else if (hecha) portada.current = hecha;
        else avisa.current();
      } catch {
        if (viva) avisa.current();
      }
    })();
    return () => {
      viva = false;
      portada.current?.libera();
      portada.current = null;
    };
  }, [lista, sitio, texto, titulo]);

  // Otro idioma, otras letras.
  useEffect(() => {
    portada.current?.recoloca();
  }, [idioma]);

  return <div ref={caja} className="absolute inset-0" aria-hidden />;
}
