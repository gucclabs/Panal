import Icono from '~/componentes/Icono';
import { HEX } from '~/componentes/Celda';
import { letraSobre } from '~/lib/colores';
import { ESTADOS } from '~/lib/estados';
import type { EstadoVisual } from '~/lib/estados';

/**
 * El sello de un estado: su celdilla con el icono y su palabra.
 *
 * El mismo en una tarjeta del chat, en la cabecera de un trato y en la lista
 * del panel. El texto lo pone quien lo usa («Entregado», «En revisión», «Te
 * toca aprobar»): el color y el dibujo dicen de qué va, la palabra dice qué.
 *
 * Todos sobre el mismo oscuro: el color lo ponen la celda y la palabra, y no un
 * fondo teñido detrás del texto.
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
  const lado = grande ? 25 : 20;
  return (
    <span
      key={estado}
      className={`aparecer inline-flex max-w-full shrink-0 items-center rounded-full bg-hondo font-semibold ${
        grande ? 'gap-2 py-1.5 pl-1.5 pr-3.5 text-[13px]' : 'gap-1.5 py-1 pl-1 pr-2.5 text-[11.5px]'
      }`}
      style={{ color, boxShadow: `inset 0 0 0 1.2px ${color}73` }}
    >
      <span className="relative flex shrink-0 items-center justify-center" style={{ width: lado, height: lado }}>
        <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
          <polygon points={HEX} fill={color} stroke={color} strokeWidth="3.4" strokeLinejoin="round" />
        </svg>
        <Icono nombre={icono} tamano={Math.round(lado * 0.6)} color={letraSobre(color)} grosor={2.7} className="relative" />
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}
