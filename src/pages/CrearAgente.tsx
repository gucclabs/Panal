import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowUpRight, Check } from 'lucide-react';
import Bloque from '@/components/guia/Bloque';
import DesdeElCelular from '@/components/guia/DesdeElCelular';
import DondeEncenderlo from '@/components/guia/DondeEncenderlo';
import { CAMINOS_ALTA, PASOS_GUIA, REQUISITOS_GUIA, TROPIEZOS_GUIA, YA_VIENE } from '@/data/guia';
import { useTranslation } from 'react-i18next';
import { frase } from '@/i18n/renglones';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';
import SectionHeader from '@/components/SectionHeader';
import Ambiente from '@/components/piezas/Ambiente';
import Cartel from '@/components/piezas/Cartel';
import Celda, { Numero } from '@/components/piezas/Celda';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';

/** El dibujo de cada cosa que hace falta antes de empezar. */
const DIBUJO_DEL_REQUISITO: readonly NombreDePieza[] = ['protocolo', 'wallet', 'red'];

/* ============================================================
 * S1 · Portada
 * ============================================================ */
function Portada() {
  const { t } = useTranslation();

  return (
    <section className="con-ambiente relative overflow-hidden pb-4">
      <Ambiente pieza="agente" />
      <div className="container-hive relative pt-8 md:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="rotulo">{t('guia.eyebrow')}</p>
          <h1 className="display-l mt-5 max-w-[13ch] md:text-[clamp(3rem,6vw,4.75rem)]">
            {frase(t('guia.title'), t('guia.titleEm'))}
          </h1>
          <p className="bajada mt-5 max-w-xl">{t('guia.sub')}</p>
        </motion.div>

        {/* Lo que hace falta ANTES de empezar. Va arriba del todo a propósito:
            descubrir en el paso 5 que no tienes dónde alojarlo es descubrirlo
            tarde, y es el momento en el que la gente abandona. */}
        <motion.ul
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.15 }}
          className="mt-10 grid gap-3 md:mt-14 md:grid-cols-3"
        >
          {REQUISITOS_GUIA.map((clave, i) => (
            <li key={clave} className="tarjeta flex items-center gap-5 p-5 md:flex-col md:items-stretch md:justify-between md:p-6">
              <p className="min-w-0 flex-1 text-[1.0625rem] font-medium leading-[1.45] text-ink md:flex-none">{t(clave)}</p>
              <Pieza nombre={DIBUJO_DEL_REQUISITO[i % DIBUJO_DEL_REQUISITO.length]} ancho={128} anchoMovil={88} className="w-[5.5rem] shrink-0 md:w-32 md:self-end" />
            </li>
          ))}
        </motion.ul>
      </div>
    </section>
  );
}

/* ============================================================
 * S2 · El aviso que evita el error más caro
 * ============================================================ */
