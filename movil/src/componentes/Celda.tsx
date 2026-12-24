import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import { COLOR, letraSobre } from '~/lib/colores';

/** La celda del logo: tumbada, con un vértice a cada lado. Las esquinas las redondea el trazo. */
export const HEX = '37.2,20 28.6,34.9 11.4,34.9 2.8,20 11.4,5.1 28.6,5.1';

/**
 * Un icono dentro de su celda.
 *
 * Es la forma de la marca haciendo de lo que en otras apps es un cuadrado de
 * color. Va en lo pequeño: un aviso, un archivo, un detalle. Donde haya sitio
 * para explicar de qué va algo, un dibujo (`Pieza`).
 *
 * `llena` es para la única que tiene que ganar de un vistazo: la celda entera
 * en su color.
 */
export default function Celda({
  icono,
  color,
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
  const relleno = color ?? COLOR.miel;
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center ${className}`}
      style={{ width: tamano, height: tamano }}
      aria-hidden
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full">
        {llena ? (
          <polygon points={HEX} fill={relleno} stroke={relleno} strokeWidth="3.6" strokeLinejoin="round" />
        ) : (
          <polygon
            points={HEX}
            fill={color ?? '#2B2255'}
            fillOpacity={color ? 0.2 : 1}
            stroke={color ?? '#6D5CB8'}
            strokeOpacity={color ? 0.7 : 1}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        )}
      </svg>
      <Icono
        nombre={icono}
        tamano={Math.round(tamano * 0.48)}
        color={llena ? letraSobre(relleno) : (color ?? COLOR.mielClara)}
        grosor={llena ? 2.3 : 2}
        className="relative"
      />
    </span>
  );
}

/** Un número de paso —o una letra— dentro de su celda. */
export function Numero({ n, tamano = 30, color }: { n: number | string; tamano?: number; color?: string }): React.ReactElement {
  return (
    <span
      className="relative flex shrink-0 items-center justify-center font-sans font-bold tabular-nums"
      style={{ width: tamano, height: tamano, fontSize: tamano * 0.42, color: color ?? COLOR.mielClara }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
        <polygon
          points={HEX}
          fill={color ?? '#2B2255'}
          fillOpacity={color ? 0.2 : 1}
          stroke={color ?? '#6D5CB8'}
          strokeOpacity={color ? 0.75 : 1}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
      </svg>
      <span className="relative">{n}</span>
    </span>
  );
}
