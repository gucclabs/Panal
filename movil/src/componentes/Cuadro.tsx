import type { ReactNode } from 'react';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';

/**
 * El cuadro de una pantalla: su cifra, lo que se puede hacer con ella y un
 * dibujo grande a la derecha.
 *
 * Uno por pantalla como mucho. Es lo primero que se mira, y dos cosas que se
 * miran primero no existen. El texto va a la izquierda y el dibujo tiene su
 * sitio: ni lo tapa ni se sale.
 *
 * `debajo` ocupa todo el ancho, por debajo de los dos: el botón, un camino.
 */
export default function Cuadro({
  pieza,
  lado = 116,
  tono,
  debajo,
  children,
  className = '',
}: {
  pieza?: NombrePieza;
  /** Cuánto mide el dibujo. En una pantalla estrecha, un tercio: el texto manda. */
  lado?: number;
  /** El violeta de cada uno, para que dos pantallas seguidas no sean la misma. */
  tono?: 'lila' | 'uva' | 'fucsia' | 'terra';
  debajo?: ReactNode;
  children: ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <section className={`cuadro ${tono ? `cuadro-${tono}` : ''} ${className}`}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 grow">{children}</div>
        {pieza && <Pieza nombre={pieza} tamano={lado} medida={`min(${lado}px, 35vw)`} className="flotar -my-1.5 -mr-1.5 self-start drop-shadow-[0_14px_14px_rgba(5,3,14,.4)]" />}
      </div>
      {debajo}
    </section>
  );
}
