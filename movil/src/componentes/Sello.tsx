import Icono from '~/componentes/Icono';
import { HEX } from '~/componentes/Celda';
import { ESTADOS } from '~/lib/estados';
import type { EstadoVisual } from '~/lib/estados';

/**
 * El sello de un estado: su celdilla con el icono y su palabra.
 *
 * El mismo en una tarjeta del chat, en la cabecera de un trato y en la lista
 * del panel. El texto lo pone quien lo usa («Entregado», «En revisión», «Te
 * toca aprobar»): el color y el dibujo dicen de qué va, la palabra dice qué.
 */
export default function Sello({
  estado,
  children,
  grande = false,
}: {
  estado: EstadoVisual;
  children: React.ReactNode;
  grande?: boolean;
}): React.ReactElement {
  const { color, icono } = ESTADOS[estado];
  const lado = grande ? 24 : 19;
  return (
    <span
      key={estado}
      className={`aparecer inline-flex max-w-full shrink-0 items-center rounded-full font-semibold ${
        grande ? 'gap-2 py-1.5 pl-1.5 pr-3.5 text-[13px]' : 'gap-1.5 py-1 pl-1 pr-2.5 text-[11.5px]'
      }`}
      style={{ color, background: `${color}1F`, boxShadow: `inset 0 0 0 1px ${color}40` }}
    >
      <span className="relative flex shrink-0 items-center justify-center" style={{ width: lado, height: lado }}>
        <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
          <polygon points={HEX} fill={color} />
        </svg>
        <Icono nombre={icono} tamano={Math.round(lado * 0.58)} color="#14111E" grosor={2.6} className="relative" />
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
