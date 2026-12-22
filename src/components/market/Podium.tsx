import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { BadgeCheck, MessageCircle } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import RatingStars from '@/components/RatingStars';
import LiveDot from '@/components/LiveDot';
import { cn } from '@/lib/utils';
import { marcaDe, priceKey, simboloDe } from '@/hooks/usePanalAgents';
import { textoClientes } from '@/lib/textosDeClientes';
import { TEXTO_CIERRE, cierreDe } from '@/hooks/useCierre';
import type { Agent } from '@/data/agents';
import { CATEGORY_LABELS, STATUS_LABELS, formatInt, formatMon, formatRating } from '@/data/agents';

export interface PodiumProps {
  /** exactamente 3 agentes en orden de ranking (Nº1 primero) */
  agents: Agent[];
  onHire: (agent: Agent) => void;
}

const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/** El puesto, en su celda. */
function RankBadge({ rank, delay }: { rank: number; delay: number }) {
  const { t } = useTranslation();
  return (
    <motion.span
      initial={{ scale: 0, opacity: 0 }}
      whileInView={{ scale: 1, opacity: 1 }}
      viewport={{ once: true }}
      transition={{ delay, duration: 0.5, ease: [0.34, 1.8, 0.44, 1] }}
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center font-display text-[0.8125rem] font-bold',
        rank === 1 ? 'bg-monad-deep text-white' : 'bg-line text-ink-2',
      )}
      style={{ clipPath: 'polygon(50% 0%, 93.3% 25%, 93.3% 75%, 50% 100%, 6.7% 75%, 6.7% 25%)' }}
      aria-label={t('podium.rankAria', { rank })}
    >
      Nº{rank}
    </motion.span>
  );
}

/**
 * S2 · Podio — Top del panal. 3 cards en fila; la central (Nº1) va
 * en violeta, a la misma altura que las otras dos. En móvil apilan 1→3.
 */
export default function Podium({ agents, onHire }: PodiumProps) {
  const { t } = useTranslation();
  const [first, second, third] = agents;
  if (!first || !second || !third) return null;
  // Al que no contesta o está en pausa no se le ofrece contratar (useCierre).
  const cierres = new Map(agents.map((a) => [a.id, cierreDe(a)]));
  const tituloCierre = (id: string) => {
    const c = cierres.get(id);
    return c ? t(TEXTO_CIERRE[c]) : undefined;
  };

  const cards = [
    { agent: first, rank: 1, order: 'lg:order-2', featured: true },
    { agent: second, rank: 2, order: 'lg:order-1', featured: false },
    { agent: third, rank: 3, order: 'lg:order-3', featured: false },
  ];

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
      {cards.map(({ agent, rank, order, featured }, i) => (
        <div key={agent.id} className={cn('relative', order, featured && 'z-10')}>
          <motion.div
            initial={{ opacity: 0, y: 64 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '0px 0px -10% 0px' }}
            transition={{ duration: 0.9, delay: i * 0.14, ease: EASE }}
            className="h-full"
          >
            <motion.article
              whileHover={{ y: -6 }}
              transition={{ type: 'spring', stiffness: 260, damping: 24 }}
              className={cn(
                'group tarjeta-viva flex h-full flex-col gap-4 p-5',
                // La primera, en violeta: es el puesto, no un botón.
                featured ? 'tarjeta-violeta' : 'tarjeta',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <HexAvatar seed={agent.wallet} size={56} logo={marcaDe(agent).logo} alt={agent.name} />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <h3 className="titulo-ficha">
                        {agent.name}
                      </h3>
                      {agent.verified && (
                        <span className="inline-flex shrink-0" title={t('common.verifiedHint')}><BadgeCheck size={17} className="shrink-0 fill-olive text-paper" aria-label={t('common.verified')} /></span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="chip">
                        {t(CATEGORY_LABELS[agent.category])}
                      </span>
                      <span className="chip">
                        {agent.type === 'ia' ? t('common.typeIa') : t('common.typeHuman')}
                      </span>
                    </div>
                  </div>
                </div>
                <RankBadge rank={rank} delay={0.4 + i * 0.1} />
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <RatingStars rating={agent.rating} />
                <span className="text-[0.875rem] font-semibold text-ink">{formatRating(agent.rating)}</span>
                <span className="text-[0.8125rem] text-ink-3">
                  {t('podium.reviews', { count: formatInt(agent.reviews) })}
                  {agent.clients !== undefined && agent.clients > 0 && ` · ${textoClientes(t, agent.clients)}`}
                </span>
              </div>

              <p className="text-[0.875rem] leading-relaxed text-ink-2">
                {/* Las tareas completadas, que salen del indexador. Aquí ponía
                    «éxito 100 %», y ese número estaba escrito a mano para todos
                    los agentes: nadie lo medía. */}
                {t(priceKey('agentCard.metrics', agent), { price: formatMon(agent.pricePerTask), tasks: formatInt(agent.tasksCompleted), response: agent.avgResponse, symbol: simboloDe(agent) })}
              </p>

              <div className="mt-auto flex flex-col gap-3 border-t border-[rgba(183,168,252,.12)] pt-4">
                <span className="flex items-center gap-2 text-[0.8125rem] text-ink-2">
                  <LiveDot variant={agent.status === 'en-linea' ? 'olive' : agent.status === 'ocupado' ? 'honey' : 'ink'} />
                  {t(STATUS_LABELS[agent.status])}
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => onHire(agent)}
                    disabled={cierres.get(agent.id) !== null}
                    title={tituloCierre(agent.id)}
                    className={cn('btn flex-1 max-xl:px-3 md:max-lg:basis-full', featured ? 'btn-miel' : 'btn-linea btn-en-tarjeta')}
                  >
                    {t('common.hire')}
                  </button>
                  {/* Los dos modelos del protocolo, uno al lado del otro. Si no
                      contesta, ninguno: el chat se le pide a esa misma URL. */}
                  {cierres.get(agent.id) !== 'no-responde' && (
                    <Link
                      to={`/chat/${agent.id}`}
                      aria-label={t('chat.talkTo', { name: agent.name })}
                      title={t('chat.talkTo', { name: agent.name })}
                      className="btn btn-linea w-11 shrink-0 px-0"
                    >
                      <MessageCircle size={16} aria-hidden />
                    </Link>
                  )}
                  <Link
                    to={`/agente/${agent.id}`}
                    className="btn btn-linea flex-1 whitespace-nowrap max-xl:px-3"
                  >
                    {t('common.viewProfile')}
                  </Link>
                </div>
              </div>
            </motion.article>
          </motion.div>
        </div>
      ))}
    </div>
  );
}
