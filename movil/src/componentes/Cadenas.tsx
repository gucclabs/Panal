/**
 * En qué redes está un agente: «Base» y «Monad», cada una con su color.
 *
 * Va en la tarjeta del mercado y en la ficha. Sin `cadenas` (un indexador
 * antiguo, o la lectura directa del registro de Monad) es Monad, que es
 * donde estaba todo antes de Base.
 */
import { CADENA_BASE } from '@panal/sdk';
import { activeChain, nombreDeCadena } from '@/contracts/config';

export function InsigniaDeCadena({ cadena }: { cadena: number }): React.ReactElement {
  const base = cadena === CADENA_BASE;
  return (
    <span className={`chip ${base ? 'chip-base' : 'chip-monad'}`}>
      {/* Una celda para Monad y un punto para Base: también se distinguen sin el color. */}
      <svg viewBox="0 0 10 10" width="8" height="8" aria-hidden>
        {base ? <circle cx="5" cy="5" r="4" fill="currentColor" /> : <path d="M9.500 5 7.250 8.900h-4.500L.5 5l2.250-3.900h4.500z" fill="currentColor" />}
      </svg>
      {nombreDeCadena(cadena)}
    </span>
  );
}

export function InsigniasDeCadena({ cadenas }: { cadenas?: readonly number[] }): React.ReactElement {
  const lista = cadenas && cadenas.length > 0 ? cadenas : [activeChain.id];
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {lista.map((c) => (
        <InsigniaDeCadena key={c} cadena={c} />
      ))}
    </span>
  );
}
