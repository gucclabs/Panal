import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Es lo único que hay en la página: su frase es el título (`h1`). */
  pagina?: boolean;
  className?: string;
}

/** Tres celdas vacías + mensaje + CTA (design.md §5 EmptyState). */
export default function EmptyState({ title, description, actionLabel, onAction, pagina = false, className }: EmptyStateProps) {
  const Titulo = pagina ? 'h1' : 'p';
  return (
    <div className={cn('tarjeta-hueco flex flex-col items-center gap-5 px-6 py-14 text-center', className)}>
      {/* Tres celdas vacías del panal: aquí todavía no hay nada guardado. */}
      <svg width="104" height="92" viewBox="0 0 104 92" fill="none" aria-hidden>
        {[
          [32, 26],
          [72, 26],
          [52, 61],
        ].map(([x, y], i) => (
          <polygon
            key={i}
            points={`${x},${y - 22} ${x + 19},${y - 11} ${x + 19},${y + 11} ${x},${y + 22} ${x - 19},${y + 11} ${x - 19},${y - 11}`}
            stroke={i === 2 ? '#8F7BFF' : '#3D3558'}
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeDasharray={i === 2 ? undefined : '4 5'}
            fill={i === 2 ? 'rgba(131,110,249,.14)' : 'none'}
          />
        ))}
      </svg>
      <div className="flex flex-col items-center gap-2">
        <Titulo className="titulo-seccion text-balance">{title}</Titulo>
        {description && <p className="max-w-md text-[0.9375rem] leading-relaxed text-ink-2">{description}</p>}
      </div>
      {actionLabel && (
        <button
          type="button"
          onClick={onAction}
          className="btn btn-linea"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
