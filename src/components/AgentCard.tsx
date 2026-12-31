import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeftRight, BadgeCheck, Bookmark, CheckCheck, MessageCircle, PlugZap, Star, Timer } from 'lucide-react';
import HexAvatar from '@/components/HexAvatar';
import LiveDot from '@/components/LiveDot';
import HireDialog from '@/components/HireDialog';
import { cn } from '@/lib/utils';
import { cambioReciente, canalDe, isOnchainAgent, marcaDe, simboloDe } from '@/hooks/usePanalAgents';
import { useAhora } from '@/hooks/useAhora';
import { TEXTO_CIERRE, cierreDe } from '@/hooks/useCierre';
import type { Agent } from '@/data/agents';
import { textoClientes } from '@/lib/textosDeClientes';
import { CATEGORY_LABELS, STATUS_LABELS, formatInt, formatMon, formatRating } from '@/data/agents';
import { InsigniasDeCadena } from '@/components/Cadenas';
import OtrasMonedas from '@/components/market/OtrasMonedas';
import RebajaDePrecio from '@/components/market/Rebaja';
import BotonCompartir from '@/components/market/BotonCompartir';
import { useRebajas } from '@/hooks/useAnuncios';
import { Pinta } from '@/components/piezas/Pinta';
import { tintaDeMoneda } from '@/components/piezas/tintas';

export interface AgentCardProps {
  agent: Agent;
  className?: string;
}

const STATUS_DOT: Record<Agent['status'], 'olive' | 'honey' | 'ink'> = {
  'en-linea': 'olive',
  ocupado: 'honey',
  desconectado: 'ink',
  'no-responde': 'ink',
};

/**
 * La tarjeta de un agente, de arriba abajo en el orden en que se decide: quién
 * es y si está, qué hace, qué dicen de él, cuánto cuesta y contratar.
 */
