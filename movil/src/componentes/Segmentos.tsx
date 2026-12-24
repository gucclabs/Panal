import type { ReactNode } from 'react';

/**
 * Elegir una entre dos, tres o cuatro: las partes de un panel, la red, el
 * periodo de una gráfica.
 *
 * La ficha de miel se DESLIZA hasta la elegida en vez de saltar: es lo que hace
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
      className={`relative flex shrink-0 rounded-full bg-[#0F0C1B] p-1 shadow-[inset_0_0_0_1px_rgba(183,168,252,.2)] ${className}`}
    >
      <span aria-hidden className="absolute inset-1">
        <span
          className="puesta block h-full rounded-full transition-transform duration-300 ease-out"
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
            className={`tocable relative flex min-w-0 flex-1 basis-0 items-center justify-center gap-[3px] rounded-full px-0.5 py-2.5 text-[clamp(11px,3.35vw,13px)] font-semibold transition-colors duration-200 disabled:opacity-50 ${
              puesta ? 'font-bold text-white' : 'text-ink-2'
            }`}
            style={puesta ? { textShadow: '0 1px 2px rgba(74,41,0,.62)' } : undefined}
          >
            <span className="min-w-0 truncate">{o.texto}</span>
            {o.insignia}
          </button>
        );
      })}
    </div>
  );
}
