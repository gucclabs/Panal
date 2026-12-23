import { cn } from '@/lib/utils';
import Pieza from '@/components/piezas/Pieza';
import type { NombreDePieza } from '@/components/piezas/Pieza';

/**
 * Lo que hay detrás de la cabecera de una página: celdas macizas, tono sobre
 * tono, y la pieza que dice en qué página estás.
 *
 * En pantalla ancha la pieza va al lado del título. En el teléfono y en una
 * tableta de pie el título necesita todo el ancho, así que la pieza sube a una
 * franja propia, encima (las medidas, en `index.css`).
 *
 * `columna`: debajo hay una columna de tarjetas en ese mismo lado. El dibujo se
 * queda en la medida de la cabecera, para que ninguna lo tape; la cabecera lleva
 * `alto-de-la-pieza`, por si el título ocupa poco.
 */
export default function Ambiente({ pieza, columna = false }: { pieza?: NombreDePieza; columna?: boolean }) {
  return (
    <div className={cn('ambiente', pieza && 'ambiente-con-pieza', columna && 'cabecera-con-columna')} aria-hidden>
      {pieza && <Pieza nombre={pieza} ancho={400} urgente className="ambiente-pieza" />}
    </div>
  );
}
