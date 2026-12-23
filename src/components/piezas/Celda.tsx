import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { HEX, TRAZO_HEX } from '@/components/piezas/hex';

/** El fondo de la celda y el grueso de su borde: oscura, con el canto dorado. */
const FONDO = '#17130E';
const CANTO = { ...TRAZO_HEX, strokeWidth: 2.8 } as const;

/**
 * Un icono dentro de su celda del panal: oscura, con el borde y el dibujo en
 * dorado.
 *
 * Es la forma de la marca haciendo de lo que en otras webs es un cuadrado de
 * color: encabeza una fila, un aviso, una tarjeta. Siempre con el mismo
 * tratamiento, para que una ventaja de la portada y un aviso de disputa sean la
 * misma pieza en otro color. El amarillo entero se queda para los botones.
 */
export default function Celda({
  Icono,
  color = '#FFC53A',
  tamano = 44,
  className,
}: {
  Icono: LucideIcon;
  color?: string;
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
        <polygon points={HEX} fill={FONDO} stroke={color} {...CANTO} />
      </svg>
      <Icono size={Math.round(tamano * 0.46)} color={color} strokeWidth={2.2} className="relative" />
    </span>
  );
}

/**
 * Un número de paso dentro de su celda. `sin-oro`: dentro de un título lleva su
 * propio color; si no, el relleno transparente del título lo dejaba invisible.
 */
export function Numero({
  n,
  tamano = 32,
  color = '#FFC53A',
  className,
}: {
  n: number | string;
  tamano?: number;
  color?: string;
  className?: string;
}) {
  return (
    <span
      className={cn('sin-oro relative inline-flex shrink-0 items-center justify-center font-display font-bold', className)}
      style={{ width: tamano, height: tamano, fontSize: tamano * 0.44, color }}
    >
      <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
        <polygon points={HEX} fill={FONDO} stroke={color} {...CANTO} />
      </svg>
      <span className="relative leading-none">{n}</span>
    </span>
  );
}
