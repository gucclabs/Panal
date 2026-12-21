/**
 * Las dos cabeceras de la app, y ninguna más.
 *
 * Había veinte, escritas una a una, con cuatro tamaños de título, tres rayas
 * de debajo y dos botones de volver distintos. Pasar de una pantalla a otra
 * movía el título unos píxeles, y eso se nota aunque no se sepa decir qué es.
 */
import type { ReactNode } from 'react';
import Icono from '~/componentes/Icono';
import { useTextos } from '~/i18n/idiomas';

/** La de una pestaña: el título grande y, a la derecha, lo que se puede hacer. */
export function CabeceraPestana({
  titulo,
  sub,
  children,
}: {
  titulo: string;
  sub?: ReactNode;
  children?: ReactNode;
}): React.ReactElement {
  return (
    <header className="relative shrink-0 px-5 pb-4 pt-5">
      <div className="flex min-h-[44px] items-center justify-between gap-3">
        <h1 className="titulo-pantalla min-w-0">{titulo}</h1>
        {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
      </div>
      {sub && <p className="mt-1.5 max-w-[330px] text-pretty text-[13px] leading-[1.5] text-ink-2">{sub}</p>}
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
    <header className="relative flex shrink-0 items-center gap-3 px-4 pb-3 pt-3.5">
      <button type="button" onClick={onVolver} aria-label={volver ?? T.comun.atras} className="pulsable redondo">
        <Icono nombre="atras" tamano={19} color="#F2EFFA" grosor={2.1} className="-ml-0.5" />
      </button>
      {avatar}
      <div className="min-w-0 grow">
        {titulo && (
          <h1 className="truncate font-display text-[20px] font-semibold leading-tight -tracking-[0.015em]">{titulo}</h1>
        )}
        {sub && <p className="mt-0.5 truncate text-[12px] text-ink-3">{sub}</p>}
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
          {detalle && <span className="font-normal normal-case tracking-normal"> · {detalle}</span>}
        </span>
      </h2>
      {children}
    </div>
  );
}
