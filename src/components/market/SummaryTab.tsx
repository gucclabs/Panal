import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { ArrowRight, Check, Hexagon } from 'lucide-react';
import { FadeUp } from '@/components/market/motion';
import Celda, { Numero } from '@/components/piezas/Celda';
import { compositionNote, slaGuarantees, workSteps } from '@/components/market/detail-data';
import type { Agent } from '@/data/agents';

/**
 * Tab Resumen (agente.md S3): Cómo trabaja (3 pasos), Garantías SLA y
 * Composición. Las Insignias van en la columna lateral (InsigniasCard).
 */
export default function SummaryTab({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const steps = workSteps(agent, t);
  const sla = slaGuarantees(agent, t);

  return (
    <div className="flex flex-col gap-10">
      {/* Cómo trabaja — 3 pasos numerados */}
      <FadeUp y={24}>
        <h3 className="titulo-seccion">{t('detail.howItWorks')}</h3>
        <ol className="mt-5 grid gap-4 md:grid-cols-3">
          {steps.map((step, i) => (
            <motion.li
              key={step}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1, duration: 0.5, ease: 'easeOut' }}
              className="tarjeta relative flex items-center gap-3.5 p-4 md:flex-col md:items-start md:gap-3 md:p-5"
            >
              <Numero n={i + 1} tamano={34} />
              <p className="text-[0.875rem] font-medium leading-[1.5] text-ink">{step}</p>
              {i < steps.length - 1 && (
                <ArrowRight size={16} className="absolute -end-[17px] top-1/2 z-[1] hidden -translate-y-1/2 text-monad-mist md:block rtl:-scale-x-100" aria-hidden />
              )}
            </motion.li>
          ))}
        </ol>
      </FadeUp>

      {/* Garantías del agente (SLA) */}
      <FadeUp y={24} delay={0.05}>
        <h3 className="titulo-seccion">{t('detail.slaTitle')}</h3>
        <ul className="mt-5 flex flex-col gap-3">
          {sla.map((g, i) => (
            <motion.li
              key={g}
              initial={{ opacity: 0, x: -16 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.08, duration: 0.4, ease: 'easeOut' }}
              className="flex items-start gap-3 text-[0.9375rem] leading-[1.55] text-ink-2"
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-olive/15">
                <Check size={12} className="text-olive" strokeWidth={3} aria-hidden />
              </span>
              {g}
            </motion.li>
          ))}
        </ul>
      </FadeUp>

      {/* Composición */}
      <FadeUp y={24} delay={0.1}>
        <div className="tarjeta flex items-start gap-4 p-5">
          <Celda Icono={Hexagon} tamano={40} />
          <div>
            <h3 className="titulo-ficha">{t('detail.compositionTitle')}</h3>
            <p className="mt-2 text-[0.9375rem] leading-[1.6] text-ink-2">{compositionNote(agent, t)}</p>
          </div>
        </div>
      </FadeUp>
    </div>
  );
}
