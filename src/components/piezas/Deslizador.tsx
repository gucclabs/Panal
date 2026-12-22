import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';

/**
 * La barra de «cuánto para cada uno»: el reparto de un pacto y el de una
 * disputa.
 *
 * Es un `range` de verdad —teclado, lector de pantalla y dedo, como siempre—,
 * pero dibujado entero en `.deslizador`: el del navegador pinta de blanco la
 * parte vacía cuando el color de acento es claro, y en una página oscura era lo
 * que más llamaba la vista. Lo que va lleno lo dice `--lleno`.
 */
export default function Deslizador({
  valor,
  alCambiar,
  min = 0,
  max = 100,
  paso = 1,
  className,
}: {
  valor: number;
  alCambiar: (valor: number) => void;
  min?: number;
  max?: number;
  paso?: number;
  className?: string;
}) {
  const parte = max > min ? (valor - min) / (max - min) : 0;
  return (
    <input
      type="range"
      min={min}
      max={max}
      step={paso}
      value={valor}
      onChange={(e) => alCambiar(Number(e.target.value))}
      className={cn('deslizador', className)}
      // Hasta el centro del pomo (20 px), que no recorre la pista entera.
      style={{ '--lleno': `calc(${parte} * (100% - 20px) + 10px)` } as CSSProperties}
    />
  );
}
