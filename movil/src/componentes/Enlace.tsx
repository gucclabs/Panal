import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import Celda from '~/componentes/Celda';
import Icono from '~/componentes/Icono';
import type { NombreIcono } from '~/componentes/Icono';

/**
 * Una fila que lleva a algún sitio: su celda, qué es, para qué y la flecha.
 *
 * Con `a` es un enlace; con `onPulsar`, un botón. `tono` pinta la tarjeta
 * entera cuando la fila es además un aviso («te toca revisar»): lo que pide
 * hacer algo no puede verse igual que lo que solo está por si acaso.
 */
export default function Enlace({
  a,
  onPulsar,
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
  icono: NombreIcono;
  color?: string;
  titulo: ReactNode;
  pie?: ReactNode;
  /** En vez de la flecha. */
  derecha?: ReactNode;
  tono?: 'miel' | 'terra' | 'oliva' | 'monad';
  disabled?: boolean;
}): React.ReactElement {
  const color_ = color ?? (tono ? { miel: '#E9A53A', terra: '#E0805A', oliva: '#A2B972', monad: '#A894FF' }[tono] : '#A894FF');
  const clase = `pulsable flex w-full shrink-0 items-center gap-3 p-3.5 text-left ${tono ? `tarjeta-${tono}` : 'tarjeta'}`;
  const dentro = (
    <>
      <Celda icono={icono} color={color_} tamano={38} llena={tono === 'miel'} />
      <span className="min-w-0 grow">
        <span className="block text-[14px] font-semibold leading-snug text-ink">{titulo}</span>
        {pie && <span className="mt-0.5 block text-[12px] leading-[1.45] text-ink-3">{pie}</span>}
      </span>
      {derecha ?? <Icono nombre="atras" tamano={16} color="#A39CBD" grosor={2} className="shrink-0 rotate-180" />}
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
