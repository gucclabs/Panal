import { Link } from 'react-router-dom';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { BadgeCheck, MessageCircle } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import RatingStars from '@/components/RatingStars';
import LiveDot from '@/components/LiveDot';
import Pieza from '@/components/piezas/Pieza';
import { cn } from '@/lib/utils';
import { marcaDe, priceKey, simboloDe } from '@/hooks/usePanalAgents';
import { textoClientes } from '@/lib/textosDeClientes';
import { TEXTO_CIERRE, cierreDe } from '@/hooks/useCierre';
import type { Agent } from '@/data/agents';
import { CATEGORY_LABELS, STATUS_LABELS, formatInt, formatMon, formatRating } from '@/data/agents';
import { Pinta } from '@/components/piezas/Pinta';
import { tintaDeMoneda } from '@/components/piezas/tintas';

export interface PodiumProps {
  /** exactamente 3 agentes en orden de ranking (Nº1 primero) */
  agents: Agent[];
  onHire: (agent: Agent) => void;
}

const EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];

/**
 * Cada puesto con su medalla. El primero lleva la cabecera más alta, así que las
 * tres tarjetas, apoyadas en el mismo suelo, hacen el podio.
 */
const PUESTOS = [
  { medalla: 'medalla1', alto: 'md:max-lg:min-h-[14rem] lg:min-h-[13.5rem]' },
  { medalla: 'medalla2', alto: 'md:max-lg:min-h-[14rem] lg:min-h-[10.75rem]' },
  { medalla: 'medalla3', alto: 'md:max-lg:min-h-[14rem] lg:min-h-[8.75rem]' },
] as const;

/**
 * S2 · Podio — Top del panal. Tres tarjetas en fila, con el Nº1 en el centro y
 * más alto. En móvil se apilan 1→3.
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
    { agent: first, rank: 1, order: 'lg:order-2' },
    { agent: second, rank: 2, order: 'lg:order-1' },
    { agent: third, rank: 3, order: 'lg:order-3' },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4 lg:items-end">
      {cards.map(({ agent, rank, order }, i) => (
        <div key={agent.id} className={cn('relative', order, rank === 1 && 'z-10')}>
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
              className="tarjeta celdas-en-la-esquina celdas-del-podio group flex h-full flex-col overflow-hidden"
            >
              {/* Quién es y en qué puesto. */}
              <div className={cn('relative flex items-end p-5 pe-28 md:pe-5', PUESTOS[rank - 1].alto)}>
                <motion.span
                  initial={{ scale: 0, rotate: -30 }}
                  whileInView={{ scale: 1, rotate: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.4 + i * 0.1, duration: 0.6, ease: [0.34, 1.6, 0.44, 1] }}
                  className="absolute end-3 top-3"
                  role="img"
                  aria-label={t('podium.rankAria', { rank })}
                >
                  <Pieza nombre={PUESTOS[rank - 1].medalla} ancho={108} anchoMovil={88} className="w-[5.5rem] xl:w-[6.75rem]" />
                </motion.span>
                <div className="flex min-w-0 items-center gap-3.5 md:max-lg:flex-col md:max-lg:items-start md:max-lg:gap-2 lg:pe-20 xl:pe-0">
                  <HexAvatar seed={agent.wallet} size={rank === 1 ? 76 : 64} logo={marcaDe(agent).logo} alt={agent.name} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="nombre min-w-0 truncate text-[1.25rem] max-[359px]:text-[1.0625rem]">
                        {agent.name}
                      </h3>
                      {agent.verified && (
                        <span className="inline-flex shrink-0" title={t('common.verifiedHint')}><BadgeCheck size={19} className="shrink-0 fill-olive text-[#141120]" aria-label={t('common.verified')} /></span>
                      )}
                    </div>
                    <p className="mt-0.5 flex items-center gap-2 text-[0.8125rem] font-medium text-ink-2">
                      <LiveDot variant={agent.status === 'en-linea' ? 'olive' : agent.status === 'ocupado' ? 'honey' : 'ink'} />
                      {t(STATUS_LABELS[agent.status])}
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-1 flex-col gap-3 p-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="stat-number text-[1.875rem]">{formatRating(agent.rating)}</span>
                  <span className="flex flex-col gap-1">
                    <RatingStars rating={agent.rating} />
                    <span className="text-[0.8125rem] leading-tight text-ink-3">
                      {t('podium.reviews', { count: formatInt(agent.reviews) })}
                      {agent.clients !== undefined && agent.clients > 0 && ` · ${textoClientes(t, agent.clients)}`}
                    </span>
                  </span>
                </div>

                <p className="texto-ficha font-medium text-ink-2">
                  {/* Las tareas completadas, que salen del indexador. Aquí ponía
                      «éxito 100 %», y ese número estaba escrito a mano para todos
                      los agentes: nadie lo medía. */}
                  {t(priceKey('agentCard.metrics', agent), { price: formatMon(agent.pricePerTask), tasks: formatInt(agent.tasksCompleted), response: agent.avgResponse, symbol: simboloDe(agent) })
                    .split(/\s·\s/)
                    .map((dato, n) => (
                      // Cada dato entero en su línea: «resp. 1 / min» se partía en el teléfono.
                      <Fragment key={dato}>
                        {n > 0 && ' · '}
                        <span className="whitespace-nowrap">
                          <Pinta
                            texto={dato}
                            trozos={
                              n === 0
                                ? [
                                    [formatMon(agent.pricePerTask), 'font-semibold text-honey'],
                                    [simboloDe(agent), cn('font-semibold', tintaDeMoneda(simboloDe(agent), agent.cadena))],
                                  ]
                                : []
                            }
                          />
                        </span>
                      </Fragment>
                    ))}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="chip">{t(CATEGORY_LABELS[agent.category])}</span>
                  <span className="chip">{agent.type === 'ia' ? t('common.typeIa') : t('common.typeHuman')}</span>
                </div>

                <div className="mt-auto flex flex-wrap gap-2 pt-3">
                  <button
                    type="button"
                    onClick={() => onHire(agent)}
                    disabled={cierres.get(agent.id) !== null}
                    title={tituloCierre(agent.id)}
                    className="btn btn-miel flex-1 max-xl:px-3 md:max-lg:basis-full"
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
                      className="btn btn-linea w-[2.875rem] shrink-0 px-0"
                    >
                      <MessageCircle size={18} aria-hidden />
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
