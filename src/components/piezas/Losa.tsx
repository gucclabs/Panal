import type { ReactNode } from 'react';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';

/** Los tres fondos macizos de la web. El texto de dentro se aclara u oscurece solo. */
const FONDO = {
  miel: 'sobre-miel',
  negro: 'bloque-negro',
  carbon: 'bg-cream',
} as const;

export type FondoDeLosa = keyof typeof FONDO;

/**
 * Una cifra (o un dato) en su losa: un bloque de color entero, el número grande
 * y, en la esquina, el dibujo de lo que cuenta. La usan la portada, la ficha de
 * un agente, el panel y En vivo, para que una cifra se lea igual en todas.
 */
export default function Losa({
  fondo = 'carbon',
  pieza,
  anchoPieza = 96,
  anchoPiezaMovil,
  clasePieza,
  suelta = false,
  pie,
  className,
  children,
}: {
  fondo?: FondoDeLosa;
  pieza?: NombreDePieza;
  /** Lo que mide el dibujo, en píxeles. */
  anchoPieza?: number;
  /** Y en el teléfono, si allí es bastante más pequeño. */
  anchoPiezaMovil?: number;
  clasePieza?: string;
  /** El dibujo, encima de la losa y sin reservarle sitio. Quien la usa se
   * encarga de que ningún texto llegue hasta él. */
  suelta?: boolean;
  /** Lo que va abajo, al lado del dibujo: un botón o una flecha. */
  pie?: ReactNode;
  /** El aire de dentro se cambia con `[--p:…]`: el dibujo también lo usa. */
  className?: string;
  children: ReactNode;
}) {
  const dibujo = pieza && (
    <Pieza
      nombre={pieza}
      ancho={anchoPieza}
      anchoMovil={anchoPiezaMovil}
      className={cn('w-[4.75rem] rtl:-scale-x-100 md:w-24', suelta ? 'absolute -bottom-3 -end-2.5' : 'esquina-dibujo', clasePieza)}
    />
  );
  return (
    <div className={cn('esquina relative flex min-w-0 flex-col overflow-hidden rounded-[24px]', FONDO[fondo], className)}>
      {children}
      {pie ? (
        // Si no caben los dos en la misma línea, el dibujo baja a la siguiente.
        <div className="mt-auto flex flex-wrap items-end justify-end gap-x-3 pt-4">
          <div className="me-auto min-w-0 max-w-full">{pie}</div>
          {dibujo}
        </div>
      ) : (
        dibujo
      )}
    </div>
  );
}