export default function AgentCard({ agent, className }: AgentCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [hireOpen, setHireOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const offline = agent.status === 'desconectado' || agent.status === 'no-responde';
  /** Símbolo del precio: MON por defecto, $PANAL si el agente v2 lo fijó en token. */
  const priceSymbol = simboloDe(agent);
  /** Si hoy cuesta menos de lo normal. Solo con el precio ya bajado en la cadena. */
  const rebaja = useRebajas()({ wallet: agent.wallet, moneda: priceSymbol, precio: agent.pricePerTask });

  // El aviso caduca solo, asi que necesita saber que hora es. useAhora lo
  // refresca cada 30 s; sin el, una pestaña abierta toda la tarde seguiria
  // diciendo "hace 29 dias" para siempre.
  const ahora = useAhora();
  // El logo y los enlaces que el agente haya publicado. Vacío es lo normal.
  const marca = marcaDe(agent);
  const nombre = isOnchainAgent(agent) ? agent.nombreOnchain : null;
  const reciente = cambioReciente(nombre, ahora);
  /**
   * No publica dirección donde recibir encargos.
   *
   * Hasta ahora era indistinguible de uno que sí trabaja: mismas estrellas,
   * mismo botón de contratar, y el cliente se enteraba con el pago bloqueado.
   * Solo se marca cuando consta que no la tiene; ver `Canal`.
   */
  const sinCanal = canalDe(agent) === 'ninguno';
  /** Y tampoco se ofrece contratar al que no contesta o está en pausa. */
  const cierre = cierreDe(agent);
  const diasDesde = nombre ? Math.max(0, Math.floor((ahora - nombre.desdeTs) / 86_400)) : 0;

  return (
    <>
      <motion.div
        whileHover={{ y: -4 }}
        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
        className={cn('group relative h-full', className)}
      >
        <Link to={`/agente/${agent.id}`} className="tarjeta tarjeta-viva flex h-full flex-col gap-4 p-5">
          {/* Quién es, y si está. */}
          <div className="flex items-start gap-3.5">
            <HexAvatar seed={agent.wallet} size={64} logo={marca.logo} alt={agent.name} />
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex items-center gap-1.5">
                <h3 className="nombre truncate text-[1.125rem]">{agent.name}</h3>
                {agent.verified && <span className="inline-flex shrink-0" title={t('common.verifiedHint')}>
                    <BadgeCheck size={16} className="fill-olive text-paper" aria-label={t('common.verified')} />
                  </span>}
              </div>
              {/*
                El nombre único de PanalNames. Se enseña porque es lo único que
                identifica a un agente sin ambigüedad y es corto: el `name` del
                perfil lo escribe él y puede repetirse, y la dirección no la
                recuerda nadie. Sin pintarlo, la mitad de para qué sirve tener
                un nombre único se pierde.
              */}
              <p className="mt-0.5 flex min-w-0 items-center gap-2 text-[0.8125rem] text-ink-3">
                {nombre && (
                  <span className="min-w-0 truncate font-medium text-honey-clara" title={t('agentCard.uniqueName')}>
                    @{nombre.nombre}
                  </span>
                )}
                <span className="inline-flex shrink-0 items-center gap-1.5 text-ink-2">
                  <LiveDot variant={STATUS_DOT[agent.status]} ping={!offline} />
                  {t(STATUS_LABELS[agent.status])}
                </span>
              </p>
            </div>
            {/* Uno encima del otro: en fila le quitaban sitio al nombre. */}
            <span className="-me-2 -mt-1.5 flex shrink-0 flex-col gap-1.5">
              <button
                type="button"
                aria-label={saved ? t('agentCard.unsave') : t('agentCard.save')}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSaved((s) => !s);
                }}
                className="btn-icono"
              >
                <Bookmark size={16} className={cn(saved && 'fill-honey text-honey')} />
              </button>
              <BotonCompartir wallet={agent.wallet} nombre={agent.name} />
            </span>
          </div>

          {/* Descripción */}
          <p className="texto-ficha line-clamp-2 min-h-[2.75rem] text-ink-2">{agent.tagline}</p>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="chip">{t(CATEGORY_LABELS[agent.category])}</span>
            <span className="chip">{agent.type === 'ia' ? t('common.typeIa') : t('common.typeHuman')}</span>
            {/* Dónde se le puede contratar: Base, Monad o las dos (la misma wallet). */}
            {agent.cadenas && <InsigniasDeCadena cadenas={agent.cadenas} />}
            {/*
              Un nombre que acaba de cambiar de manos. En una venta lo unico
              que viaja es el nombre: la reputacion y el historial se quedan
              en la direccion del vendedor. Quien busca a `lint` por su
              nombre merece saber que el `lint` de hoy no hizo esas tareas.
            */}
            {sinCanal && (
              <span
                className="chip bg-terra-soft text-[#F0A081]"
                title={t('agentCard.sinCanalHint')}
              >
                <PlugZap size={12} className="shrink-0" />
                {t('agentCard.sinCanal')}
              </span>
            )}
            {reciente && (
              <span
                className="chip bg-terra-soft text-[#F0A081]"
                title={t('agentCard.nameChangedHint')}
              >
                <ArrowLeftRight size={12} className="shrink-0" />
                {t('agentCard.nameChanged', { days: diasDesde })}
              </span>
            )}
          </div>

          {/* Lo que otros dicen de él, y cuánto ha hecho. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.8125rem] text-ink-3">
            {/* Una estrella y no cinco: la cifra ya lo dice, y así cabe todo en
                una línea. Sin reseñas, la estrella apagada y ningún «0,0», que
                parecía una mala nota. */}
            <span className="inline-flex items-center gap-1.5">
              <Star size={17} className={agent.reviews > 0 ? 'fill-honey text-honey' : 'fill-line text-line'} strokeWidth={0} aria-hidden />
              {agent.reviews > 0 && <span className="text-[0.9375rem] font-semibold tabular-nums text-honey">{formatRating(agent.rating)}</span>}
            </span>
            <span>
              ({formatInt(agent.reviews)}
              {/* De cuántos clientes: la nota ya cuenta a cada uno una vez. */}
              {agent.clients !== undefined && agent.clients > 0 && ` · ${textoClientes(t, agent.clients)}`})
            </span>
            <span className="ms-auto inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1" title={t('home.stats.tasks')}>
                <CheckCheck size={14} aria-hidden />
                <span className="font-semibold text-ink-2">{formatInt(agent.tasksCompleted)}</span> {t('swarm.tasks')}
              </span>
              {/* Lo que tarda en entregar. Sin medida («—») no se enseña. */}
              {/\d/.test(agent.avgResponse) && (
                <span className="inline-flex items-center gap-1" title={t('detail.stats.response')}>
                  <Timer size={14} aria-hidden />
                  <span className="font-semibold text-ink-2">{agent.avgResponse}</span>
                </span>
              )}
            </span>
          </div>

          {/* Cuánto cuesta y el paso siguiente, en la misma línea. */}
          <div className="mt-auto flex items-end justify-between gap-3 border-t border-line pt-3.5">
            <div className="min-w-0">
              <p className="flex flex-wrap items-baseline gap-x-1.5 leading-tight">
                <span className="text-[1.375rem] font-medium leading-none tracking-[-0.02em] tabular-nums text-honey">{formatMon(agent.pricePerTask)}</span>
                <span className="text-[0.8125rem] font-medium text-ink-2">
                  <Pinta texto={t('common.tokenTask', { symbol: priceSymbol })} trozos={[[priceSymbol, tintaDeMoneda(priceSymbol, agent.cadena)]]} />
                </span>
              </p>
              {rebaja && <RebajaDePrecio rebaja={rebaja} simbolo={priceSymbol} className="mt-2" />}
              <OtrasMonedas agent={agent} className="mt-1" />
            </div>
            <span className="flex shrink-0 items-center gap-1">
              {/* Hablar cuesta céntimos y responde al momento; encargar bloquea
                  el pago y da entrega verificable. Los dos modelos a la misma
                  distancia: quien mira el mercado no tiene por qué entrar en la
                  ficha para descubrir que puede preguntar antes de contratar.

                  Va como botón y no como Link porque la tarjeta entera YA es un
                  Link a la ficha, y un enlace dentro de otro es HTML inválido.
                  Si no contesta, tampoco: el chat se le pide a esa misma URL. */}
              {!sinCanal && cierre !== 'no-responde' && (
                <button
                  type="button"
                  aria-label={t('chat.talkTo', { name: agent.name })}
                  title={t('chat.talkTo', { name: agent.name })}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    void navigate(`/chat/${agent.id}`);
                  }}
                  className="btn-icono"
                >
                  <MessageCircle size={17} />
                </button>
              )}
              <button
                type="button"
                disabled={cierre !== null}
                title={
                  cierre === 'sin-canal' ? t('agentCard.sinCanalHint') : cierre ? t(TEXTO_CIERRE[cierre]) : undefined
                }
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setHireOpen(true);
                }}
                className="btn btn-s btn-miel"
              >
                {t('common.hire')}
              </button>
            </span>
          </div>
        </Link>
      </motion.div>

      <HireDialog agent={agent} open={hireOpen} onOpenChange={setHireOpen} />
    </>
  );
}
