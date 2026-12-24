import Frase from '~/componentes/Frase';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { Cargando } from '~/componentes/VistoBueno';
import { COLOR } from '~/lib/colores';

/**
 * Lo que se ve cuando una lista no tiene nada.
 *
 * Antes era una frase gris sobre el fondo, y en un teléfono una pantalla con
 * una sola frase parece una pantalla que no ha cargado. Ahora dice tres cosas,
 * en este orden: qué es esto (el dibujo), por qué está vacío (el título) y qué
 * hacer para que no lo esté (el botón, cuando hay algo que hacer desde aquí; si
 * no, ninguno: un botón que no lleva a nada es peor que no tenerlo).
 *
 * `compacto` es para cuando va dentro de una pantalla con más cosas —«Míos»
 * del tablón, debajo de lo que hay por cobrar—: el mismo dibujo, más pequeño y
 * con menos aire.
 */
export default function Vacio({
  pieza,
  titulo,
  texto,
  accion,
  compacto = false,
}: {
  pieza: NombrePieza;
  /** Con la palabra que va en miel entre asteriscos (`Frase`). */
  titulo: string;
  texto?: string;
  accion?: { texto: string; onPulsar: () => void; icono?: NombreIcono; ocupado?: boolean } | null;
  compacto?: boolean;
}): React.ReactElement {
  return (
    <div className={`aparecer flex shrink-0 flex-col items-center text-center ${compacto ? 'px-2 py-5' : 'px-4 pb-8 pt-6'}`}>
      <Escena pieza={pieza} tamano={compacto ? 104 : 148} />
      <h2 className={`font-display font-semibold -tracking-[0.02em] ${compacto ? 'mt-2.5 text-[17.5px]' : 'mt-4 text-[24px] leading-tight'}`}>
        <Frase texto={titulo} />
      </h2>
      {texto && <p className="mt-2 max-w-[310px] text-pretty text-[13.5px] leading-[1.55] text-ink-2">{texto}</p>}
      {accion && (
        <button
          type="button"
          onClick={accion.onPulsar}
          disabled={accion.ocupado}
          className="pulsable boton boton-miel mt-6 min-w-[210px] !min-h-[52px] px-6 text-[15px]"
        >
          {accion.ocupado ? <Cargando /> : accion.icono && <Icono nombre={accion.icono} tamano={17} grosor={2.4} />}
          {accion.texto}
        </button>
      )}
    </div>
  );
}

/**
 * Un dibujo con su luz: el resplandor violeta detrás y el panal en línea, que
 * es lo que hace que parezca puesto en la pantalla y no pegado encima.
 */
export function Escena({ pieza, tamano, className = '' }: { pieza: NombrePieza; tamano: number; className?: string }): React.ReactElement {
  return (
    <span className={`relative flex shrink-0 items-center justify-center ${className}`} style={{ width: tamano * 1.7, height: tamano * 1.12 }}>
      <svg viewBox="-102 -67 204 134" className="absolute inset-0 h-full w-full overflow-visible" fill="none" aria-hidden>
        <defs>
          <radialGradient id="escena-luz">
            <stop offset="0" stopColor="#8E6BFF" stopOpacity="0.62" />
            <stop offset="0.6" stopColor="#6A4FF0" stopOpacity="0.2" />
            <stop offset="1" stopColor="#6A4FF0" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle r="92" fill="url(#escena-luz)" />
        <g stroke={COLOR.miel} strokeWidth="1.3" strokeLinejoin="round">
          {CELDAS.map(([x, y, o]) => (
            <path key={`${x},${y}`} d="M25 0 12.5 21.65h-25L-25 0l12.500-21.650h25z" transform={`translate(${x} ${y})`} opacity={o} />
          ))}
        </g>
      </svg>
      <Pieza nombre={pieza} tamano={tamano} className="flotar relative" />
    </span>
  );
}

/** Las celdas de línea de detrás: su centro y cuánto se ven. Encajan de verdad. */
const CELDAS: [number, number, number][] = [
  [-75, 0, 0.42],
  [75, 0, 0.42],
  [-37.5, -21.65, 0.3],
  [37.5, -21.65, 0.3],
  [-37.5, 21.65, 0.3],
  [37.5, 21.65, 0.3],
  [-75, -43.3, 0.18],
  [75, 43.3, 0.18],
];
