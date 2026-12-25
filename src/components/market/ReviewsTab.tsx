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
import { cadenaDeClave, explorerTxEn } from '@/contracts/config';
import { resenasDe } from '@/lib/ficha-historial';
import { useHistorialDeAgente } from '@/lib/indexer';

/** Cuántas se enseñan de entrada, y de cuántas en cuántas se piden más. */
const DE_UNA_VEZ = 10;

/**
 * Tab Reseñas (agente.md S3): las notas de sus encargos cobrados, cada una con
 * el cliente que la puso y su transacción (ver `ficha-historial.ts`). Sin
 * reseñas → empty state. Si el índice no contesta, se dice: una lista vacía
 * parecería un agente al que nadie ha puntuado.
 */
export default function ReviewsTab({ agent }: { agent: Agent }) {
  // Su logo, si es un agente que lo publica. Ver `useLogoDeAgente`.
  const logoDe = useLogoDeAgente();
  const { t } = useTranslation();
  const { historial, loading, error } = useHistorialDeAgente(agent.wallet);
  // Sello de carga del componente para el "hace X" (evita impurezas en render).
  const [now] = useState(() => Date.now());
  const [aLaVista, setALaVista] = useState(DE_UNA_VEZ);

  const reviews = useMemo(
    () =>
      (historial ? resenasDe(historial.tareas, historial.eventos) : []).map((r) => ({
        ...r,
        secondsAgo: Math.max(0, Math.floor(now / 1000) - r.ts),
      })),
    [historial, now],
  );

  const histogram = useMemo(() => {
    const counts = [0, 0, 0, 0, 0]; // índice 0 = 5★ … índice 4 = 1★
    for (const r of reviews) {
      const stars = Math.min(5, Math.max(1, Math.round(r.nota)));
      counts[5 - stars] += 1;
    }
    const total = reviews.length || 1;
    return counts.map((c) => Math.round((c / total) * 100));
  }, [reviews]);

  const avg = useMemo(
    () => (reviews.length ? reviews.reduce((acc, r) => acc + r.nota, 0) / reviews.length : 0),
    [reviews],
  );

  if (!loading && reviews.length === 0 && agent.reviews === 0) {
    return (
      <p className="tarjeta-hueco px-4 py-6 text-center text-[0.875rem] text-ink-3">
        {t(error ? 'live.error' : 'detail.reviews.empty')}
      </p>
    );
  }

  // Si no llegaron todas, el número es el de su ficha y el reparto por estrellas
  // no se dibuja: con unas pocas saldría otro. La nota es siempre la de arriba,
  // que cuenta a cada cliente una vez (ver `reputacion.ts`); la media de la lista
  // solo vale si la ficha no la trae.
  const completas = reviews.length > 0 && reviews.length >= agent.reviews;
  const nota = agent.rating > 0 ? agent.rating : avg;
  const cuantas = completas ? reviews.length : agent.reviews;

  return (
    <div className={cn('grid items-start gap-3', reviews.length > 0 && 'lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]')}>
      {/* La nota, en su losa. Sin lista al lado, ocupa todo el ancho. */}
      <div className="flex flex-col gap-3">
        <Losa
          pieza="reputacion"
          anchoPieza={160}
          anchoPiezaMovil={112}
          clasePieza="w-28 md:w-40"
          className="p-6 md:p-7"
          pie={<p className="mt-1 text-[0.9375rem] font-medium leading-snug text-ink-2">{t('detail.verifiedReviews', { count: formatInt(cuantas) })}</p>}
        >
          <p dir="ltr" className="stat-number self-start">
            {formatRating(nota)}
            <span className="ms-2 text-[0.38em] font-bold tracking-normal text-ink-2">/ 5</span>
          </p>
          <RatingStars rating={nota} size={22} className="mt-3 self-start" />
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
        {reviews.slice(0, aLaVista).map((r, i) => (
          <motion.article
            key={r.id}
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: (i % DE_UNA_VEZ) * 0.06, duration: 0.45, ease: 'easeOut' }}
            className="tarjeta p-5"
          >
            <div className="flex items-center gap-3">
              <HexAvatar seed={r.cliente} size={36} logo={logoDe(r.cliente)} />
              <div className="min-w-0 flex-1">
                <span className="block font-mono text-[0.8125rem] font-medium text-ink">{truncateHash(r.cliente)}</span>
                <RatingStars rating={r.nota} size={12} className="mt-1" />
              </div>
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem] text-ink-3">
              <Check size={12} className="text-olive" strokeWidth={3} aria-hidden />
              {t('reviews.verifiedOnchain')}
              {r.tx && (
                <>
                  {' · tx '}
                  <TxHash hash={r.tx} cadena={cadenaDeClave(r.cadena)} className="text-[11px]" />
                  <a
                    href={explorerTxEn(cadenaDeClave(r.cadena), r.tx)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 transition-colors"
                    aria-label={t('hire.step3.viewExplorer')}
                  >
                    <ExternalLink size={11} aria-hidden />
                  </a>
                </>
              )}
              {' · '}
              {timeAgo(r.secondsAgo, t)}
            </p>
          </motion.article>
        ))}
        {reviews.length > aLaVista && (
          <button type="button" onClick={() => setALaVista((n) => n + DE_UNA_VEZ)} className="btn btn-s btn-linea self-center">
            {t('reviews.loadMore')}
          </button>
        )}
      </div>
    </div>
  );
}
