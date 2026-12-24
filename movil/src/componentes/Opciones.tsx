import type { ReactNode } from 'react';
import { HEX } from '~/componentes/Celda';
import Pieza, { Moneda } from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { COLOR } from '~/lib/colores';

/**
 * Elegir una cosa entre varias.
 *
 * `FichaOpcion` es la que lleva su dibujo y su explicación: por dónde se manda
 * un trato, si pagas o cobras, seguir un agente o administrarlo. Elegida se
 * bordea de miel y se le llena la celda de la esquina; teñirla entera dejaría
 * la explicación en letra pequeña sobre amarillo.
 *
 * `OpcionMoneda` es la de una moneda: con su ficha delante, que se reconoce
 * antes de leer el nombre.
 */
export function FichaOpcion({
  pieza,
  titulo,
  nota,
  puesta,
  onElegir,
  enFila = false,
  lado,
}: {
  pieza: NombrePieza;
  titulo: ReactNode;
  nota?: ReactNode;
  puesta: boolean;
  onElegir: () => void;
  /** A todo lo ancho, con el dibujo al lado; si no, en columna, para ir de dos en dos. */
  enFila?: boolean;
  /** Cuánto mide el dibujo. */
  lado?: number;
}): React.ReactElement {
  const clase = `pulsable relative w-full p-3.5 text-left ${puesta ? 'ficha-opcion ficha-opcion-puesta' : 'ficha-opcion'}`;
  return enFila ? (
    <button type="button" role="radio" aria-checked={puesta} onClick={onElegir} className={`${clase} flex items-center gap-3`}>
      <Pieza nombre={pieza} tamano={lado ?? 66} className="-my-1" />
      <span className="min-w-0 grow">
        <span className="titulo-tarjeta block">{titulo}</span>
        {nota && <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-ink-2">{nota}</span>}
      </span>
      <Marca puesta={puesta} />
    </button>
  ) : (
    <button type="button" role="radio" aria-checked={puesta} onClick={onElegir} className={`${clase} flex flex-col items-start`}>
      <span className="absolute right-2.5 top-2.5">
        <Marca puesta={puesta} />
      </span>
      <Pieza nombre={pieza} tamano={lado ?? 62} className="-ml-1 -mt-0.5" />
      <span className="titulo-tarjeta mt-1.5 block !text-[15.5px]">{titulo}</span>
      {nota && <span className="mt-0.5 block text-[12.5px] leading-[1.42] text-ink-2">{nota}</span>}
    </button>
  );
}

/** La celda que se llena al elegir. */
export function Marca({ puesta, tamano = 24 }: { puesta: boolean; tamano?: number }): React.ReactElement {
  return (
    <svg viewBox="0 0 40 40" width={tamano} height={tamano} className="shrink-0" aria-hidden>
      <polygon
        points={HEX}
        fill={puesta ? COLOR.miel : '#1B1533'}
        stroke={puesta ? COLOR.miel : '#6D5CB8'}
        strokeWidth="3"
        strokeLinejoin="round"
      />
      {puesta && (
        <path className="brotar" d="M12.8 20.6l5 4.9 9.6-10.3" fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function OpcionMoneda({
  simbolo,
  puesta,
  onElegir,
  children,
  disabled = false,
  className = '',
}: {
  simbolo: string;
  puesta: boolean;
  onElegir: () => void;
  disabled?: boolean;
  /** En vez del símbolo: un precio en esa moneda, por ejemplo. */
  children?: ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={puesta}
      onClick={onElegir}
      disabled={disabled}
      className={`pulsable flex min-h-[44px] items-center justify-center gap-1.5 rounded-full py-1 pl-2 pr-4 text-[14px] font-semibold disabled:opacity-40 ${
        puesta ? 'opcion-puesta' : 'opcion'
      } ${className}`}
    >
      <Moneda simbolo={simbolo} tamano={30} />
      <span className="min-w-0">{children ?? simbolo}</span>
    </button>
  );
}
