import type { ReactNode } from 'react';

/**
 * Elegir una entre dos, tres o cuatro: las partes de un panel, la red, el
 * periodo de una gráfica.
 *
 * La ficha violeta se DESLIZA hasta la elegida en vez de saltar: es lo que hace
 * que se note que son partes de lo mismo y no botones sueltos.
 */
export default function Segmentos<V extends string | number>({
  opciones,
  valor,
  onElegir,
  etiqueta,
  rol = 'radio',
  disabled = false,
  className = '',
}: {
  opciones: { valor: V; texto: ReactNode; insignia?: ReactNode }[];
  valor: V;
  onElegir: (v: V) => void;
  etiqueta?: string;
  /** `tab` si cambia lo que se ve; `radio` si es una respuesta. */
  rol?: 'tab' | 'radio';
  disabled?: boolean;
  className?: string;
}): React.ReactElement {
  const i = Math.max(0, opciones.findIndex((o) => o.valor === valor));
  return (
    <div
      role={rol === 'tab' ? 'tablist' : 'radiogroup'}
      aria-label={etiqueta}
      className={`relative flex shrink-0 rounded-full bg-black/25 p-1 shadow-[inset_0_0_0_1px_rgba(183,168,252,.1)] ${className}`}
    >
      <span aria-hidden className="absolute inset-1">
        <span
          className="block h-full rounded-full bg-gradient-to-br from-[#8F7BFB] to-[#6A4FF0] shadow-[0_8px_20px_-10px_rgba(131,110,249,.9)] transition-transform duration-300 ease-out"
          style={{ width: `${100 / opciones.length}%`, transform: `translateX(${i * 100}%)` }}
        />
      </span>
      {opciones.map((o) => {
        const puesta = o.valor === valor;
        return (
          <button
            key={String(o.valor)}
            type="button"
            role={rol}
            {...(rol === 'tab' ? { 'aria-selected': puesta } : { 'aria-checked': puesta })}
            disabled={disabled}
            onClick={() => onElegir(o.valor)}
            className={`tocable relative flex min-w-0 flex-1 basis-0 items-center justify-center gap-1 rounded-full px-1 py-2.5 text-[clamp(11.5px,3.35vw,13px)] font-semibold transition-colors duration-200 disabled:opacity-50 ${
              puesta ? 'text-white' : 'text-ink-2'
            }`}
          >
            <span className="min-w-0 truncate">{o.texto}</span>
            {o.insignia}
          </button>
        );
      })}
    </div>
  );
}
