import type { ReactNode } from 'react';
import { Numero } from '@/components/piezas/Celda';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';

/** Un paso numerado con su dibujo: cómo decide cik, y cómo se atestigua o se reta. */
export default function Paso({ n, pieza, titulo, children }: { n: number; pieza: NombreDePieza; titulo?: string; children: ReactNode }) {
  return (
    <li className="tarjeta flex min-w-0 overflow-hidden sm:flex-col">
      <div className="flex w-24 shrink-0 items-center justify-center border-s-[5px] border-honey bg-lado py-4 sm:h-40 sm:w-full sm:border-s-0 sm:border-t-[5px]">
        <Pieza nombre={pieza} ancho={128} anchoMovil={72} className="w-[4.5rem] sm:w-32" />
      </div>
      <div className="flex min-w-0 flex-1 items-start gap-3 p-4 sm:p-5">
        <Numero n={n} />
        <div className="min-w-0 flex-1 pt-1">
          {titulo && <h3 className="titulo-ficha mb-1.5">{titulo}</h3>}
          <p className="texto-ficha text-ink-2">{children}</p>
        </div>
      </div>
    </li>
  );
}
