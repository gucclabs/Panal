import type { ReactNode } from 'react';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';

/**
 * Un cartel: un bloque entero con una frase grande en dorado, sus botones y su
 * dibujo, sobre las celdas del panal. Con él se cierran las páginas y se pide la
 * wallet: una sola cosa que hacer, imposible de pasar por alto.
 */
export default function Cartel({
  pieza,
  titulo,
  texto,
  nota,
  portada = false,
  className,
  children,
}: {
  pieza: NombreDePieza;
  titulo: ReactNode;
  texto?: ReactNode;
  /** La letra pequeña de debajo de los botones. */
  nota?: ReactNode;
  /** Es lo primero de la página: su título es el `h1` y el dibujo no espera. */
  portada?: boolean;
  className?: string;
  /** Los botones. */
  children?: ReactNode;
}) {
  const Titulo = portada ? 'h1' : 'h2';
  return (
    <section
      className={cn(
        'tarjeta celdas-en-la-esquina flex flex-col gap-6 !rounded-[28px] p-6 sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,34%)] sm:items-center sm:p-8 md:min-h-[25rem] md:p-12 lg:gap-12 lg:px-16',
        className,
      )}
    >
      <div className="min-w-0">
        <Titulo className="display-l max-w-[15ch] max-[379px]:text-[1.875rem] sm:max-md:text-[2.125rem]">{titulo}</Titulo>
        {texto && <p className="bajada mt-4 max-w-md">{texto}</p>}
        {children && <div className="mt-7 flex flex-wrap gap-3 md:mt-8">{children}</div>}
        {nota && <p className="mt-5 max-w-md text-[0.8125rem] leading-relaxed text-ink-2">{nota}</p>}
      </div>
      {/* Entero: en el teléfono debajo del texto y, desde tableta, a su lado. */}
      <Pieza
        nombre={pieza}
        ancho={360}
        urgente={portada}
        className="w-44 max-w-full self-end sm:w-full sm:max-w-[22rem] sm:justify-self-center"
      />
    </section>
  );
}
