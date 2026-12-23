import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { HEX, TRAZO_HEX } from '@/components/piezas/hex';

/** Lo que se dibuja encima de una celda de color. */
const TINTA = '#17110A';

/**
 * Un icono dentro de su celda del panal: maciza, del amarillo del logo.
 *
 * Es la forma de la marca haciendo de lo que en otras webs es un cuadrado de
 * color: encabeza una fila, un aviso, una tarjeta. Siempre con el mismo
 * tratamiento, para que una ventaja de la portada y un aviso de disputa sean la
 * misma pieza en otro color.
 */
export default function Celda({
  Icono,
  color = '#E29A2E',
  tinta = TINTA,
  tamano = 44,
  className,
}: {
  Icono: LucideIcon;
  color?: string;
  /** El del dibujo, si la celda es oscura. */
  tinta?: string;
  tamano?: number;
  className?: string;
}) {
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: tamano, height: tamano }}
      aria-hidden
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full">
        <polygon points={HEX} fill={color} stroke={color} {...TRAZO_HEX} />
      </svg>
      <Icono size={Math.round(tamano * 0.46)} color={tinta} strokeWidth={2.2} className="relative" />
    </span>
  );
}

/** Un número de paso dentro de su celda. */
export function Numero({
  n,
  tamano = 32,
  color = '#E29A2E',
  tinta = TINTA,
  className,
}: {
  n: number | string;
  tamano?: number;
  color?: string;
  tinta?: string;
  className?: string;
}) {
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center font-display font-bold', className)}
      style={{ width: tamano, height: tamano, fontSize: tamano * 0.44, color: tinta }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
        <polygon points={HEX} fill={color} stroke={color} {...TRAZO_HEX} />
      </svg>
      <span className="relative leading-none">{n}</span>
    </span>
  );
}
