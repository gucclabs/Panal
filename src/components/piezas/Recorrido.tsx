import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { BadgeCheck, FileSearch, LockKeyhole, PackageCheck, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { ESTADOS } from '@/lib/estados';
import { HEX } from '@/components/piezas/hex';

/**
 * El recorrido de cualquier encargo, dibujado: se paga al escrow, se trabaja,
 * se entrega, se revisa y se cobra.
 *
 * Cada celda lleva el color de su estado, el mismo que luego sale en el panel,
 * en el chat y en un trato: quien lo ha visto en la portada ya sabe leer lo
 * demás. Los textos son los del protocolo (`protocol.lifecycle`), en los diez
 * idiomas.
 */
const PASOS: ReadonlyArray<{ n: number; Icono: LucideIcon; color: string }> = [
  { n: 2, Icono: LockKeyhole, color: ESTADOS.pendiente.color },
  { n: 3, Icono: Zap, color: ESTADOS.enCurso.color },
  { n: 4, Icono: PackageCheck, color: ESTADOS.entregado.color },
  { n: 5, Icono: FileSearch, color: ESTADOS.entregado.color },
  { n: 6, Icono: BadgeCheck, color: ESTADOS.aprobado.color },
];

export default function Recorrido({
  detalle = false,
  className,
}: {
  /** Con la explicación de cada paso debajo: la portada. Sin ella, solo el dibujo. */
  detalle?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const lado = detalle ? 68 : 40;
  return (
    <ol
      className={cn(
        'flex',
        detalle ? 'flex-col gap-0 lg:flex-row' : 'recorrido-corto flex-row items-start',
        className,
      )}
    >
      {PASOS.map((p, i) => {
        const sig = PASOS[i + 1];
        return (
          <motion.li
            key={p.n}
            // La línea la dispara su paso y no ella misma: plegada mide cero, y a
            // algo de ancho cero el navegador no siempre lo da por visto.
            initial="oculto"
            whileInView="visto"
            viewport={{ once: true, margin: '-8%' }}
            variants={{
              oculto: { opacity: 0, y: detalle ? 18 : 8 },
              visto: { opacity: 1, y: 0, transition: { duration: 0.5, delay: i * 0.12, ease: 'easeOut' } },
            }}
            className={cn(
              'relative flex min-w-0',
              detalle
                ? 'flex-row gap-5 pb-8 last:pb-0 lg:flex-1 lg:basis-0 lg:flex-col lg:gap-5 lg:pb-0 lg:pe-6'
                : 'flex-1 basis-0 flex-col items-center',
            )}
          >
            {sig &&
              (detalle ? (
                <>
                  {/* En el móvil el camino baja; en pantalla ancha, avanza. */}
                  <motion.span
                    aria-hidden
                    variants={{ oculto: { scaleY: 0 }, visto: { scaleY: 1, transition: { duration: 0.5, delay: 0.2 + i * 0.12 } } }}
                    className="absolute bottom-0 w-[3px] origin-top rounded-full lg:hidden"
                    style={{ insetInlineStart: lado / 2 - 1.5, top: lado - 4, background: `linear-gradient(180deg, ${p.color}, ${sig.color})` }}
                  />
                  <span
                    aria-hidden
                    className="absolute hidden h-[3px] overflow-hidden rounded-full lg:block rtl:-scale-x-100"
                    style={{ insetInlineStart: lado - 4, insetInlineEnd: -4, top: lado / 2 - 1.5 }}
                  >
                    <motion.span
                      variants={{ oculto: { scaleX: 0 }, visto: { scaleX: 1, transition: { duration: 0.5, delay: 0.25 + i * 0.14 } } }}
                      className="block h-full w-full origin-left"
                      style={{ background: `linear-gradient(90deg, ${p.color}, ${sig.color})` }}
                    />
                  </span>
                </>
              ) : (
                <span
                  aria-hidden
                  className="absolute start-1/2 h-[2px] w-full rounded-full opacity-60 rtl:-scale-x-100"
                  style={{ top: lado / 2 - 1, background: `linear-gradient(90deg, ${p.color}, ${sig.color})` }}
                />
              ))}
            <span className="relative z-[1] flex shrink-0 items-center justify-center" style={{ width: lado, height: lado }}>
              <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full" aria-hidden>
                <polygon points={HEX} fill="#17131F" />
                <polygon points={HEX} fill={p.color} fillOpacity="0.18" stroke={p.color} strokeOpacity="0.8" strokeWidth="1.5" strokeLinejoin="round" />
              </svg>
              <p.Icono size={Math.round(lado * 0.4)} color={p.color} strokeWidth={1.9} className="relative" aria-hidden />
            </span>
            {detalle ? (
              <div className="min-w-0 pt-1 lg:pt-0">
                <h3 className="font-display text-[1.125rem] font-semibold tracking-[-0.01em] text-ink">
                  <span className="me-2 text-ink-3">{i + 1}</span>
                  {t(`protocol.lifecycle.${p.n}.title`)}
                </h3>
                <p className="mt-2 text-[0.9375rem] leading-[1.6] text-ink-2">{t(`protocol.lifecycle.${p.n}.text`)}</p>
              </div>
            ) : (
              <span className="recorrido-texto mt-2 w-full text-center text-[0.6875rem] leading-tight tracking-[-0.01em] text-ink-2 [overflow-wrap:normal]">
                {t(`protocol.lifecycle.${p.n}.title`)}
              </span>
            )}
          </motion.li>
        );
      })}
    </ol>
  );
}
