import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ESTADOS } from '@/lib/estados';
import type { EstadoVisual } from '@/lib/estados';
import { HEX, TRAZO_HEX } from '@/components/piezas/hex';

/**
 * El sello de un estado: su celdilla con el icono y su palabra.
 *
 * El mismo en la fila de un encargo, en la cabecera de un trato y en el chat.
 * Va lleno de su color: se reconoce de lejos. El color y el dibujo dicen de qué
 * va; la palabra, que la pone quien lo usa, dice qué.
 */
export default function Sello({
  estado,
  children,
  grande = false,
  className,
}: {
  estado: EstadoVisual;
  children: ReactNode;
  grande?: boolean;
  className?: string;
}) {
  const { fondo, tinta, Icono } = ESTADOS[estado];
  const lado = grande ? 26 : 21;
  return (
    <span
      key={estado}
      className={cn(
        'aparecer inline-flex w-fit max-w-full items-center rounded-full font-semibold',
        grande ? 'gap-2 py-1.5 pe-4 ps-2 text-[0.875rem]' : 'gap-1.5 py-1 pe-3 ps-1.5 text-[0.75rem]',
        className,
      )}
      style={{ background: fondo, color: tinta }}
    >
      <span className="relative flex shrink-0 items-center justify-center" style={{ width: lado, height: lado }}>
        <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
          <polygon points={HEX} fill={tinta} stroke={tinta} {...TRAZO_HEX} />
        </svg>
        <Icono size={Math.round(lado * 0.54)} color={fondo} strokeWidth={2.6} className="relative" aria-hidden />
      </span>
      <span className="min-w-0 leading-tight">{children}</span>
    </span>
  );
}
