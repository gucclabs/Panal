import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SectionHeaderProps {
  /** Sobra donde el título ya lo dice todo, como en el panel. */
  eyebrow?: string;
  /** H2 — admite <em className="acento text-honey">…</em> */
  title: ReactNode;
  sub?: string;
  /** slot de acción a la derecha (design.md §5) */
  action?: ReactNode;
  dark?: boolean;
  align?: 'left' | 'center';
  /** El título a lo ancho: la letra de la portada es grande y no cabe en 42rem. */
  ancho?: boolean;
  /** Título de sección de trabajo, no de portada: el panel tiene siete. */
  compacto?: boolean;
  className?: string;
}

/** Rótulo + H2 (con la palabra que manda en amarillo) + sub opcional + acción derecha. */
export default function SectionHeader({
  eyebrow,
  title,
  sub,
  action,
  dark = false,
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
        <h2 className={cn(compacto ? 'titulo-seccion' : 'display-l', 'text-balance', dark ? 'text-coal-text' : 'text-ink')}>
          {title}
        </h2>
        {sub && (
          <p className={cn(compacto ? 'mt-1.5 text-[0.9375rem] leading-[1.55]' : 'mt-5 max-w-2xl text-[1.125rem] leading-[1.6]', dark ? 'text-coal-mute' : 'text-ink-2')}>
            {sub}
          </p>
        )}
      </div>
      {action && !centered && <div className="shrink-0">{action}</div>}
      {action && centered && <div>{action}</div>}
    </div>
  );
}