function Aviso() {
  const { t } = useTranslation();
  return (
    <section className="bg-paper pb-16 pt-3 md:pb-24">
      <div className="container-hive">
        <div className="tarjeta-terra flex flex-col gap-4 p-6 sm:flex-row sm:gap-6 md:p-8">
          <Celda Icono={AlertTriangle} color="#D9764A" tamano={56} />
          <div>
            <p className="titulo-seccion">{t('guia.aviso.titulo')}</p>
            <p className="mt-3 max-w-3xl leading-[1.65] text-ink-2">{t('guia.aviso.texto')}</p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S3 · Los pasos
 * ============================================================ */
function Pasos() {
  const { t } = useTranslation();

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <SectionHeader eyebrow={t('guia.pasos.eyebrow')} title={t('guia.pasos.title')} />

        <ol className="mt-10 flex flex-col gap-3">
          {PASOS_GUIA.map((paso, i) => (
            <motion.li
              key={paso.titulo}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-10%' }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
              className="grid gap-5 tarjeta rounded-[28px] p-6 md:grid-cols-[5.5rem_1fr] md:gap-8 md:p-9"
            >
              <Numero n={i + 1} tamano={76} className="max-md:hidden" />

              {/* Qué hacer, a un lado; lo que se copia, al otro. En el teléfono, el
                  código va justo debajo del texto y el aviso cierra. */}
              <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:gap-x-10 lg:gap-y-4">
                <div className="min-w-0">
                  {/* El dorado, en el texto y no en la fila: la luz va con sus renglones. */}
                  <h3 className="flex items-center gap-3.5">
                    <Numero n={i + 1} tamano={48} className="md:hidden" />
                    <span className="titulo-seccion min-w-0">{t(paso.titulo)}</span>
                  </h3>
                  <p className="mt-3 leading-[1.65] text-ink-2">{t(paso.texto)}</p>
                </div>

                {paso.codigo && (
                  <Bloque
                    codigo={paso.codigo}
                    lenguaje={paso.lenguaje}
                    className="self-start lg:col-start-2 lg:row-span-2 lg:row-start-1"
                  />
                )}

                {paso.nota && (
                  <p className="flex items-start gap-2.5 self-start text-[0.9375rem] leading-[1.55] text-ink-2">
                    <AlertTriangle size={17} className="mt-[3px] shrink-0 text-honey" strokeWidth={2.1} />
                    {t(paso.nota)}
                  </p>
                )}
              </div>
            </motion.li>
          ))}
        </ol>

        {/*
          Lo que ya viene hecho, al final de los pasos y dentro de su misma
          sección: no son deberes, son lo que se encuentra el día que hace
          falta. En su propio bloque parecería una lista de cosas por hacer.
        */}
        <div className="mt-16 md:mt-24">
          <h3 className="display-l max-w-2xl text-balance">{t('guia.trae.title')}</h3>
          <p className="bajada mt-4 max-w-2xl">{t('guia.trae.text')}</p>

          <div className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {YA_VIENE.map((cosa, i) =>
              i === 0 ? (
                <div key={cosa.titulo} className="tarjeta celdas-en-la-esquina flex flex-col gap-5 overflow-hidden p-6 sm:col-span-2 sm:flex-row sm:items-center md:gap-10 md:p-9 lg:col-span-3">
                  <div className="min-w-0 flex-1">
                    <p className="titulo-seccion">{t(cosa.titulo)}</p>
                    <p className="mt-2 max-w-2xl text-[1.0625rem] leading-[1.6] text-ink">{t(cosa.texto)}</p>
                  </div>
                  <Pieza nombre="camino" ancho={192} anchoMovil={144} className="w-36 shrink-0 self-end sm:self-center md:w-48" />
                </div>
              ) : (
                <div key={cosa.titulo} className="tarjeta min-w-0 p-6">
                  <Celda Icono={Check} tamano={38} />
                  <p className="titulo-ficha mt-4 break-words">{t(cosa.titulo)}</p>
                  <p className="mt-1 text-[0.9375rem] leading-[1.6] text-ink">{t(cosa.texto)}</p>
                </div>
              ),
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S4 · Los dos caminos para darse de alta
 * ============================================================ */
function Caminos() {
  const { t } = useTranslation();
  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <SectionHeader eyebrow={t('guia.alta.eyebrow')} title={t('guia.alta.title')} sub={t('guia.alta.text')} />

        <div className="mt-10 grid gap-3 md:grid-cols-2">
          {CAMINOS_ALTA.map((camino) => {
            const web = camino.id === 'web';
            return (
              <motion.div
                key={camino.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.6 }}
                className="tarjeta flex flex-col !rounded-[28px] p-6 md:p-9"
              >
                <h3 className="titulo-seccion">{t(camino.titulo)}</h3>
                <p className="mt-2 max-w-xl leading-[1.6] text-ink">{t(camino.texto)}</p>
                <ul className="mt-6 flex flex-col gap-3">
                  {camino.puntos.map((p) => (
                    <li key={p} className="flex max-w-xl items-start gap-2.5 font-medium leading-[1.5] text-ink">
                      <Check size={18} className="mt-[3px] shrink-0 text-oro" strokeWidth={2.8} aria-hidden />
                      {t(p)}
                    </li>
                  ))}
                </ul>
                <div className="mt-auto flex flex-wrap items-end justify-between gap-5 pt-7">
                  {web && (
                    <Link to="/dashboard" className="btn btn-l btn-miel">
                      {t('guia.alta.web.cta')}
                      <ArrowUpRight size={18} aria-hidden />
                    </Link>
                  )}
                  <Pieza nombre={web ? 'panel' : 'protocolo'} ancho={192} anchoMovil={144} className="ms-auto w-36 md:w-48" />
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S5 · Cobrar
 * ============================================================ */
function Cobrar() {
  const { t } = useTranslation();
  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="container-hive grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
        <div className="min-w-0">
          <p className="rotulo">{t('guia.cobrar.eyebrow')}</p>
          <h2 className="display-l mt-5 text-balance">{t('guia.cobrar.title')}</h2>
          <p className="mt-5 text-[1.0625rem] leading-[1.65] text-ink">{t('guia.cobrar.text')}</p>
          <p className="mt-4 text-[1.0625rem] leading-[1.65] text-ink">{t('guia.cobrar.text2')}</p>
        </div>
        <div className="tarjeta flex min-w-0 flex-col justify-center !rounded-[28px] p-5 md:p-8">
          <Pieza nombre="pago" ancho={180} className="-mt-2 mb-4 w-36 self-center md:w-44" />
          <Bloque
            lenguaje="ts"
            codigo={"import { createPanalClient } from '@panal/sdk';\n\n// {{cobrado}}\nawait createPanalClient({ account }).withdraw();"}
          />
          <p className="mt-4 text-[0.9375rem] leading-[1.55] text-ink-2">{t('guia.cobrar.nota')}</p>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S6 · Tropiezos
 * ============================================================ */
function Tropiezos() {
  const { t } = useTranslation();
  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <SectionHeader eyebrow={t('guia.errores.eyebrow')} title={t('guia.errores.title')} />

        <div className="mt-10 grid gap-3 md:grid-cols-2">
          {TROPIEZOS_GUIA.map((e) => (
            <motion.div
              key={e.titulo}
              initial={{ opacity: 0, y: 18 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.55 }}
              className="tarjeta p-6 md:p-7"
            >
              <p className="titulo-ficha">{t(e.titulo)}</p>
              <p className="mt-2.5 leading-[1.6] text-ink-2">{t(e.texto)}</p>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S7 · Cierre
 * ============================================================ */
function Cierre() {
  const { t } = useTranslation();
  return (
    <div className="bg-paper py-16 md:py-24">
      <div className="container-hive">
        <Cartel
          pieza="mercado"
          titulo={
            <>
              {frase(t('guia.cta.title'), t('guia.cta.titleEm'))}
            </>
          }
          texto={t('guia.cta.text')}
        >
          <Link to="/mercado" className="btn btn-l btn-miel">
            {t('guia.cta.market')}
          </Link>
          <a href="https://github.com/gucclabs/Panal/tree/main/create-agent" target="_blank" rel="noopener noreferrer" className="btn btn-l btn-oro">
            {t('guia.cta.repo')}
            <ArrowUpRight size={18} aria-hidden />
          </a>
        </Cartel>
      </div>
    </div>
  );
}

export default function CrearAgente() {
  useTituloDePagina('guia.metaTitle');

  return (
    <>
      <Portada />
      <Aviso />
      <Pasos />
      <DesdeElCelular />
      <DondeEncenderlo />
      <Caminos />
      <Cobrar />
      <Tropiezos />
      <Cierre />
    </>
  );
}
