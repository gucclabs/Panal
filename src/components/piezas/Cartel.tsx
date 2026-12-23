import type { ReactNode } from 'react';
import type { FondoDeLosa } from '@/components/piezas/Losa';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';

const FONDO: Record<FondoDeLosa, string> = { miel: 'sobre-miel', negro: 'bloque-negro', carbon: 'bg-cream' };

/**
 * Un cartel: un bloque entero de color con una frase grande, sus botones y su
 * dibujo. Con él se cierran las páginas y se pide la wallet: una sola cosa que
 * hacer, imposible de pasar por alto.
 */
export default function Cartel({
  pieza,
  titulo,
  texto,
  nota,
  fondo = 'miel',
  portada = false,
  className,
  children,
}: {
  pieza: NombreDePieza;
  titulo: ReactNode;
  texto?: ReactNode;
  /** La letra pequeña de debajo de los botones. */
  nota?: ReactNode;
  fondo?: FondoDeLosa;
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
        'relative flex min-h-[27rem] flex-col overflow-hidden rounded-[28px] p-7 pb-40 max-[380px]:px-6 sm:pb-7 md:min-h-[25rem] md:justify-center md:p-14',
        FONDO[fondo],
        className,
      )}
    >
      <div className="relative z-[1] sm:max-w-[60%]">
        <Titulo className="display-l max-w-[15ch] max-[359px]:text-[1.9rem]">{titulo}</Titulo>
        {texto && <p className="mt-4 max-w-md text-[1.0625rem] font-medium leading-[1.5] text-ink md:text-[1.1875rem]">{texto}</p>}
        {children && <div className="mt-8 flex flex-wrap gap-3">{children}</div>}
        {nota && <p className="mt-5 max-w-md text-[0.8125rem] leading-relaxed text-ink-2">{nota}</p>}
      </div>
      <Pieza
        nombre={pieza}
        ancho={400}
        urgente={portada}
        // Desde tableta mide según el cartel, para no llegar al texto.
        className="absolute -bottom-8 -end-6 w-44 sm:bottom-1/2 sm:end-3 sm:w-[34%] sm:translate-y-1/2 lg:end-16 lg:w-[34%] lg:max-w-[22rem]"
      />
    </section>
  );
}
