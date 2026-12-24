/**
 * Las dos cabeceras de la app, y ninguna más.
 *
 * Había veinte, escritas una a una, con cuatro tamaños de título, tres rayas
 * de debajo y dos botones de volver distintos. Pasar de una pantalla a otra
 * movía el título unos píxeles, y eso se nota aunque no se sepa decir qué es.
 */
import type { ReactNode } from 'react';
import Frase from '~/componentes/Frase';
import Icono from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';
import { COLOR } from '~/lib/colores';

/** La de una pestaña: el título grande y, a la derecha, lo que se puede hacer. */
export function CabeceraPestana({
  titulo,
  sub,
  children,
}: {
  /** Con la palabra que va en miel entre asteriscos (`Frase`). */
  titulo: string;
  sub?: ReactNode;
  children?: ReactNode;
}): React.ReactElement {
  return (
    <header className="relative shrink-0 px-5 pb-4 pt-5">
      <div className="flex min-h-[44px] items-center justify-between gap-3">
        <h1 className="titulo-pantalla min-w-0">
          <Frase texto={titulo} />
        </h1>
        {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
      </div>
      {sub && <p className="mt-1.5 max-w-[330px] text-pretty text-[13.5px] leading-[1.5] text-ink-2">{sub}</p>}
    </header>
  );
}

/** La de una pantalla a la que se entra: volver, quién o qué es, y su acción. */
export function CabeceraInterior({
  titulo,
  sub,
  onVolver,
  volver,
  avatar,
  children,
}: {
  /** Si es un texto de la casa, dentro de un `Frase`. El nombre de un agente va tal cual. */
  titulo?: ReactNode;
  sub?: ReactNode;
  onVolver: () => void;
  /** Lo que dice el lector de pantalla; por defecto, «Atrás». */
  volver?: string;
  avatar?: ReactNode;
  children?: ReactNode;
}): React.ReactElement {
  const T = useTextos();
  return (
    <header className="relative flex shrink-0 items-center gap-2.5 px-4 pb-3 pt-3.5">
      <button type="button" onClick={onVolver} aria-label={volver ?? T.comun.atras} className="pulsable redondo">
        <Icono nombre="atras" tamano={19} color={COLOR.tinta} grosor={2.4} className="-ml-0.5" />
      </button>
      {avatar}
      <div className="min-w-0 grow">
        {titulo && (
          // Un nombre se corta con puntos; un título de la app, nunca: pasa a dos líneas.
          <h1
            className={`font-display text-[clamp(17px,5.4vw,21px)] font-semibold -tracking-[0.02em] ${
              typeof titulo === 'string' ? 'truncate leading-[1.25]' : 'leading-[1.15] [overflow-wrap:break-word]'
            }`}
          >
            {titulo}
          </h1>
        )}
        {sub && <p className="mt-0.5 truncate text-[12px] -tracking-[0.005em] text-ink-3">{sub}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </header>
  );
}

/** El rótulo de un apartado, con lo que se pueda hacer en él a la derecha. */
export function Apartado({
  titulo,
  detalle,
  children,
  className = '',
}: {
  titulo: ReactNode;
  detalle?: ReactNode;
  children?: ReactNode;
  className?: string;
}): React.ReactElement {
  return (
    <div className={`flex min-h-[28px] shrink-0 items-center justify-between gap-3 ${className}`}>
      <h2 className="rotulo min-w-0">
        <span className="min-w-0">
          {titulo}
          {detalle && <span className="font-medium normal-case tracking-normal text-ink-3"> · {detalle}</span>}
        </span>
      </h2>
      {children}
    </div>
  );
}
