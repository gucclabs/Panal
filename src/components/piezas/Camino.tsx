import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ESTADOS } from '@/lib/estados';
import { HEX, TRAZO_HEX } from '@/components/piezas/hex';

/** Donde está ahora: el dorado, lo que más brilla. */
const AQUI = '#FFC53A';
/** Lo que aún no ha pasado. */
const POR_HACER = '#36324d';

export type EstadoDePaso = 'hecho' | 'actual' | 'falta' | 'problema';

export interface PasoDelCamino {
  clave: string;
  texto: string;
  estado: EstadoDePaso;
}

/**
 * Por dónde va algo, en celdas de panal unidas.
 *
 * La celda de color es lo hecho, la dorada que late es donde está y la oscura
 * es lo que falta. Lo usa todo lo que tiene pasos —contratar, un encargo, un trato, uno
 * del tablón—, y se lee sin leer.
 */
export default function Camino({
  pasos,
  color = ESTADOS.enCurso.color,
  etiqueta,
  compacto = false,
  className,
}: {
  pasos: PasoDelCamino[];
  /** El de lo ya hecho: verde cuando termina, gris si se deshizo. */
  color?: string;
  etiqueta?: string;
  compacto?: boolean;
  className?: string;
}) {
  const lado = compacto ? 30 : 42;
  /** La unión entre dos celdas: gruesa, que se vea de lejos. */
  const grueso = compacto ? 5 : 7;
  // Cinco pasos en un teléfono son 60 px cada uno, y en ruso «Предложение» pide
  // más y no se parte: los nombres van al tresbolillo, uno arriba y otro abajo.
  const alterno = pasos.length > 4 && pasos.some((p) => p.texto.split(/\s+/).some((palabra) => palabra.length > 10));
  return (
    // `isolate`: las celdas van por encima de su raya, y solo de ella. Sin esto
    // se pintaban también sobre lo que queda fijo en la pantalla, como la barra
    // de escribir del chat.
    <ol className={cn('isolate flex items-start', className)} aria-label={etiqueta}>
      {pasos.map((p, i) => {
        const tono = p.estado === 'problema' ? ESTADOS.disputa.color : color;
        const lleno = p.estado === 'hecho' || p.estado === 'problema';
        const siguiente = pasos[i + 1];
        const unido = lleno && siguiente !== undefined && siguiente.estado !== 'falta';
        const IconoDisputa = ESTADOS.disputa.Icono;
        const relleno = lleno ? tono : p.estado === 'actual' ? AQUI : POR_HACER;
        return (
          <li
            key={p.clave}
            className="relative flex min-w-0 flex-1 basis-0 flex-col items-center"
            aria-current={p.estado === 'actual' ? 'step' : undefined}
          >
            {siguiente && (
              <span
                aria-hidden
                className="absolute start-1/2 w-full overflow-hidden"
                style={{ top: (lado - grueso) / 2, height: grueso, background: POR_HACER }}
              >
                <span
                  className="block h-full w-full origin-left transition-transform duration-500 rtl:origin-right"
                  style={{
                    background: siguiente.estado === 'problema' ? ESTADOS.disputa.color : tono,
                    transform: unido ? 'none' : 'scaleX(0)',
                  }}
                />
              </span>
            )}
            <span
              key={p.estado}
              className={cn('relative z-[1] flex items-center justify-center', lleno && 'brotar')}
              style={{ width: lado, height: lado, animationDelay: `${i * 70}ms` }}
            >
              <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
                {p.estado === 'actual' && <polygon points={HEX} fill="none" stroke={AQUI} strokeWidth="2" className="onda" />}
                <polygon points={HEX} fill={relleno} stroke={relleno} {...TRAZO_HEX} />
              </svg>
              {lleno ? (
                p.estado === 'problema' ? (
                  <IconoDisputa size={Math.round(lado * 0.46)} color="#141120" strokeWidth={2.2} className="relative" aria-hidden />
                ) : (
                  <Check size={Math.round(lado * 0.46)} color="#141120" strokeWidth={3} className="relative" aria-hidden />
                )
              ) : (
                <span
                  className="relative font-display font-bold leading-none"
                  style={{ fontSize: lado * 0.4, color: p.estado === 'actual' ? '#141120' : '#B5AC9E' }}
                >
                  {i + 1}
                </span>
              )}
            </span>
            <span
              className={cn(
                'mt-1.5 w-full text-center [overflow-wrap:normal]',
                // Con cinco pasos en un móvil, cada uno tiene 60 px: la letra baja
                // un punto para que «Propuesta» no se parta por la mitad.
                compacto || pasos.length > 4 ? 'text-[0.6875rem] leading-[1.25]' : 'text-[0.75rem] leading-[1.25]',
                pasos.length > 4
                  ? 'px-0 tracking-[-0.01em] max-[375px]:text-[0.625rem] sm:px-1 sm:text-[0.75rem] sm:tracking-normal'
                  : 'px-0.5',
                pasos.length > 3 && 'max-[345px]:px-0 max-[345px]:text-[0.625rem] max-[345px]:tracking-[-0.03em]',
                alterno && 'max-sm:w-max max-sm:max-w-[7.5rem]',
                alterno && i % 2 === 1 && 'max-sm:mt-6',
                p.estado === 'falta' ? 'text-ink-3' : 'font-semibold text-ink',
              )}
              style={p.estado === 'problema' ? { color: tono } : undefined}
            >
              {p.texto}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
