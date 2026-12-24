import type { ReactNode } from 'react';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';

/**
 * Una categoría para filtrar o para elegir: su dibujo, cómo se llama y, si
 * sirve de algo, cuántos hay. Elegida se bordea de miel.
 *
 * En una fila que se desliza (`w-[98px]`) o en una rejilla (`ancho="w-full"`).
 */
export default function FichaCategoria({
  pieza,
  activa,
  cuantos,
  onPulsar,
  rol,
  ancho = 'w-[98px] shrink-0 snap-start',
  children,
}: {
  pieza: NombrePieza;
  activa: boolean;
  cuantos?: number;
  onPulsar: () => void;
  /** `radio` si es la respuesta a una pregunta; sin él, un filtro que se pone y se quita. */
  rol?: 'radio';
  ancho?: string;
  children: ReactNode;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onPulsar}
      {...(rol === 'radio' ? { role: 'radio', 'aria-checked': activa } : { 'aria-pressed': activa })}
      className={`pulsable flex flex-col items-center px-1 pb-2.5 pt-2 text-center ${ancho} ${
        activa ? 'ficha-opcion ficha-opcion-puesta' : 'ficha-opcion'
      }`}
    >
      <Pieza nombre={pieza} tamano={50} />
      <span className={`mt-1.5 flex min-h-[29px] items-center text-[11.8px] font-semibold leading-[1.2] tracking-[-0.005em] ${activa ? 'text-ink' : 'text-ink-2'}`}>
        <span className="line-clamp-2 [overflow-wrap:break-word]">{children}</span>
      </span>
      {cuantos !== undefined && (
        <span className={`mt-1 text-[11.5px] font-bold leading-none tabular-nums ${activa ? 'text-dorado' : 'text-ink-3'}`}>{cuantos}</span>
      )}
    </button>
  );
}
