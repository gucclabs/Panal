import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * Lo que ocupa cada cifra, del 0 al 9, en la letra de los títulos: en altos de
 * letra y un punto por encima, porque hay pantallas que redondean cada una al
 * píxel de arriba.
 */
const ANCHOS = [0.68, 0.5, 0.62, 0.64, 0.67, 0.63, 0.65, 0.58, 0.63, 0.65];

/** Los altos de letra que pide un número escrito. Tira a más: ha de caber seguro. */
function altosDeLetra(texto: string): number {
  let altos = 0;
  for (const letra of texto) {
    if (letra >= '0' && letra <= '9') altos += ANCHOS[Number(letra)];
    else if (/[\s.,:'’٬٫]/.test(letra)) altos += 0.32;
    else if (/[A-Za-z%—]/.test(letra)) altos += 0.9;
    // Las cifras de otros alfabetos y los signos: «৪», «$», «<».
    else altos += 0.66;
  }
  return Math.max(altos, 0.68);
}

/**
 * Un número en miel que siempre se lee entero, con su unidad en blanco al lado.
 *
 * A un «0,00000975» que se saliera de su tarjeta no se le vería el 5, y sería
 * otra cantidad. Por eso, si no cabe en su hueco, baja de tamaño; y sigue
 * ocupando el mismo alto, para que lo de debajo quede a la altura de las cifras
 * de al lado.
 *
 * El tamaño se cambia con `[--talla:…]`, no con `text-…`.
 */
export default function Cifra({
  children,
  mide,
  encoge = 1,
  unidad,
  className,
  claseNumero,
}: {
  children: string;
  /** El número con el que se mide, si el que se ve va contando hasta él. */
  mide?: string;
  /** Más pequeña de entrada, aunque quepa. */
  encoge?: number;
  /** «MON», «$PANAL», «%». Si no cabe al lado, baja entera a la línea siguiente. */
  unidad?: ReactNode;
  className?: string;
  claseNumero?: string;
}) {
  return (
    <span className={cn('hueco-de-cifra', className)}>
      <span
        className={cn('stat-number cifra', claseNumero)}
        style={{ '--letras': altosDeLetra(mide ?? children).toFixed(2), '--encoge': encoge } as CSSProperties}
      >
        {children}
      </span>
      {unidad && (
        // En árabe y urdu, sin el `dir`, el «$» de $PANAL saltaba al otro lado.
        // La estrella de una nota no es una unidad: va en miel, como todas.
        <span dir="ltr" className={cn('unidad', typeof unidad === 'string' && unidad.trim() === '★' && '!text-honey')}>
          {unidad}
        </span>
      )}
    </span>
  );
}
