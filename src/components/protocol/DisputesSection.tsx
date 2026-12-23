import { Fragment, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { ArrowRight } from 'lucide-react';
import Reveal, { WordReveal } from '@/components/home/Reveal';
import SectionHeader from '@/components/SectionHeader';
import { useTranslation } from 'react-i18next';
import Frase from '@/components/piezas/Frase';
import Pieza from '@/components/piezas/Pieza';

gsap.registerPlugin(ScrollTrigger);

const REDUCED = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** De la disputa al reparto. Los colores son los de los estados: teja, y blanco cuando ya se cobró. */
const DISPUTE_STEPS = [
  { n: 1, title: 'disputes.1.title', text: 'disputes.1.text', pieza: 'disputa', color: '#EE8E67' },
  { n: 2, title: 'disputes.2.title', text: 'disputes.2.text', pieza: 'revision', color: '#E29A2E' },
  { n: 3, title: 'disputes.3.title', text: 'disputes.3.text', pieza: 'moneda', color: '#E29A2E' },
  { n: 4, title: 'disputes.4.title', text: 'disputes.4.text', pieza: 'pago', color: '#F4EFE6' },
] as const;

/** S5 · Qué pasa cuando algo falla: cuatro pasos, cada uno con su color, y quién decide. */
export default function DisputesSection() {
  const { t } = useTranslation();
  const flowRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = flowRef.current;
      if (!el || REDUCED()) return;
      const tl = gsap.timeline({
        defaults: { ease: 'power3.out' },
        scrollTrigger: { trigger: el, start: 'top 78%', once: true },
      });
      tl.fromTo(
        el.querySelectorAll('.dispute-card'),
        { opacity: 0, y: 32 },
        { opacity: 1, y: 0, duration: 0.7, stagger: 0.12 },
      ).fromTo(
        el.querySelectorAll('.dispute-arrow'),
        { opacity: 0, scaleX: 0 },
        { opacity: 1, scaleX: 1, duration: 0.45, stagger: 0.1 },
        '-=0.5',
      );
    },
    { scope: flowRef },
  );

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <SectionHeader
          eyebrow={t('disputes.eyebrow')}
          title={
            <WordReveal>
              <Frase partes={[t('disputes.title'), t('disputes.titleEm')]} />
            </WordReveal>
          }
        />

        <div ref={flowRef} className="mt-10 flex flex-col gap-4 lg:flex-row lg:items-stretch lg:gap-0">
          {DISPUTE_STEPS.map((step, i) => (
            <Fragment key={step.n}>
              {/* El reparto a partes iguales, solo en fila: en columna, con
                  `basis-0`, las tarjetas se quedaban sin altura. */}
              <div className="dispute-card tarjeta flex overflow-hidden lg:flex-1 lg:basis-0 lg:flex-col">
                <div className="flex w-28 shrink-0 items-center justify-center border-s-[5px] bg-[#1E1A15] py-4 lg:h-44 lg:w-full lg:border-s-0 lg:border-t-[5px]" style={{ borderColor: step.color }}>
                  <Pieza nombre={step.pieza} ancho={140} anchoMovil={80} className="w-20 lg:w-[8.25rem]" />
                </div>
                <div className="min-w-0 flex-1 p-5">
                  <h3 className="titulo-ficha text-[1.125rem]">
                    <span className="ordinal">{step.n}.</span> {t(step.title)}
                  </h3>
                  <p className="texto-ficha mt-1.5 text-ink">{t(step.text)}</p>
                </div>
              </div>
              {i < DISPUTE_STEPS.length - 1 && (
                <div className="dispute-arrow flex items-center justify-center py-1 text-ink-3 lg:px-2 lg:py-0" aria-hidden>
                  <ArrowRight size={24} strokeWidth={2.6} className="text-honey max-lg:rotate-90 lg:rtl:-scale-x-100" />
                </div>
              )}
            </Fragment>
          ))}
        </div>

        <Reveal className="mt-10">
          <div className="flex max-w-3xl items-center gap-4">
            <Pieza nombre="agente" ancho={80} className="w-16 shrink-0" />
            <p className="texto-ficha text-ink-2">
              {t('disputes.note')}
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
