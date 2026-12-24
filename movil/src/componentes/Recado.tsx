import type { ReactNode } from 'react';
import Pieza, { type NombrePieza } from '~/componentes/Pieza';

/**
 * Un recado: su dibujo, qué pasa y qué hay que saber.
 *
 * Es la tarjeta de «te toca», «ojo con esto» y «ya está». Cada pantalla la
 * hacía con un icono distinto en una esquina y el texto apretado al lado; aquí
 * el dibujo dice de qué va antes de leer, y el tono, si corre prisa.
 *
 * Lo que se puede hacer va debajo, a todo el ancho (`acciones`): un botón al
 * lado del dibujo se queda sin sitio en cuanto el texto cambia de idioma.
 */
export default function Recado({
  pieza,
  tono,
  titulo,
  children,
  acciones,
  lado = 60,
  alerta = false,
  className = '',
}: {
  pieza: NombrePieza;
  tono?: 'miel' | 'terra' | 'oliva' | 'monad';
  titulo?: ReactNode;
  children?: ReactNode;
  acciones?: ReactNode;
  lado?: number;
  /** El lector de pantalla lo dice en cuanto sale. */
  alerta?: boolean;
  className?: string;
}): React.ReactElement {
  return (
    <section role={alerta ? 'alert' : undefined} className={`${tono ? `tarjeta-${tono}` : 'tarjeta'} shrink-0 p-4 ${className}`}>
      <div className="flex items-center gap-3">
        <Pieza nombre={pieza} tamano={lado} className="-my-1 -ml-1.5" />
        <div className="min-w-0 grow">
          {titulo && <p className={`titulo-tarjeta ${tono === 'terra' ? '!text-terra-clara' : ''}`}>{titulo}</p>}
          {children && <div className={`text-[13.5px] leading-[1.5] text-ink-2 ${titulo ? 'mt-1' : ''}`}>{children}</div>}
        </div>
      </div>
      {acciones && <div className="mt-3.5 flex flex-col gap-2.5">{acciones}</div>}
    </section>
  );
}
