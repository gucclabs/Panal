import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { useGSAP } from '@gsap/react';
import { ArrowUpRight } from 'lucide-react';
import Reveal from '@/components/home/Reveal';
import StatBlock from '@/components/StatBlock';
import ArchitectureSection from '@/components/protocol/ArchitectureSection';
import LifecyclePin from '@/components/protocol/LifecyclePin';
import DeepDiveSection from '@/components/protocol/DeepDiveSection';
import DisputesSection from '@/components/protocol/DisputesSection';
import MonadSection from '@/components/protocol/MonadSection';
import BaseSection from '@/components/protocol/BaseSection';
import FaqSection from '@/components/protocol/FaqSection';
import { useTranslation } from 'react-i18next';
import { frase } from '@/i18n/renglones';
import Ambiente from '@/components/piezas/Ambiente';
import Cartel from '@/components/piezas/Cartel';
import Losa, { NombreDeCifra } from '@/components/piezas/Losa';

gsap.registerPlugin(ScrollTrigger, SplitText);

const REDUCED = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const CIFRAS = [
  { value: 2.5, decimals: 1, suffix: '%', etiqueta: 'protocolPage.hero.statFee', pieza: 'moneda' },
  { value: 72, suffix: 'h', etiqueta: 'protocolPage.hero.statRelease', pieza: 'plazo' },
  { value: 2, etiqueta: 'protocolPage.hero.statSignatures', pieza: 'disputa' },
] as const;

/* ============================================================
 * S1 · Hero: "Cómo funciona el panal."
 * ============================================================ */
function ProtocolHero() {
  const { t } = useTranslation();
  const sectionRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      if (REDUCED()) return;

      // Las letras dentro de sus palabras, como en la portada: partidas sueltas
      // (`chars` a secas) el navegador cortaba una palabra por la mitad en un
      // teléfono («Cómo funcion / a»). Y en árabe, urdu, hindi y bengalí, que
      // llevan las letras unidas, palabra a palabra: separadas se desligan.
      const ligada = /^(ar|ur|hi|bn)\b/.test(document.documentElement.lang);
      const split = new SplitText('.proto-h1-line', ligada ? { type: 'words', wordsClass: 'palabra' } : { type: 'words,chars', charsClass: 'palabra' });
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.fromTo('.proto-eyebrow', { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6 })
        .fromTo(
          ligada ? split.words : split.chars,
          { yPercent: 110, rotate: 3, opacity: 0 },
          { yPercent: 0, rotate: 0, opacity: 1, duration: 0.9, ease: 'power4.out', stagger: ligada ? 0.08 : 0.02 },
          '-=0.15',
        )
        .fromTo('.proto-sub', { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8 }, '-=0.45')
        .fromTo(
          '.proto-stat',
          { y: 18, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.6, stagger: 0.08 },
          '-=0.35',
        );

      return () => split.revert();
    },
    { scope: sectionRef },
  );

  return (
    <section ref={sectionRef} className="con-ambiente relative overflow-hidden pb-16 md:pb-20">
      <Ambiente pieza="protocolo" />
      <div className="container-hive relative pt-8 md:pt-16">
        <p className="rotulo proto-eyebrow">
          {t('protocolPage.hero.eyebrow')}
        </p>

        {/* En francés la primera línea es más larga y llegaba hasta el dibujo. */}
        <h1 className="display-xl mt-5 min-[1000px]:max-xl:text-[6.6vw] xl:[&:lang(fr)]:text-[5rem]">
          <span className="proto-h1-line block">{t('protocolPage.hero.title1')}</span>
          <span className="proto-h1-line block">{t('protocolPage.hero.title2')}</span>
        </h1>

        <p className="proto-sub bajada mt-5 max-w-xl">
          {t('protocolPage.hero.sub')}
        </p>

        {/* Las tres reglas que deciden dónde está el dinero, y cuándo se mueve. */}
        <div className="mt-10 grid gap-3 sm:grid-cols-3 md:mt-14">
          {CIFRAS.map(({ pieza, etiqueta, ...cifra }) => (
            <div key={etiqueta} className="proto-stat">
              <Losa pieza={pieza} anchoPieza={112} anchoPiezaMovil={96} clasePieza="w-24 md:w-28" className="h-full md:p-6" pie={<NombreDeCifra>{t(etiqueta)}</NombreDeCifra>}>
                <StatBlock {...cifra} />
              </Losa>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S8 · CTA final
 * ============================================================ */
function FinalCta() {
  const { t } = useTranslation();
  return (
    <div className="bg-paper pb-16 md:pb-24">
      <Reveal className="container-hive">
        <Cartel
          pieza="candado"
          titulo={
            <>
              {frase(t('protocolPage.cta.title1'), t('protocolPage.cta.title2'), t('protocolPage.cta.title3'))}
            </>
          }
          nota="Chain ID 143 · rpc.monad.xyz"
        >
          <Link to="/mercado" className="btn btn-l btn-miel">
            {t('home.hero.ctaMarket')}
          </Link>
          <a href="https://monadvision.com/" target="_blank" rel="noreferrer" className="btn btn-l btn-oro max-sm:px-4 max-sm:text-[0.9375rem]">
            {t('protocolPage.cta.viewContracts')}
            <ArrowUpRight size={18} aria-hidden className="max-sm:hidden" />
          </a>
        </Cartel>
      </Reveal>
    </div>
  );
}

/**
 * /protocolo — Cómo funciona el panal (protocolo.md):
 * S1 hero · S2 arquitectura · S3 ciclo de vida (pin 250vh) · S4 deep-dives ·
 * S5 disputas · S6 Monad · S7 FAQ · S8 CTA final.
 */
export default function Protocolo() {
  const { t, i18n } = useTranslation();
  useEffect(() => {
    const prev = document.title;
    document.title = t('protocolPage.metaTitle');
    return () => {
      document.title = prev;
    };
  }, [t, i18n.language]);

  return (
    <>
      <ProtocolHero />
      <ArchitectureSection />
      <LifecyclePin />
      <DeepDiveSection />
      <DisputesSection />
      <MonadSection />
      <BaseSection />
      <FaqSection />
      <FinalCta />
    </>
  );
}
