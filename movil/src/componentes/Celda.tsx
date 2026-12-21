import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';

/** La celda del panal, vértice arriba, con las esquinas apenas matadas por el trazo. */
export const HEX = '20,2.8 34.9,11.4 34.9,28.6 20,37.2 5.1,28.6 5.1,11.4';

/**
 * Un icono dentro de su celda.
 *
 * Es la forma de la marca haciendo de lo que en otras apps es un cuadrado de
 * color: la que encabeza una fila, un aviso, una hoja. Va siempre con el mismo
 * tratamiento —fondo del tono al 16 %, borde al 45 %— para que una fila de
 * ajustes y un aviso de disputa sean la misma pieza en otro color.
 *
 * `llena` es para la única que tiene que ganar de un vistazo: el fondo entero
 * en su color y el icono en oscuro.
 */
export default function Celda({
  icono,
  color = '#A894FF',
  tamano = 40,
  llena = false,
  className = '',
}: {
  icono: NombreIcono;
  color?: string;
  tamano?: number;
  llena?: boolean;
  className?: string;
}): React.ReactElement {
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center ${className}`}
      style={{ width: tamano, height: tamano }}
      aria-hidden
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full">
        <polygon
          points={HEX}
          fill={color}
          fillOpacity={llena ? 1 : 0.16}
          stroke={color}
          strokeOpacity={llena ? 1 : 0.45}
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </svg>
      <Icono
        nombre={icono}
        tamano={Math.round(tamano * 0.46)}
        color={llena ? '#14111E' : color}
        grosor={llena ? 2.2 : 1.9}
        className="relative"
      />
    </span>
  );
}

/** Un número de paso —o la letra de una moneda— dentro de su celda. */
export function Numero({ n, tamano = 30, color = '#A894FF' }: { n: number | string; tamano?: number; color?: string }): React.ReactElement {
  return (
    <span
      className="relative flex shrink-0 items-center justify-center font-display font-semibold"
      style={{ width: tamano, height: tamano, fontSize: tamano * 0.44, color }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
        <polygon points={HEX} fill={color} fillOpacity="0.18" stroke={color} strokeOpacity="0.5" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
      <span className="relative">{n}</span>
    </span>
  );
}
