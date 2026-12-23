import { useRef } from 'react';
import * as AccordionPrimitive from '@radix-ui/react-accordion';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { Plus } from 'lucide-react';
import { WordReveal } from '@/components/home/Reveal';
import SectionHeader from '@/components/SectionHeader';
import { FAQ_ITEMS } from '@/data/protocol';
import { useTranslation } from 'react-i18next';

gsap.registerPlugin(ScrollTrigger);

const REDUCED = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * S7 · FAQ (claro): contenedor estrecho, acordeón Radix con hairlines.
 * Apertura con height animado (.3s) e icono Plus que rota 45°. Items entran
 * con stagger .06.
 */
export default function FaqSection() {
  const { t } = useTranslation();
  const listRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      const el = listRef.current;
      if (!el || REDUCED()) return;
      gsap.fromTo(
        Array.from(el.children),
        { opacity: 0, y: 20 },
        {
          opacity: 1,
          y: 0,
          duration: 0.6,
          ease: 'power3.out',
          stagger: 0.06,
          scrollTrigger: { trigger: el, start: 'top 82%', once: true },
        },
      );
    },
    { scope: listRef },
  );

  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="mx-auto max-w-3xl px-6">
        <SectionHeader
          align="center"
          eyebrow="FAQ"
          title={
            <WordReveal>
              {t('faq.title')} <em className="acento text-honey">{t('faq.titleEm')}</em>
            </WordReveal>
          }
        />

        <AccordionPrimitive.Root
          ref={listRef}
          type="single"
          collapsible
          className="tarjeta mt-8 divide-y divide-line px-5 md:px-7"
        >
            {FAQ_ITEMS.map((item, i) => (
              <AccordionPrimitive.Item key={item.q} value={`faq-${i}`}>
                <AccordionPrimitive.Header className="flex">
                  <AccordionPrimitive.Trigger className="group flex flex-1 items-center justify-between gap-4 py-5 text-start font-display text-[1.125rem] font-bold leading-snug tracking-[-0.02em] text-ink transition-colors hover:text-honey md:text-[1.25rem]">
                    <span>{t(item.q)}</span>
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-grafito text-ink transition-colors duration-300 group-data-[state=open]:bg-honey group-data-[state=open]:text-[#17130E]">
                      <Plus
                        size={19}
                        strokeWidth={2.6}
                        aria-hidden
                        className="transition-transform duration-300 group-data-[state=open]:rotate-45"
                      />
                    </span>
                  </AccordionPrimitive.Trigger>
                </AccordionPrimitive.Header>
                <AccordionPrimitive.Content className="overflow-hidden data-[state=closed]:animate-[accordion-up_0.3s_ease-out] data-[state=open]:animate-[accordion-down_0.3s_ease-out]">
                  <p className="pb-6 pe-12 text-[1rem] leading-[1.65] text-ink-2">{t(item.a)}</p>
                </AccordionPrimitive.Content>
              </AccordionPrimitive.Item>
            ))}
        </AccordionPrimitive.Root>
      </div>
    </section>
  );
}
