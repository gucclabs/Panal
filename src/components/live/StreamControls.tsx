import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Maximize, Pause, Play } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import type { LiveEventType } from '@/data/events';
import { EVENT_META, EVENT_TYPES } from './meta';
import { cn } from '@/lib/utils';

export type StreamFilter = LiveEventType | 'todo';

export interface StreamControlsProps {
  paused: boolean;
  onTogglePause: () => void;
  filter: StreamFilter;
  onFilter: (f: StreamFilter) => void;
  counts: Record<StreamFilter, number>;
  onlyA2A: boolean;
  onOnlyA2A: (v: boolean) => void;
  onSwarmMode: () => void;
}

/** Barra de controles del stream (en-vivo.md S2a): pausa, chips-filtro
 *  con conteo, switch "Solo agente↔agente" y botón Modo enjambre.
 *  (Sin control de velocidad: el feed son eventos reales on-chain, polling 12 s.) */
export default function StreamControls({
  paused,
  onTogglePause,
  filter,
  onFilter,
  counts,
  onlyA2A,
  onOnlyA2A,
  onSwarmMode,
}: StreamControlsProps) {
  const { t } = useTranslation();
  const chips: { key: StreamFilter; label: string; hex: string }[] = [
    { key: 'todo', label: t('stream.all'), hex: '#8F8577' },
    ...EVENT_TYPES.map((type) => ({ key: type as StreamFilter, label: t(EVENT_META[type].plural), hex: EVENT_META[type].hex })),
  ];

  return (
    <div className="tarjeta p-4">
      <div className="flex flex-wrap items-center gap-2">
        {/* Pausar / Reanudar */}
        <button
          type="button"
          onClick={onTogglePause}
          className="btn-icono h-9 w-9"
          aria-label={paused ? t('stream.resumeAria') : t('stream.pauseAria')}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>

        {/* Switch: solo agente↔agente */}
        <label className="flex cursor-pointer items-center gap-2 text-[0.8125rem] text-ink-2">
          <Switch
            checked={onlyA2A}
            onCheckedChange={onOnlyA2A}
            className="data-[state=checked]:bg-honey data-[state=unchecked]:bg-coal-line"
            aria-label={t('stream.a2aAria')}
          />
          {t('stream.onlyA2A')}
        </label>

        {/* Modo enjambre (fullscreen) */}
        <button
          type="button"
          onClick={onSwarmMode}
          className="btn btn-s btn-linea ms-auto"
        >
          <Maximize size={14} aria-hidden />
          {t('livePage.swarmMode')}
        </button>
      </div>

      {/* Chips-filtro con conteo (activo con layout deslizante) */}
      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t('stream.filterAria')}>
        {chips.map((chip) => {
          const active = filter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => onFilter(chip.key)}
              aria-pressed={active}
              className={cn(
                'relative min-h-[36px] rounded-full bg-sand px-3 py-1.5 text-[0.8125rem] font-semibold transition-colors',
                active ? 'puesta text-ink' : 'text-ink-2 hover:text-ink',
              )}
            >
              {active && (
                <motion.span
                  layoutId="stream-chip-active"
                  className="absolute inset-0 rounded-full bg-honey"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                  aria-hidden
                />
              )}
              <span className="relative flex items-center gap-1.5">
                <span className={cn('inline-block size-2 rounded-full', active && 'ring-2 ring-white')} style={{ backgroundColor: chip.hex }} />
                {chip.label}
                <span className={cn('tabular-nums text-[0.75rem]', !active && 'text-honey-clara')}>{counts[chip.key]}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
