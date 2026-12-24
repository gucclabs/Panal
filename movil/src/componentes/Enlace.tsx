import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';
import Pieza from '~/componentes/Pieza';
import type { NombrePieza } from '~/componentes/Pieza';
import { COLOR } from '~/lib/colores';

/**
 * Una fila que lleva a algún sitio: su dibujo, qué es, para qué y la flecha.
 *
 * Con `a` es un enlace; con `onPulsar`, un botón. `tono` marca la tarjeta
 * entera cuando la fila es además un aviso («te toca revisar»): lo que pide
 * hacer algo no puede verse igual que lo que solo está por si acaso.
 */
export default function Enlace({
  a,
  onPulsar,
  pieza,
  icono,
  color,
  titulo,
  pie,
  derecha,
  tono,
  disabled,
}: {
  a?: string;
  onPulsar?: () => void;
  pieza?: NombrePieza;
  /** Donde no hay dibujo que lo diga mejor. */
  icono?: NombreIcono;
  color?: string;
  titulo: ReactNode;
  pie?: ReactNode;
  /** En vez de la flecha. */
  derecha?: ReactNode;
  tono?: 'miel' | 'terra' | 'oliva' | 'monad';
  disabled?: boolean;
}): React.ReactElement {
  const clase = `pulsable flex w-full shrink-0 items-center gap-3 p-3.5 text-left ${tono ? `tarjeta-${tono}` : 'tarjeta'}`;
  const dentro = (
    <>
      {pieza ? <Pieza nombre={pieza} tamano={50} className="-my-0.5" /> : icono && <Celda icono={icono} color={color} tamano={40} />}
      <span className="min-w-0 grow">
        <span className="block text-[14.5px] font-semibold leading-snug text-ink">{titulo}</span>
        {pie && <span className="mt-0.5 block text-[12.5px] leading-[1.45] text-ink-2">{pie}</span>}
      </span>
      {derecha ?? <Icono nombre="atras" tamano={16} color={COLOR.miel} grosor={2.4} className="shrink-0 rotate-180" />}
    </>
  );
  return a ? (
    <Link to={a} className={clase}>
      {dentro}
    </Link>
  ) : (
    <button type="button" onClick={onPulsar} disabled={disabled} className={`${clase} disabled:opacity-60`}>
      {dentro}
    </button>
  );
}
