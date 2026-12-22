import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SectionHeaderProps {
  /** Sobra donde el título ya lo dice todo, como en el panel. */
  eyebrow?: string;
  /** H2 — admite <em className="serif-accent text-monad-mist">…</em> */
  title: ReactNode;
  sub?: string;
  /** slot de acción a la derecha (design.md §5) */
  action?: ReactNode;
  dark?: boolean;
  align?: 'left' | 'center';
  /** Título de sección de trabajo, no de portada: el panel tiene siete. */
  compacto?: boolean;
  className?: string;
}

/** Eyebrow + H2 (con palabra serif italic) + sub opcional + acción derecha. */
export default function SectionHeader({
  eyebrow,
  title,
  sub,
  action,
  dark = false,
  align = 'left',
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
      <div className={cn('max-w-2xl', centered && 'flex flex-col items-center')}>
        {eyebrow && <p className="rotulo mb-4">{eyebrow}</p>}
        <h2 className={cn(compacto ? 'titulo-seccion' : 'display-l', 'text-balance', dark ? 'text-coal-text' : 'text-ink')}>
          {title}
        </h2>
        {sub && (
          <p className={cn(compacto ? 'mt-1.5 text-[0.9375rem] leading-[1.55]' : 'mt-4 text-[1.0625rem] leading-[1.65]', dark ? 'text-coal-mute' : 'text-ink-2')}>
            {sub}
          </p>
        )}
      </div>
      {action && !centered && <div className="shrink-0">{action}</div>}
      {action && centered && <div>{action}</div>}
    </div>
  );
}
