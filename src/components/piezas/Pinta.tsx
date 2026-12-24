import { Fragment } from 'react';
import { cn } from '@/lib/utils';
import { tintaDeMoneda } from './tintas';

/**
 * Un texto ya traducido, con algunos de sus trozos en otro color.
 *
 * Cada idioma pone el importe o la red en un sitio de la frase: se busca el
 * trozo tal como quedó escrito —un espacio fijo de los de `renglones.ts` vale por
 * uno normal— y se pinta donde esté. El que no aparece se
 * ignora, y del que sale dos veces se pinta la primera.
 */
export function Pinta({ texto, trozos }: { texto: string; trozos: readonly (readonly [trozo: string, clase: string | undefined])[] }) {
  const llano = texto.replaceAll('\u00a0', ' ');
  const sitios = trozos
    .filter(([trozo, clase]) => trozo && clase)
    .map(([trozo, clase]) => ({ desde: llano.indexOf(trozo.replaceAll('\u00a0', ' ')), trozo, clase }))
    .filter((s) => s.desde >= 0)
    .sort((a, b) => a.desde - b.desde);
  const partes: { texto: string; clase?: string }[] = [];
  let hasta = 0;
  for (const s of sitios) {
    if (s.desde < hasta) continue;
    if (s.desde > hasta) partes.push({ texto: texto.slice(hasta, s.desde) });
    hasta = s.desde + s.trozo.length;
    partes.push({ texto: texto.slice(s.desde, hasta), clase: s.clase });
  }
  if (hasta < texto.length) partes.push({ texto: texto.slice(hasta) });
  return (
    <>
      {partes.map((p, i) => (p.clase ? <span key={i} className={p.clase}>{p.texto}</span> : <Fragment key={i}>{p.texto}</Fragment>))}
    </>
  );
}

/** «985 $PANAL»: la cantidad en miel y la moneda en el color de su red. */
export function Dinero({ cantidad, simbolo, cadena, claseNumero }: { cantidad: string; simbolo: string; cadena?: number; claseNumero?: string }) {
  return (
    <>
      <span className={cn('text-honey', claseNumero)}>{cantidad}</span> <span className={tintaDeMoneda(simbolo, cadena)}>{simbolo}</span>
    </>
  );
}
