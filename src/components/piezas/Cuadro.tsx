import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';

/** El violeta de cada cuadro. Las clases van escritas enteras: una montada con
 *  `cuadro-${tono}` no la ve Tailwind, y los cuatro salían iguales. */
const TONO = {
  monad: 'cuadro-monad',
  lila: 'cuadro-lila',
  uva: 'cuadro-uva',
  fucsia: 'cuadro-fucsia',
} as const;
export type TonoDeCuadro = keyof typeof TONO;

/**
 * Una cifra en grande, en un cuadro como la tarjeta del saldo de la app: el de
 * los datos que mandan en su página (En vivo, cik). Cuatro juntos, cada uno con
 * su violeta. Las demás cifras van en `Losa`.
 *
 * Arriba, qué se cuenta y su dibujo; en medio, el número (`Cifra`); y debajo,
 * lo que lo explica: su historia, quiénes son, cómo se reparte. Eso de abajo es
 * siempre un dato de verdad, nunca un adorno que lo parezca.
 */
export default function Cuadro({
  tono,
  pieza,
  nombre,
  abajo,
  como: Caja = 'div',
  children,
}: {
  tono: TonoDeCuadro;
  pieza: NombreDePieza;
  nombre: ReactNode;
  abajo?: ReactNode;
  como?: 'div' | 'li';
  children: ReactNode;
}) {
  return (
    <Caja className={cn('cuadro', TONO[tono])}>
      <div className="flex flex-1 flex-wrap items-start justify-end gap-x-2 gap-y-1">
        <span className="cuadro-nombre me-auto min-w-min flex-[1_1_4rem]">{nombre}</span>
        <Pieza nombre={pieza} ancho={132} anchoMovil={76} urgente className="cuadro-pieza rtl:-scale-x-100" />
      </div>
      <div className="mt-2">{children}</div>
      {abajo && <div className="cuadro-abajo">{abajo}</div>}
    </Caja>
  );
}

/**
 * Los últimos días, uno por barra, con el dato de cada uno al pasar por encima.
 * Una sola serie y de un solo color; un día sin nada deja su marca en el suelo.
 */
export function Dias({ dias, resumen }: { dias: { dia: string; valor: number; dato: string }[]; resumen: string }) {
  const mayor = Math.max(...dias.map((d) => d.valor), 0);
  return (
    <>
      <div className="flex h-9 items-end md:h-11" role="img" aria-label={resumen}>
        {dias.map((d) => (
          <span key={d.dia} title={`${d.dia}: ${d.dato}`} className="flex h-full min-w-0 flex-1 items-end px-px">
            <span
              className={cn('w-full rounded-t-[3px]', d.valor > 0 ? 'cuadro-barra' : 'cuadro-barra-vacia')}
              style={{ height: d.valor > 0 && mayor > 0 ? `${Math.max((d.valor / mayor) * 100, 9)}%` : '3px' }}
            />
          </span>
        ))}
      </div>
      <p className="mt-2">{resumen}</p>
    </>
  );
}
