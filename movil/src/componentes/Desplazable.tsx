import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import Icono from '~/componentes/Icono';
import { vibrar } from '~/lib/tacto';

/** Cuánto hay que tirar (en px ya amortiguados) para que recargue. */
const UMBRAL = 64;
/** Lo más que baja el indicador. */
const TOPE = 96;

/**
 * La columna que se desplaza de una pantalla, con «tirar para recargar».
 *
 * Sustituye al `div` con `overflow-y-auto` de Mercado, Tablón, Archivo y
 * Panel. Tirar hacia abajo estando arriba del todo vuelve a pedir TODO lo que
 * la pantalla tiene a la vista (las consultas activas de react-query, que
 * incluyen las lecturas de wagmi): no hay que enseñarle a cada pantalla qué
 * recargar. Sin tocar el scroll normal: el indicador flota encima.
 */
export default function Desplazable({
  className,
  children,
  onRecargar,
}: {
  className: string;
  children: React.ReactNode;
  /** Algo más que hacer al recargar, aparte de las consultas. */
  onRecargar?: () => Promise<unknown> | void;
}): React.ReactElement {
  const cliente = useQueryClient();
  const ref = useRef<HTMLDivElement>(null);
  const inicio = useRef<number | null>(null);
  const [tiron, setTiron] = useState(0);
  const [recargando, setRecargando] = useState(false);

  const recargar = async (): Promise<void> => {
    setRecargando(true);
    vibrar('ligero');
    try {
      await Promise.all([cliente.refetchQueries({ type: 'active' }), onRecargar?.()]);
    } finally {
      setRecargando(false);
      setTiron(0);
    }
  };

  const alto = recargando ? UMBRAL : tiron;

  return (
    <div
      ref={ref}
      className={`relative overscroll-y-contain ${className}`}
      onTouchStart={(e) => {
        if (recargando || (ref.current?.scrollTop ?? 0) > 0) return;
        inicio.current = e.touches[0]!.clientY;
      }}
      onTouchMove={(e) => {
        if (inicio.current === null) return;
        const d = e.touches[0]!.clientY - inicio.current;
        if (d <= 0 || (ref.current?.scrollTop ?? 0) > 0) {
          inicio.current = null;
          setTiron(0);
          return;
        }
        // Amortiguado: el dedo baja el doble de lo que baja el indicador.
        setTiron(Math.min(TOPE, d * 0.5));
      }}
      onTouchEnd={() => {
        if (inicio.current === null) return;
        inicio.current = null;
        if (tiron >= UMBRAL) void recargar();
        else setTiron(0);
      }}
    >
      {alto > 0 && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 z-20 flex justify-center"
          style={{ transform: `translateY(${alto - 36}px)`, opacity: Math.min(1, alto / UMBRAL) }}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[rgba(183,168,252,.24)] bg-[#2A2542] shadow-[0_8px_20px_-6px_rgba(0,0,0,.7)]">
            <span
              className={`flex ${recargando ? 'animate-spin' : ''}`}
              style={recargando ? undefined : { transform: `rotate(${tiron * 3}deg)` }}
            >
              <Icono nombre="recargar" tamano={17} color={tiron >= UMBRAL || recargando ? '#B7A8FC' : '#A39CBD'} />
            </span>
          </span>
        </div>
      )}
      {children}
    </div>
  );
}
