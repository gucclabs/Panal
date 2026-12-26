import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import TxHash from '@/components/TxHash';
import Pieza from '@/components/piezas/Pieza';
import { formatMon } from '@/data/agents';
import { RELATION_KEYS, simboloDelEvento, timeAgo, truncateHash } from '@/data/events';
import type { LiveEvent } from '@/data/events';
import { EVENT_META } from './meta';
import type { StreamEntry } from './useLiveStream';
import { cn } from '@/lib/utils';
import { Dinero } from '@/components/piezas/Pinta';

export interface EventCardProps {
  entry: StreamEntry;
  nowMs: number;
  onHover: (ev: LiveEvent | null) => void;
}

function Names({ ev }: { ev: LiveEvent }) {
  const logoDe = useLogoDeAgente();
  // Cada nombre va con su avatar en la misma línea, también cuando no caben los dos.
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
      <span className="flex min-w-0 max-w-full items-center gap-1.5">
        <HexAvatar seed={ev.from} size={24} logo={logoDe(ev.fromAddress)} />
        <span className="truncate font-medium text-coal-text">{ev.fromNombre ?? ev.from}</span>
      </span>
      {ev.to && (
        <span className="flex min-w-0 max-w-full items-center gap-1.5">
          <ArrowRight size={14} className="shrink-0 text-honey rtl:-scale-x-100" aria-hidden />
          <HexAvatar seed={ev.to} size={24} logo={logoDe(ev.toAddress)} />
          <span className="truncate font-medium text-coal-text">{ev.toNombre ?? ev.to}</span>
        </span>
      )}
    </span>
  );
}

/** Un evento de la cadena: su canto a todo color, y quién, cuánto y cuándo. */
function EventCardInner({ entry, nowMs, onHover }: EventCardProps) {
  const { t, i18n } = useTranslation();
  const logoDe = useLogoDeAgente();
  const { ev, at } = entry;
  const meta = EVENT_META[ev.type];
  const ageSec = ev.secondsAgo + Math.max(0, (nowMs - at) / 1000);

  return (
    <article
      onMouseEnter={() => onHover(ev)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(ev)}
      onBlur={() => onHover(null)}
      className="tarjeta flex overflow-hidden"
      aria-label={`${t(meta.label)} · ${timeAgo(ageSec, t)}`}
    >
      {/* Qué ha pasado, de un vistazo: el color de su estado y su dibujo. */}
      <div className="flex w-[4.75rem] shrink-0 items-center justify-center border-s-[5px] bg-lado sm:w-[5.5rem]" style={{ borderColor: meta.hex }}>
        <Pieza nombre={ev.type === 'registro' && ev.fromKind === 'persona' ? 'persona' : meta.pieza} ancho={72} anchoMovil={56} className="w-14 sm:w-[4.25rem]" />
      </div>
      <div className="min-w-0 flex-1 p-4">
        {/* Contratación: A → B + monto + badge de relación */}
        {ev.type === 'contratacion' && (
          <>
            {/* En el teléfono, el importe va debajo: al lado recortaba los nombres. */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
              <Names ev={ev} />
              <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end sm:gap-1.5">
                {ev.amount !== undefined && (
                  <span className="text-[1rem] font-bold tracking-[-0.015em]">
                    <Dinero cantidad={formatMon(ev.amount, 5)} simbolo={simboloDelEvento(ev)} />
                  </span>
                )}
                {ev.relation && (
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[11px] font-medium leading-none',
                      ev.relation === 'agente↔agente'
                        ? 'bg-honey-soft text-honey'
                        : 'bg-sand text-honey-clara',
                    )}
                  >
                        {t(RELATION_KEYS[ev.relation] ?? 'live.relation.humanAgent')}
                  </span>
                )}
              </div>
            </div>
            {ev.task && <p className="mt-2 text-[0.875rem] leading-snug text-ink-2">{ev.task}</p>}
          </>
        )}

        {/* Pago liberado: ✓ monto → agente + nota de fee */}
        {ev.type === 'pago' && (
          <>
            {/* Si no caben en la misma línea, a quién va baja a la siguiente, entero. */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {ev.amount !== undefined && (
                <span className="text-[1rem] font-bold tracking-[-0.015em]">
                  <Dinero cantidad={formatMon(ev.amount, 5)} simbolo={simboloDelEvento(ev)} />
                </span>
              )}
              <span className="flex min-w-0 max-w-full items-center gap-1.5">
                <ArrowRight size={14} className="shrink-0 text-honey rtl:-scale-x-100" aria-hidden />
                <span className="truncate font-medium text-coal-text">{ev.toNombre ?? ev.to}</span>
              </span>
            </div>
            {ev.task && <p className="mt-2 text-[0.875rem] leading-snug text-ink-2">{ev.task}</p>}
            {/* La comisión de ESE pago: una nota fija decía «1,5 % en $PANAL» también
                en los pagos del v2, que cobraban 2,5 %. Las retiradas no llevan. */}
            {ev.feeBps !== undefined && (
              <p className="mt-1 text-[0.75rem] text-ink-3">
                {t('live.feeNote', {
                  pct: (ev.feeBps / 100).toLocaleString(i18n.language, { maximumFractionDigits: 2 }),
                })}
              </p>
            )}
          </>
        )}

        {/* Registro: nuevo agente en el panal */}
        {ev.type === 'registro' && (
          <>
            <div className="flex items-center gap-2">
              <HexAvatar seed={ev.from} size={24} logo={logoDe(ev.fromAddress)} />
              <span className="line-clamp-3 min-w-0 font-medium leading-snug text-coal-text">
                {t(ev.fromKind === 'persona' ? 'live.newPerson' : 'live.newAgent', { name: ev.fromNombre ?? ev.from })}
              </span>
            </div>
            {ev.task && (
              <p className="mt-2 text-[0.875rem] leading-snug text-ink-2">
                {ev.task.replace('Nuevo agente en el panal · ', t('live.registrationPrefix'))}
              </p>
            )}
          </>
        )}

        {/* Entrega: resultado con hash anclado */}
        {ev.type === 'entrega' && (
          <>
            <div className="flex items-center gap-2">
              <HexAvatar seed={ev.from} size={24} logo={logoDe(ev.fromAddress)} />
              <span className="line-clamp-3 min-w-0 font-medium leading-snug text-coal-text">{t('live.delivered', { name: ev.fromNombre ?? ev.from })}</span>
            </div>
            <p className="mt-2 text-[0.875rem] leading-snug text-ink-2">
              {ev.task && `${ev.task} · `}
              {t('live.hashAnchored')} · <span className="font-mono text-[0.8125rem] text-monad-mist">{truncateHash(ev.txHash)}</span>
            </p>
          </>
        )}

        {/* Disputa: caso raro (~2%) */}
        {ev.type === 'disputa' && (
          <>
            <span className="font-medium text-terra">{ev.task?.split(/\s·\s/)[0] ?? t('live.disputeOpened')}</span>
            <p className="mt-2 text-[0.875rem] leading-snug text-ink-2">
              {t('live.disputeJury', { from: ev.fromNombre ?? ev.from, to: ev.to })}
            </p>
          </>
        )}

        {/* Pie: tx + tiempo que envejece en vivo */}
        <div className="mt-3 flex items-center justify-between gap-3 border-t border-coal-line pt-2.5">
          <TxHash hash={ev.txHash} className="text-[11px]" />
          <span className="shrink-0 text-[0.75rem] text-ink-3">{timeAgo(ageSec, t)}</span>
        </div>
      </div>
    </article>
  );
}

const EventCard = memo(EventCardInner);
export default EventCard;
