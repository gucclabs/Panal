import { cn } from '@/lib/utils';
import Pieza from '@/components/piezas/Pieza';
import type { NombreDePieza } from '@/components/piezas/Pieza';

/**
 * Lo que hay detrás de la cabecera de una página: el resplandor violeta y las
 * celdas del logo en línea, como la tarjeta del saldo de la app, y la pieza que
 * dice en qué página estás.
 *
 * En pantalla ancha la pieza va al lado del título. En el teléfono y en una
 * tableta de pie el título necesita todo el ancho, así que la pieza sube a una
 * franja propia, encima (las medidas, en `index.css`).
 *
 * Si debajo hay tarjetas en ese mismo lado, el texto de la cabecera lleva
 * `alto-de-la-pieza`: por poco que ocupe el título, no tapan el dibujo.
 */
export default function Ambiente({
  pieza,
  corazon = true,
}: {
  pieza?: NombreDePieza;
  /** La celda con el corazón de miel. Sin ella, donde una lista le quedaría encima. */
  corazon?: boolean;
}) {
  return (
    <div className={cn('ambiente', pieza && 'ambiente-con-pieza', pieza && corazon && 'ambiente-con-corazon')} aria-hidden>
      {pieza && <Pieza nombre={pieza} ancho={400} urgente className="ambiente-pieza" />}
    </div>
  );
}
