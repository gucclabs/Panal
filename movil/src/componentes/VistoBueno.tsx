import { HEX } from '~/componentes/Celda';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { COLOR } from '~/lib/colores';

/** Hacia dónde salta cada celdilla, desde el centro. */
const SALTOS: [number, number][] = [
  [0, -58],
  [50, -29],
  [50, 29],
  [0, 58],
  [-50, 29],
  [-50, -29],
];

/**
 * Ha salido bien, y se nota.
 *
 * Al pagar, aprobar, entregar o cobrar, la app decía «listo» con una frase
 * igual que las demás. Son los cuatro momentos por los que alguien está aquí:
 * el dibujo de lo que acaba de pasar se posa y saltan seis celdillas de miel y
 * violeta. Una vez y se para: es una confirmación, no un adorno.
 */
export default function VistoBueno({
  tamano = 132,
  pieza = 'pago',
}: {
  tamano?: number;
  pieza?: NombrePieza;
}): React.ReactElement {
  return (
    <span className="relative mx-auto flex shrink-0 items-center justify-center" style={{ width: tamano * 1.35, height: tamano * 1.2 }}>
      <svg viewBox="-80 -80 160 160" className="absolute inset-0 h-full w-full overflow-visible" fill="none" aria-hidden>
        <defs>
          <radialGradient id="visto-halo">
            <stop offset="0" stopColor={COLOR.miel} stopOpacity="0.42" />
            <stop offset="1" stopColor={COLOR.miel} stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle r="78" fill="url(#visto-halo)" className="aparecer" />
        {SALTOS.map(([x, y], i) => (
          <polygon
            key={i}
            points="7.5,0 3.75,6.500 -3.75,6.500 -7.500,0 -3.75,-6.500 3.75,-6.500"
            fill={i % 2 ? '#8E78FF' : '#F6BF63'}
            className="saltar"
            style={{ '--dx': `${x * 1.25}px`, '--dy': `${y * 1.2}px` } as React.CSSProperties}
          />
        ))}
      </svg>
      <Pieza nombre={pieza} tamano={tamano} className="posarse relative" />
    </span>
  );
}

/** «Espera, estoy en ello»: una celda que se recorre a sí misma. */
export function Cargando({ tamano = 18, color = 'currentColor' }: { tamano?: number; color?: string }): React.ReactElement {
  return (
    <svg viewBox="0 0 40 40" width={tamano} height={tamano} fill="none" className="shrink-0" aria-hidden>
      <polygon points={HEX} stroke={color} strokeOpacity="0.25" strokeWidth="4" strokeLinejoin="round" />
      <polygon
        points={HEX}
        stroke={color}
        strokeWidth="4"
        strokeLinejoin="round"
        strokeLinecap="round"
        pathLength={100}
        className="recorrer"
      />
    </svg>
  );
}
