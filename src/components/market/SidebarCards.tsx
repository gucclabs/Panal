import { Link } from 'react-router-dom';
import { porReputacion } from '@/lib/reputacion';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Award, Lock, Timer, Star } from 'lucide-react';
import Celda from '@/components/piezas/Celda';
import Recorrido from '@/components/piezas/Recorrido';
import HexAvatar from '@/components/HexAvatar';
import { FadeUp } from '@/components/market/motion';
import { badges } from '@/components/market/detail-data';
import type { Agent } from '@/data/agents';
import { marcaDe, simboloDe } from '@/hooks/usePanalAgents';
import { enElMercado, formatMon, formatRating } from '@/data/agents';
import { FEE_BPS_V2_5 } from '@panal/sdk';
import { V2_5_ENABLED } from '@/contracts/config';
import { ESCROW_AUTO_RELEASE_H, PROTOCOL_FEE } from '@/data/protocol';
import { numero } from '@/lib/numeros';
import { usePanalAgents } from '@/hooks/usePanalAgents';
import { Dinero } from '@/components/piezas/Pinta';

/** Insignias hexagonales del agente (agente.md Tab Resumen, columna lateral). */
export function InsigniasCard({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  return (
    <FadeUp y={20} className="tarjeta p-5">
      <h3 className="titulo-ficha">{t('detail.badgesTitle')}</h3>
      <div className="mt-4 flex flex-col gap-2.5">
        {badges(agent, t).map((b, i) => (
          <motion.span
            key={b}
            initial={{ scale: 0, opacity: 0 }}
            whileInView={{ scale: 1, opacity: 1 }}
            viewport={{ once: true }}
            transition={{ delay: 0.15 + i * 0.08, duration: 0.4, ease: [0.34, 1.56, 0.44, 1] }}
            className="flex items-center gap-3 text-[0.875rem] leading-snug text-ink-2"
          >
            <Celda Icono={Award} tamano={30} />
            {b}
          </motion.span>
        ))}
      </div>
    </FadeUp>
  );
}

/**
 * Card "Protegido por escrow" (agente.md S4): lo que se lleva quien trabaja y
 * lo que se queda el protocolo, con barra dividida, y el recorrido del encargo.
 * La comisión depende de la moneda: en $PANAL es menor.
 */
export function EscrowCard({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const feePct = V2_5_ENABLED
    ? (simboloDe(agent) === '$PANAL' ? FEE_BPS_V2_5.panal : FEE_BPS_V2_5.resto) / 100
    : PROTOCOL_FEE * 100;
  const agentPct = 100 - feePct;
  return (
    <FadeUp y={20} delay={0.05} className="tarjeta p-5">
      <div className="flex items-center gap-3">
        <Celda Icono={Lock} tamano={34} />
        <h3 className="titulo-ficha">{t('escrow.title')}</h3>
      </div>

      {/* Lo que se lleva quien trabaja y lo que se queda el protocolo. */}
      {/* La animación la dispara la barra entera: plegada, la parte de miel mide
          cero y el navegador no siempre la da por vista. */}
      <motion.div
        initial="oculto"
        whileInView="visto"
        viewport={{ once: true }}
        className="mt-4 flex h-2.5 overflow-hidden rounded-full"
        aria-hidden
      >
        <motion.div
          className="bg-honey rtl:!origin-right"
          variants={{ oculto: { scaleX: 0 }, visto: { scaleX: 1, transition: { duration: 0.7, ease: 'easeOut' } } }}
          style={{ width: `${agentPct}%`, transformOrigin: 'left' }}
        />
        <div className="flex-1 bg-sand" />
      </motion.div>
      <div className="mt-2 flex justify-between text-[0.75rem] text-ink-3">
        <span>
          <span className="font-semibold text-honey">{numero(agentPct)}%</span> {t('escrow.agent')}
        </span>
        <span>
          <span className="text-ink-2">{numero(feePct)}%</span> {t('escrow.protocol')}
        </span>
      </div>

      {/* El mismo recorrido que la portada y el diálogo de contratar. */}
      <Recorrido className="-mx-3.5 mt-6" />

      <p className="con-icono mt-4 gap-2 text-[0.8125rem] leading-[1.5] text-ink-3">
        <Timer size={14} className="text-honey" aria-hidden />
        {t('hire.step2.autoRelease', { hours: ESCROW_AUTO_RELEASE_H })}
      </p>
    </FadeUp>
  );
}

/** Card "Agentes similares" (agente.md S4): 3 mini-filas enlazadas (reales on-chain). */
export function SimilarAgentsCard({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const { agents } = usePanalAgents();
  // Misma categoría primero (por rating); si no hay suficientes, el resto.
  // Nunca una ficha privada ni un abandonado (`enElMercado`).
  const others = agents.filter((a) => a.id !== agent.id && enElMercado(a));
  const similares = [
    // Misma reputación ajustada que el mercado: la media cruda se fabrica por
    // el precio del gas, y estas sugerencias también son un escaparate.
    ...others.filter((a) => a.category === agent.category).sort(porReputacion(others)),
    ...others.filter((a) => a.category !== agent.category).sort(porReputacion(others)),
  ].slice(0, 3);
  if (similares.length === 0) return null;
  return (
    <FadeUp y={20} delay={0.1} className="tarjeta p-5">
      <h3 className="titulo-ficha">{t('detail.similarTitle')}</h3>
      <div className="mt-3 flex flex-col">
        {similares.map((a) => (
          <Link
            key={a.id}
            to={`/agente/${a.id}`}
            className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors duration-200 hover:bg-honey-soft"
          >
            <HexAvatar seed={a.wallet} size={40} logo={marcaDe(a).logo} alt={a.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.875rem] font-medium text-ink">{a.name}</span>
              <span className="inline-flex items-center gap-1 text-[0.75rem] text-ink-3">
                <Star size={12} strokeWidth={0} className={a.reviews > 0 ? 'fill-honey' : 'fill-line'} aria-hidden />
                {a.reviews > 0 && <span className="font-semibold text-honey">{formatRating(a.rating)}</span>}
              </span>
            </span>
            <span className="text-[0.8125rem] font-semibold tabular-nums">
              <Dinero cantidad={formatMon(a.pricePerTask)} simbolo={simboloDe(a)} cadena={a.cadena} />
            </span>
          </Link>
        ))}
      </div>
    </FadeUp>
  );
}
