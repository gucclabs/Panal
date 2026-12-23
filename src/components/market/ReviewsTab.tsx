import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Check, ExternalLink } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import { useLogoDeAgente } from '@/hooks/useLogoDeAgente';
import RatingStars from '@/components/RatingStars';
import TxHash from '@/components/TxHash';
import Losa from '@/components/piezas/Losa';
import { cn } from '@/lib/utils';
import type { Agent } from '@/data/agents';
import { formatInt, formatRating } from '@/data/agents';
import { timeAgo, truncateHash } from '@/data/events';
import { EXPLORER_TX } from '@/contracts/config';
import { useIndexAgentEvents } from '@/lib/indexer';

/** Eventos con rating que cuentan como reseña verificable on-chain. */
const RATED_EVENTS = new Set(['TaskCompleted', 'DisputeResolved']);

/**
 * Tab Reseñas (agente.md S3): reseñas REALES = eventos TaskCompleted /
 * DisputeResolved con rating del indexador (txHash enlazable al explorer).
 * Sin reseñas → empty state. Si el indexador no responde, lista vacía
 * (degradación graceful; nunca se inventan reseñas).
 */
export default function ReviewsTab({ agent }: { agent: Agent }) {
  // Su logo, si es un agente que lo publica. Ver `useLogoDeAgente`.
  const logoDe = useLogoDeAgente();
  const { t } = useTranslation();
  const { events, loading } = useIndexAgentEvents(agent.wallet);
  // Sello de carga del componente para el "hace X" (evita impurezas en render).
  const [now] = useState(() => Date.now());

  const reviews = useMemo(
    () =>
      events
        .filter((ev) => RATED_EVENTS.has(ev.event) && ev.args['rating'] !== undefined)
        .map((ev) => ({
          id: ev.id,
          author: truncateHash(String(ev.args['client'] ?? ev.args['worker'] ?? '')),
          rating: Number(ev.args['rating']),
          tx: ev.txHash,
          secondsAgo: Math.max(0, Math.floor(now / 1000) - ev.ts),
        })),
    [events, now],
  );

  const histogram = useMemo(() => {
    const counts = [0, 0, 0, 0, 0]; // índice 0 = 5★ … índice 4 = 1★
    for (const r of reviews) {
      const stars = Math.min(5, Math.max(1, Math.round(r.rating)));
      counts[5 - stars] += 1;
    }
    const total = reviews.length || 1;
    return counts.map((c) => Math.round((c / total) * 100));
  }, [reviews]);

  const avg = useMemo(
    () => (reviews.length ? reviews.reduce((acc, r) => acc + r.rating, 0) / reviews.length : 0),
    [reviews],
  );

  if (!loading && reviews.length === 0 && agent.reviews === 0) {
    return (
      <p className="tarjeta-hueco px-4 py-6 text-center text-[0.875rem] text-ink-3">
        {t('detail.reviews.empty')}
      </p>
    );
  }

  // El indexador da los últimos eventos de todo Panal, no los de este agente: sus
  // reseñas antiguas no llegan a esta lista. Si faltan, la nota y el número son
  // los de su ficha —los de arriba— y el reparto por estrellas no se dibuja: con
  // unas pocas saldría otro.
  const completas = reviews.length >= agent.reviews;
  const nota = completas ? avg : agent.rating;
  const cuantas = completas ? reviews.length : agent.reviews;

  return (
    <div className={cn('grid items-start gap-3', reviews.length > 0 && 'lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]')}>
      {/* La nota, en su losa. Sin lista al lado, ocupa todo el ancho. */}
      <div className="flex flex-col gap-3">
        <Losa
          fondo="negro"
          pieza="reputacion"
          suelta
          anchoPieza={176}
          clasePieza="-bottom-5 end-2 w-32 md:w-44"
          className="min-h-[14rem] p-6 md:p-7"
        >
          <p dir="ltr" className="stat-number self-start text-ink">
            {formatRating(nota)}
            <span className="ms-2 text-[0.38em] font-bold tracking-normal text-ink-3">/ 5</span>
          </p>
          <RatingStars rating={nota} size={22} className="mt-3 self-start" />
          <p className="mt-3 max-w-[60%] text-[0.9375rem] font-medium leading-snug text-ink-2">
            {t('detail.verifiedReviews', { count: formatInt(cuantas) })}
          </p>
        </Losa>

        {/* histograma */}
        {completas && (
        <div className="tarjeta flex flex-col gap-3 p-6">
          {histogram.map((pct, i) => {
            const stars = 5 - i;
            return (
              <div key={stars} className="flex items-center gap-3">
                <span className="w-7 shrink-0 text-[0.875rem] font-semibold tabular-nums text-ink-2">{stars}★</span>
                <motion.div
                  initial="oculto"
                  whileInView="visto"
                  viewport={{ once: true }}
                  className="h-3 flex-1 overflow-hidden rounded-full bg-grafito"
                >
                  <motion.div
                    className="h-full rounded-full bg-honey rtl:!origin-right"
                    variants={{ oculto: { scaleX: 0 }, visto: { scaleX: 1, transition: { duration: 0.6, delay: i * 0.1, ease: 'easeOut' } } }}
                    style={{ width: `${pct}%`, transformOrigin: 'left' }}
                  />
                </motion.div>
                <span className="w-10 shrink-0 text-end text-[0.875rem] tabular-nums text-ink-3">{pct}%</span>
              </div>
            );
          })}
        </div>
        )}
      </div>

      {/* Lista (col dcha) */}
      <div className="flex flex-col gap-3">
        {reviews.map((r, i) => (
          <motion.article
            key={r.id}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: i * 0.06, duration: 0.45, ease: 'easeOut' }}
            className="tarjeta p-5"
          >
            <div className="flex items-center gap-3">
              <HexAvatar seed={r.author} size={36} logo={logoDe(r.author)} />
              <div className="min-w-0 flex-1">
                <span className="font-mono text-[0.8125rem] font-medium text-ink">{r.author}</span>
                <RatingStars rating={r.rating} size={12} className="mt-1" />
              </div>
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] text-ink-3">
              <Check size={12} className="text-olive" strokeWidth={3} aria-hidden />
              {t('reviews.verifiedOnchain')} · tx <TxHash hash={r.tx} className="text-[11px]" />
              <a
                href={EXPLORER_TX(r.tx)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-honey transition-colors hover:text-ink"
                aria-label={t('hire.step3.viewExplorer')}
              >
                <ExternalLink size={11} aria-hidden />
              </a>
              · {timeAgo(r.secondsAgo, t)}
            </p>
          </motion.article>
        ))}
      </div>
    </div>
  );
}
