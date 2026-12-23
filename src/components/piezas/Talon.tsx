import type { ReactNode } from 'react';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { ESTADOS } from '@/lib/estados';
import type { EstadoVisual } from '@/lib/estados';
import { cn } from '@/lib/utils';

/**
 * El talón de un encargo o de un trato: el dibujo del paso en que está y su
 * palabra, con el borde y la letra del color de su estado.
 *
 * En una lista de diez encargos, lo primero que se quiere saber es cuál está
 * esperando, cuál se está haciendo y cuál te toca: con el talón se ve desde el
 * otro lado de la mesa, sin leer. En el teléfono es la franja de arriba de la
 * tarjeta; en pantalla ancha, su lado izquierdo, con el dibujo arriba, a la
 * altura del título: en una tarjeta larga, en medio quedaba lejos de todo.
 */
export default function Talon({
  estado,
  pieza,
  children,
  className,
}: {
  estado: EstadoVisual;
  /** Otro dibujo que el de su estado: la persona en vez del agente. */
  pieza?: NombreDePieza;
  children: ReactNode;
  className?: string;
}) {
  const { color, pieza: suya } = ESTADOS[estado];
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-between gap-3 border-t-[5px] bg-[#1E1A15] py-1.5 pe-3 ps-4 sm:w-[8.5rem] sm:border-s-[5px] sm:border-t-0 sm:flex-col sm:justify-start sm:gap-1.5 sm:px-2.5 sm:py-5 sm:text-center',
        className,
      )}
      style={{ borderColor: color, color }}
    >
      <span className="font-display text-[1rem] font-bold leading-[1.12] tracking-[-0.02em] sm:order-2 sm:text-[0.9375rem]">{children}</span>
      <Pieza key={estado} nombre={pieza ?? suya} ancho={92} className="aparecer size-14 shrink-0 sm:order-1 sm:size-[5.25rem]" />
    </div>
  );
}
