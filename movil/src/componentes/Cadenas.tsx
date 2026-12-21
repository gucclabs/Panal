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
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-[3px] text-[11px] font-semibold ${
        base ? 'bg-[#0052FF]/20 text-[#8DB0FF]' : 'bg-monad/20 text-monad-mist'
      }`}
    >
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
