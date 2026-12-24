import { HEX } from '~/componentes/Celda';
import { COLOR } from '~/lib/colores';

/**
 * Un reparto dibujado: diez celdas, y en miel la parte de quien trabaja.
 *
 * Lo que vuelve a quien paga son las celdas vacías. Una celda puede quedar a
 * medias: los repartos van de cinco en cinco.
 */
export default function Reparto({ pct, className = '' }: { pct: number; className?: string }): React.ReactElement {
  const corte = 2 + (Math.min(100, Math.max(0, pct)) / 100) * (ANCHO - 4);
  return (
    <svg viewBox={`0 0 ${ANCHO} 40`} className={`block w-full ${className}`} aria-hidden>
      <Fila relleno="#1C1634" borde={COLOR.falta} />
      <svg x="0" y="0" width={corte} height="40" viewBox={`0 0 ${corte} 40`} overflow="hidden">
        <Fila relleno={COLOR.miel} borde={COLOR.miel} />
      </svg>
    </svg>
  );
}

const PASO = 37.5;
const ANCHO = PASO * 9 + 40;

function Fila({ relleno, borde }: { relleno: string; borde: string }): React.ReactElement {
  return (
    <>
      {Array.from({ length: 10 }, (_, i) => (
        <polygon
          key={i}
          points={HEX}
          transform={`translate(${i * PASO} 0)`}
          fill={relleno}
          stroke={borde}
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      ))}
    </>
  );
}
