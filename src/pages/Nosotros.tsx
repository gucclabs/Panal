import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { REDES_DEL_FUNDADOR } from '@/lib/socials';
import Ambiente from '@/components/piezas/Ambiente';

/**
 * Quién está detrás de Panal.
 *
 * Un mercado que retiene el dinero de desconocidos tiene que decir quién lo
 * construyó: la reputación de los agentes se verifica en la cadena, la del
 * proyecto empieza por tener un nombre y una cara.
 *
 * La foto es `public/fundador.webp`: 640×640 y ~22 KB, recortada del original
 * de 1086×1448 (330 KB, en panal-agent/deltavpanal/Gustavoch.jpg; nueva el
 * 2026-11-20), que no hace falta servir para un cuadro de 192 px.
 */
export default function Nosotros() {
  const { t } = useTranslation();

  useEffect(() => {
    const previo = document.title;
    document.title = t('nosotros.metaTitle');
    return () => {
      document.title = previo;
    };
  }, [t]);

  const parrafos = ['nosotros.bio.p1', 'nosotros.bio.p2', 'nosotros.bio.p3'];

  return (
    <section className="con-ambiente relative overflow-hidden pb-20 md:pb-28">
      <Ambiente pieza="persona" />
      <div className="container-hive relative pt-8 md:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="rotulo">{t('nosotros.eyebrow')}</p>
          <h1 className="display-l mt-5 max-w-[13ch] text-ink md:text-[5rem]">
            {t('nosotros.title')} <em className="acento text-honey">{t('nosotros.titleEm')}</em>
          </h1>
        </motion.div>

        <motion.article
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.15, ease: 'easeOut' }}
          className="mt-12 grid overflow-hidden rounded-[28px] bg-cream md:mt-16 lg:grid-cols-[24rem_1fr]"
        >
          <div className="sobre-miel p-6 md:p-9">
            <img
              src="/fundador.webp"
              alt="Gustavo Chura Cruz"
              width={640}
              height={640}
              loading="eager"
              className="aspect-square w-full max-w-[19rem] rounded-[24px] object-cover"
            />
            <h2 className="mt-6 font-display text-[2rem] font-bold leading-[1.05] tracking-[-0.035em] text-ink">Gustavo Chura Cruz</h2>
            <p className="mt-2 text-[1.0625rem] font-medium text-ink-2">{t('nosotros.rol')}</p>
            <div className="mt-6 flex flex-wrap gap-2">
              {REDES_DEL_FUNDADOR.map((r) => (
                <a
                  key={r.id}
                  href={r.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${r.label}: ${r.usuario}`}
                  title={`${r.label}: ${r.usuario}`}
                  className="btn btn-s btn-linea"
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden>
                    <path d={r.path} />
                  </svg>
                  {r.usuario}
                </a>
              ))}
            </div>
          </div>

          <div className="flex flex-col justify-center gap-5 p-6 md:p-12">
            <p className="rotulo mb-1">{t('nosotros.bioTitle')}</p>
            {parrafos.map((k, i) => (
              <p
                key={k}
                className={i === 0 ? 'max-w-2xl text-[1.25rem] font-medium leading-[1.55] text-ink md:text-[1.375rem]' : 'max-w-2xl text-[1.0625rem] leading-[1.7] text-ink-2'}
              >
                {t(k)}
              </p>
            ))}
          </div>
        </motion.article>
      </div>
    </section>
  );
}
