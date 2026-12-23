import { cn } from '@/lib/utils';

/**
 * El título de una lista y cuántos hay: «Abiertos» y el número en su pastilla,
 * como en las pestañas del panel.
 *
 * Las traducciones traen el número entre paréntesis («Abiertos (3)»,
 * «开放中（3）») y, con la letra de los títulos, los paréntesis se pegaban a la
 * cifra. Se separa aquí y no en los diez idiomas: si una traducción viniera
 * escrita de otra forma, sale el texto tal cual.
 */
export default function TituloConCuenta({ children, className }: { children: string; className?: string }) {
  const partes = /^(.+?)\s*[（(]\s*(\d+)\s*[)）]$/.exec(children);
  return (
    <h2 className={cn('titulo-seccion text-honey', partes && 'flex items-center gap-2.5', className)}>
      {partes ? (
        <>
          {partes[1]}
          <span className="rounded-full bg-honey-soft px-2 py-1 font-sans text-[0.8125rem] font-semibold leading-none tabular-nums tracking-normal text-honey">
            {partes[2]}
          </span>
        </>
      ) : (
        children
      )}
    </h2>
  );
}
