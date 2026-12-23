import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SectionHeaderProps {
  /** Sobra donde el título ya lo dice todo, como en el panel. */
  eyebrow?: string;
  title: ReactNode;
  sub?: string;
  /** slot de acción a la derecha (design.md §5) */
  action?: ReactNode;
  align?: 'left' | 'center';
  /** El título a lo ancho: la letra de la portada es grande y no cabe en 42rem. */
  ancho?: boolean;
  /** Título de sección de trabajo, no de portada: el panel tiene siete. */
  compacto?: boolean;
  className?: string;
}

/** Rótulo, título en dorado, su bajada en blanco y, a la derecha, un enlace. */
export default function SectionHeader({
  eyebrow,
  title,
  sub,
  action,
  align = 'left',
  ancho = false,
  compacto = false,
  className,
}: SectionHeaderProps) {
  const centered = align === 'center';
  return (
    <div
      className={cn(
        'flex gap-6',
        centered ? 'flex-col items-center text-center' : 'flex-col md:flex-row md:items-end md:justify-between',
        className,
      )}
    >
      <div className={cn(ancho || centered ? 'max-w-4xl' : 'max-w-3xl', centered && 'flex flex-col items-center')}>
        {eyebrow && <p className="rotulo mb-5">{eyebrow}</p>}
        <h2 className={cn(compacto ? 'titulo-seccion' : 'display-l', 'text-balance')}>{title}</h2>
        {sub && (
          <p className={compacto ? 'mt-1 text-[0.9375rem] leading-[1.55] text-ink' : 'bajada mt-4 max-w-2xl'}>{sub}</p>
        )}
      </div>
      {action && !centered && <div className="shrink-0">{action}</div>}
      {action && centered && <div>{action}</div>}
    </div>
  );
}
