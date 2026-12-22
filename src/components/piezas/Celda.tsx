import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { HEX } from '@/components/piezas/hex';

/**
 * Un icono dentro de su celda del panal.
 *
 * Es la forma de la marca haciendo de lo que en otras webs es un cuadrado de
 * color: encabeza una fila, un aviso, una tarjeta. Siempre con el mismo
 * tratamiento —fondo del tono al 16 %, borde al 45 %— para que una ventaja de
 * la portada y un aviso de disputa sean la misma pieza en otro color.
 */
export default function Celda({
  Icono,
  color = '#E9A53A',
  tamano = 44,
  llena = false,
  className,
}: {
  Icono: LucideIcon;
  color?: string;
  tamano?: number;
  /** El fondo entero en su color: para la única que tiene que ganar de un vistazo. */
  llena?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center', className)}
      style={{ width: tamano, height: tamano }}
      aria-hidden
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full">
        <polygon
          points={HEX}
          fill={color}
          fillOpacity={llena ? 1 : 0.16}
          stroke={color}
          strokeOpacity={llena ? 1 : 0.45}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <Icono size={Math.round(tamano * 0.44)} color={llena ? '#14111E' : color} strokeWidth={llena ? 2.2 : 1.9} className="relative" />
    </span>
  );
}

/** Un número de paso dentro de su celda. */
export function Numero({
  n,
  tamano = 32,
  color = '#E9A53A',
  className,
}: {
  n: number | string;
  tamano?: number;
  color?: string;
  className?: string;
}) {
  return (
    <span
      className={cn('relative inline-flex shrink-0 items-center justify-center font-display font-semibold', className)}
      style={{ width: tamano, height: tamano, fontSize: tamano * 0.42, color }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
        <polygon points={HEX} fill={color} fillOpacity="0.16" stroke={color} strokeOpacity="0.5" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
      <span className="relative leading-none">{n}</span>
    </span>
  );
}
