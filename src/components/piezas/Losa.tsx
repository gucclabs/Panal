import type { ReactNode } from 'react';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';

/**
 * Una cifra (o un dato) en su losa: el número grande en miel con su unidad en
 * blanco, su nombre y, en la esquina, el dibujo de lo que cuenta. La usan la portada, la
 * ficha de un agente, el panel y En vivo, para que una cifra se lea igual en
 * todas. Todas del mismo oscuro que las demás tarjetas.
 *
 * El dibujo va siempre entero, dentro de la losa y en su propio hueco: ni lo
 * corta el borde ni pisa el texto.
 */
export default function Losa({
  pieza,
  anchoPieza = 96,
  anchoPiezaMovil,
  clasePieza,
  pie,
  className,
  children,
}: {
  pieza?: NombreDePieza;
  /** Lo que mide el dibujo, en píxeles. */
  anchoPieza?: number;
  /** Y en el teléfono, si allí es bastante más pequeño. */
  anchoPiezaMovil?: number;
  clasePieza?: string;
  /** Lo que va al lado del dibujo: el nombre de la cifra, un botón, una flecha.
   * Si no caben los dos en la misma línea —contando la palabra más larga, que no
   * se parte—, el dibujo baja a la siguiente. */
  pie?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn('tarjeta flex min-w-0 flex-col p-5', className)}>
      {children}
      {(pie || pieza) && (
        <div className="flex flex-1 flex-wrap items-end justify-end gap-x-3 gap-y-3 pt-2">
          {pie && <div className="me-auto min-w-min flex-[1_1_6.5rem] self-start">{pie}</div>}
          {pieza && (
            <Pieza
              nombre={pieza}
              ancho={anchoPieza}
              anchoMovil={anchoPiezaMovil}
              className={cn('w-[4.75rem] shrink-0 rtl:-scale-x-100 md:w-24', clasePieza)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** El nombre de una cifra: en arena y justo debajo de ella. */
export function NombreDeCifra({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn('block text-[0.9375rem] font-medium leading-snug text-ink-2', className)}>{children}</span>;
}
