import { useTranslation } from 'react-i18next';
import { PESTANAS, type Pestana } from '@/components/campana/pestanas';
import { cn } from '@/lib/utils';

/** Las tres pestañas de lo nuevo: en el panel de la campana y en su página. */
export default function BarraDePestanas({
  puesta,
  poner,
  nuevos,
  idDeCuerpo,
  className,
}: {
  puesta: Pestana;
  poner: (p: Pestana) => void;
  nuevos: number;
  /** El id del bloque que cambia, para los lectores de pantalla. */
  idDeCuerpo: string;
  className?: string;
}) {
  const { t } = useTranslation();
  const mover = (e: React.KeyboardEvent, i: number) => {
    const paso = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!paso) return;
    e.preventDefault();
    const alReves = document.documentElement.dir === 'rtl' ? -1 : 1;
    const j = (i + paso * alReves + PESTANAS.length) % PESTANAS.length;
    poner(PESTANAS[j]);
    (e.currentTarget.parentElement?.children[j] as HTMLElement | undefined)?.focus();
  };
  return (
    <div role="tablist" aria-label={t('campana.metaTitle')} className={cn('pestanas-de-campana', className)}>
      {PESTANAS.map((p, i) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={puesta === p}
          aria-controls={idDeCuerpo}
          tabIndex={puesta === p ? 0 : -1}
          onClick={() => poner(p)}
          onKeyDown={(e) => mover(e, i)}
          className={cn('pestana-de-campana', puesta === p && 'opcion-puesta')}
        >
          {t(`campana.${p}`)}
          {p === 'avisos' && nuevos > 0 && <span className={cn('cuenta-de-avisos', puesta === p && 'cuenta-clara')}>{nuevos > 9 ? '9+' : nuevos}</span>}
        </button>
      ))}
    </div>
  );
}
