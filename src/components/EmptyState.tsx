import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Es lo único que hay en la página: su frase es el título (`h1`). */
  pagina?: boolean;
  /** Qué dibujo lleva; sin decirlo, las celdas vacías. */
  pieza?: NombreDePieza;
  className?: string;
}

/** Aquí todavía no hay nada: el dibujo de lo que habrá, la frase y, si toca, el botón. */
export default function EmptyState({ title, description, actionLabel, onAction, pagina = false, pieza = 'vacio', className }: EmptyStateProps) {
  const Titulo = pagina ? 'h1' : 'p';
  return (
    <div className={cn('tarjeta flex flex-col items-center gap-4 px-6 py-12 text-center', className)}>
      <Pieza nombre={pieza} ancho={168} className="w-32 sm:w-40" />
      <div className="flex flex-col items-center gap-2">
        <Titulo className="titulo-seccion text-balance">{title}</Titulo>
        {description && <p className="max-w-md text-[0.9375rem] leading-relaxed text-ink-2">{description}</p>}
      </div>
      {actionLabel && (
        <button
          type="button"
          onClick={onAction}
          className="btn btn-miel mt-1"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
