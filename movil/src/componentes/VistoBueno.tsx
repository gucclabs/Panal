import { HEX } from '~/componentes/Celda';
import { ESTADOS } from '~/lib/estados';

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
 * la celda se dibuja, la marca la cierra y saltan seis celdillas. Una vez y se
 * para: es una confirmación, no un adorno.
 */
export default function VistoBueno({
  tamano = 96,
  color = ESTADOS.aprobado.color,
}: {
  tamano?: number;
  color?: string;
}): React.ReactElement {
  return (
    <svg
      viewBox="-80 -80 160 160"
      width={tamano * 1.4}
      height={tamano * 1.4}
      className="mx-auto shrink-0"
      fill="none"
      aria-hidden
    >
      <defs>
        <radialGradient id="visto-halo">
          <stop offset="0" stopColor={color} stopOpacity="0.3" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle r="76" fill="url(#visto-halo)" className="aparecer" />
      {SALTOS.map(([x, y], i) => (
        <polygon
          key={i}
          points="0,-7 6.1,-3.5 6.1,3.5 0,7 -6.1,3.5 -6.1,-3.5"
          fill={i % 2 ? '#836EF9' : '#E9A53A'}
          className="saltar"
          style={{ '--dx': `${x}px`, '--dy': `${y}px` } as React.CSSProperties}
        />
      ))}
      <g transform="translate(-50 -50) scale(2.5)">
        <polygon points={HEX} fill={color} fillOpacity="0.16" className="aparecer" />
        <polygon
          points={HEX}
          stroke={color}
          strokeWidth="1.8"
          strokeLinejoin="round"
          pathLength={100}
          className="trazar"
        />
        <path
          d="M12.6 20.6l5 5L27.6 15"
          stroke={color}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={100}
          className="trazar trazar-despues"
        />
      </g>
    </svg>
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
