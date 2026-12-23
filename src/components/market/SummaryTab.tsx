import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { FadeUp } from '@/components/market/motion';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { compositionNote, slaGuarantees, workSteps } from '@/components/market/detail-data';
import type { Agent } from '@/data/agents';
import Frase from '@/components/piezas/Frase';

/**
 * Tab Resumen (agente.md S3): Cómo trabaja (3 pasos), Garantías SLA y
 * Composición. Las Insignias van en la columna lateral (InsigniasCard).
 */
export default function SummaryTab({ agent }: { agent: Agent }) {
  const { t } = useTranslation();
  const steps = workSteps(agent, t);
  const sla = slaGuarantees(agent, t);
  /** Se describe el encargo, trabaja quien trabaja, y llega la entrega. */
  const dibujos: NombreDePieza[] = ['archivo', agent.type === 'humano' ? 'persona' : 'agente', 'entrega'];

  return (
    <div className="flex flex-col gap-12">
      {/* Cómo trabaja — tres pasos, con los mismos dibujos que en la portada */}
      <FadeUp y={24}>
        <h3 className="titulo-seccion"><Frase texto={t('detail.howItWorks')} /></h3>
        <ol className="mt-5 grid gap-3 md:grid-cols-3 md:gap-4">
          {steps.map((step, i) => (
            <motion.li
              key={step}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1, duration: 0.5, ease: 'easeOut' }}
              className="tarjeta relative flex items-center gap-4 p-4 md:flex-col md:items-start md:gap-4 md:p-5"
            >
              <Pieza nombre={dibujos[i]} ancho={112} className="w-20 shrink-0 md:w-28" />
              <p className="texto-ficha font-medium text-ink-2">
                <span className="me-1.5 text-[1rem] font-semibold tabular-nums text-honey">{i + 1}</span>
                {step}
              </p>
            </motion.li>
          ))}
        </ol>
      </FadeUp>

      {/* Garantías del agente (SLA) */}
      <FadeUp y={24} delay={0.05}>
        <div className="tarjeta flex flex-col gap-5 p-6 md:flex-row md:items-center md:gap-8 md:p-7">
          <Pieza nombre="escudo" ancho={150} className="w-24 shrink-0 md:w-36" />
          <div className="min-w-0">
            <h3 className="titulo-seccion">{t('detail.slaTitle')}</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {sla.map((g, i) => (
                <motion.li
                  key={g}
                  initial={{ opacity: 0, x: -16 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: i * 0.08, duration: 0.4, ease: 'easeOut' }}
                  className="con-icono gap-3 text-[0.9375rem] leading-[1.55] text-ink-2"
                >
                  <Check size={18} className="text-olive" strokeWidth={3.2} aria-hidden />
                  {g}
                </motion.li>
              ))}
            </ul>
          </div>
        </div>
      </FadeUp>

      {/* Composición */}
      <FadeUp y={24} delay={0.1}>
        <div className="tarjeta flex items-center gap-5 p-5 md:p-6">
          <Pieza nombre={agent.acceptsSubcontracting ? 'red' : 'candado'} ancho={96} className="w-20 shrink-0 md:w-24" />
          <div className="min-w-0">
            <h3 className="titulo-ficha">{t('detail.compositionTitle')}</h3>
            <p className="texto-ficha mt-1.5 text-ink-2">{compositionNote(agent, t)}</p>
          </div>
        </div>
      </FadeUp>
    </div>
  );
}
