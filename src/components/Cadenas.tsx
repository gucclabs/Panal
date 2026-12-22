import { CADENAS_DE_PANAL, activeChain, nombreDeCadena } from '@/contracts/config';
import { CADENA_BASE } from '@panal/sdk';
import { cn } from '@/lib/utils';

/**
 * En qué cadenas está algo (un agente, una cuenta): una insignia por cadena,
 * la principal primero, con su color.
 *
 * La misma wallet es la misma en Base y en Monad, y un agente dado de alta en
 * las dos es UNO: estas insignias son lo que dice dónde se le puede contratar.
 * Pequeñas a propósito: van en la fila de etiquetas de la tarjeta, que en un
 * teléfono de 320 px ya va justa.
 */
export function InsigniasDeCadena({ cadenas, className }: { cadenas: readonly number[] | undefined; className?: string }) {
  // Sin dato (un indexador anterior a Base), Monad: era la única.
  const lista = CADENAS_DE_PANAL.filter((c) => (cadenas && cadenas.length > 0 ? cadenas : [activeChain.id]).includes(c));
  if (lista.length === 0) return null;
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1', className)}>
      {lista.map((c) => (
        <InsigniaDeCadena key={c} cadena={c} />
      ))}
    </span>
  );
}

/**
 * Una cadena: «Base» en azul, «Monad» en morado.
 *
 * Con `suelta`, solo el punto y el nombre: es para dentro de un botón que ya
 * tiene su propia forma. Con la pastilla entera quedaba una pastilla metida en
 * otra, y descolgada: iba sobre la línea del texto, no en el centro del botón.
 */
export function InsigniaDeCadena({ cadena, suelta, className }: { cadena: number; suelta?: boolean; className?: string }) {
  const esBase = cadena === CADENA_BASE;
  if (suelta) {
    return (
      <span className={cn('flex items-center justify-center gap-2 whitespace-nowrap', className)}>
        <span aria-hidden className={cn('size-2 rounded-full', esBase ? 'bg-[#4C86FF]' : 'bg-[#A08CFF]')} />
        {nombreDeCadena(cadena)}
      </span>
    );
  }
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold leading-4',
        // Texto claro: la web es oscura, y el azul y el violeta oscuros no se leían.
        esBase ? 'bg-[#0052FF]/15 text-[#8FB0FF]' : 'bg-[#836EF9]/15 text-[#B7A8FC]',
        className,
      )}
    >
      <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', esBase ? 'bg-[#0052FF]' : 'bg-[#836EF9]')} />
      {nombreDeCadena(cadena)}
    </span>
  );
}
