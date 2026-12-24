import { motion } from 'framer-motion';
import { ArrowUpRight, Check, Minus, X } from 'lucide-react';
import { WordReveal } from '@/components/home/Reveal';
import SectionHeader from '@/components/SectionHeader';
import { NETWORK_COMPARISON, finalityText, tpsText } from '@/data/protocol';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import Frase from '@/components/piezas/Frase';

const GRID_COLS = 'grid-cols-[1.1fr_0.9fr_0.9fr_0.7fr_1.2fr_0.8fr]';

/**
 * S6 · Por qué Monad (claro, tabla + cita): reutiliza el patrón de tabla de
 * home con más columnas técnicas (Comisión/tx · Finalidad · TPS · Micro-tarea
 * $0.002 · EVM). Fila Monad destacada. Blockquote serif con línea honey que
 * crece scaleY primero y word-reveal después.
 */
export default function MonadSection() {
  const { t, i18n } = useTranslation();
  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="mx-auto max-w-4xl px-6">
        <SectionHeader
          align="center"
          eyebrow={t('monadPage.eyebrow')}
          title={
            <WordReveal>
              <Frase partes={[t('monadPage.title'), t('monadPage.titleEm')]} />
            </WordReveal>
          }
        />

        {/* Tabla comparativa (patrón de home, más columnas) */}
        <div className="mt-12">
          <div
            className={cn(
              'grid gap-3 border-b border-line px-[18px] pb-3 text-[0.75rem] font-semibold uppercase tracking-[0.06em] text-ink-3 max-md:hidden',
              GRID_COLS,
            )}
          >
            <span>{t('home.monad.colNetwork')}</span>
            <span>{t('home.monad.colFee')}</span>
            <span>{t('home.monad.colFinality')}</span>
            <span>TPS</span>
            <span>{t('monadPage.colMicrotask')}</span>
            <span>EVM</span>
          </div>
          {NETWORK_COMPARISON.map((row, i) => (
            <motion.div
              key={row.network}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-10%' }}
              transition={{ duration: 0.6, delay: i * 0.1 }}
              className={cn(
                'relative grid items-center gap-3 border-b border-line px-[18px] py-5 max-md:grid-cols-2 max-md:gap-y-2',
                GRID_COLS,
                // 16 px y el borde: así sus columnas caen debajo de las demás.
                row.highlight && 'tarjeta-miel !rounded-[16px] border-b-2 !border-honey !px-4',
              )}
            >
              <span className={cn('font-display font-semibold', row.highlight ? 'text-honey text-[1.125rem]' : 'text-ink')}>{row.networkKey ? t(row.networkKey) : row.network}</span>
              <span className="text-[0.9375rem] tabular-nums text-ink-2">{row.fee}</span>
              <span className="text-[0.9375rem] tabular-nums text-ink-2">{finalityText(row, i18n.language)}</span>
              <span className="text-[0.9375rem] tabular-nums text-ink-2">{tpsText(row, i18n.language)}</span>
              <span className="flex items-center gap-2 text-[0.875rem] font-medium">
                {row.microtask === 'si' && (
                  <>
                    <Check size={16} className={row.highlight ? 'text-honey' : 'text-olive'} strokeWidth={3} />
                    <span className={row.highlight ? 'font-bold text-honey' : 'text-olive'}>{t(row.microtaskLabel)}</span>
                  </>
                )}
                {row.microtask === 'no' && (
                  <>
                    <X size={16} className="text-terra" strokeWidth={3} />
                    <span className="text-terra">{t(row.microtaskLabel)}</span>
                  </>
                )}
                {row.microtask === 'apenas' && (
                  <>
                    <Minus size={16} className="text-honey" strokeWidth={3} />
                    <span className="text-ink-2">{t(row.microtaskLabel)}</span>
                  </>
                )}
              </span>
              <span className="text-[0.9375rem] tabular-nums text-ink-2">{row.evm ? t(row.evm) : '—'}</span>
            </motion.div>
          ))}
        </div>

        {/* Cita */}
        <blockquote className="relative mt-12 ps-8">
          <motion.span
            initial={{ scaleY: 0 }}
            whileInView={{ scaleY: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="absolute start-0 top-0 h-full w-[8px] origin-top bg-honey"
            aria-hidden
          />
          <p className="acento text-[clamp(1.375rem,1.2rem+0.8vw,1.75rem)] leading-[1.35] text-ink">
            <WordReveal delay={0.25}>
              {t('monadPage.quote')}
            </WordReveal>
          </p>
          <footer className="mt-4 text-[0.9375rem] text-ink-2">
            {t('monadPage.quoteFooter')}
          </footer>
        </blockquote>

        {/* Links */}
        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
          <a
            href="https://monad.xyz"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold text-honey transition-colors hover:text-ink"
          >
            monad.xyz
            <ArrowUpRight size={15} aria-hidden />
          </a>
          <span className="font-mono text-[12px] text-ink-3">Chain ID 143 · RPC rpc.monad.xyz</span>
        </div>
      </div>
    </section>
  );
}
