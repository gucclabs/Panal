import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Check, Hexagon } from 'lucide-react';
import { ESPERA_2027, MESES_RUTA, PASOS_PLAY, ROADMAP_URL } from '@/data/hoja-de-ruta';
import { useAgentesRegistrados, useIndexStats } from '@/lib/indexer';
import { cn } from '@/lib/utils';
import SectionHeader from '@/components/SectionHeader';
import Ambiente from '@/components/piezas/Ambiente';
import Cartel from '@/components/piezas/Cartel';
import Celda, { Numero } from '@/components/piezas/Celda';
import Losa, { type FondoDeLosa } from '@/components/piezas/Losa';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { ESTADOS } from '@/lib/estados';

/* ============================================================
 * S1 · Portada
 * ============================================================ */
function Portada() {
  const { t } = useTranslation();

  return (
    <section className="con-ambiente relative overflow-hidden pb-14 md:pb-20">
      <Ambiente pieza="camino" />
      <div className="container-hive relative pt-8 md:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="rotulo">{t('hoja.eyebrow')}</p>
          <h1 className="display-l mt-5 max-w-[14ch] text-ink md:text-[5rem]">
            {t('hoja.title')} <em className="acento text-honey">{t('hoja.titleEm')}</em>
          </h1>
          <p className="mt-6 max-w-xl text-[1.1875rem] font-medium leading-[1.55] text-ink">{t('hoja.sub')}</p>
          <p className="mt-4 max-w-xl leading-[1.65] text-ink-2">{t('hoja.intro')}</p>

          <a href={ROADMAP_URL} target="_blank" rel="noreferrer" className="btn btn-linea mt-8">
            {t('hoja.verRepo')}
            <ArrowUpRight size={17} strokeWidth={2.2} aria-hidden />
          </a>
        </motion.div>
      </div>
    </section>
  );
}

/* ============================================================
 * S2 · Los números de hoy
 *
 * Se leen del indexador al abrir la página en vez de ir escritos aquí. Una
 * hoja de ruta que arranca de una cifra a mano envejece el día que alguien
 * contrata a alguien, y esta empieza justamente diciendo que el mercado está
 * vacío: si eso deja de ser verdad, tiene que verse solo.
 * ============================================================ */
function Hoy() {
  const { t } = useTranslation();
  const { stats, loading } = useIndexStats();
  const registrados = useAgentesRegistrados();

  const diasACero = stats ? stats.daily30.filter((d) => d.events === 0).length : null;

  const cifras: Array<{ valor: number | null; etiqueta: string; fondo: FondoDeLosa; pieza: NombreDePieza }> = [
    // `totals.agents` NO son los registrados: indexer-http.ts lo calcula como
    // `agentStats().length`, o sea direcciones con actividad, y ahi entra quien
    // paga. Salian 14 bajo el rotulo «agentes registrados» cuando el registro
    // tiene 13. `byType.AgentRegistered` cuenta los eventos de registro, que es
    // justo lo que devuelve `getAgentCount()` en la cadena. Los de Monad: con
    // Base, el total de las dos contaría dos veces a quien está en las dos.
    { valor: registrados, etiqueta: 'hoja.hoy.agentes', fondo: 'miel', pieza: 'agente' },
    { valor: stats?.totals.tasks ?? null, etiqueta: 'hoja.hoy.encargos', fondo: 'negro', pieza: 'archivo' },
    { valor: stats?.totals.completed ?? null, etiqueta: 'hoja.hoy.completados', fondo: 'carbon', pieza: 'revision' },
    { valor: diasACero, etiqueta: 'hoja.hoy.diasACero', fondo: 'carbon', pieza: 'plazo' },
  ];

  return (
    <section className="bg-paper pb-16 md:pb-24">
      <div className="container-hive">
        <SectionHeader eyebrow={t('hoja.hoy.eyebrow')} title={t('hoja.hoy.title')} />

        <dl className="mt-9 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cifras.map((c) => (
            <Losa key={c.etiqueta} fondo={c.fondo} pieza={c.pieza} anchoPieza={112} clasePieza="md:w-28" className="min-h-[11.5rem] md:min-h-[14rem] md:[--p:1.5rem]">
              <dd className="stat-number tabular-nums text-ink">{c.valor === null ? (loading ? '·' : '—') : c.valor}</dd>
              <dt className="mt-2 max-w-[15ch] text-[0.9375rem] font-medium leading-snug text-ink-2">{t(c.etiqueta)}</dt>
            </Losa>
          ))}
        </dl>

        <p className="mt-5 max-w-2xl text-[0.875rem] leading-[1.6] text-ink-3">
          {stats === null && !loading ? t('hoja.hoy.sinDatos') : t('hoja.hoy.fuente')}
        </p>
      </div>
    </section>
  );
}

/* ============================================================
 * S3 · El diagnóstico
 *
 * Va antes que el plan y no después: los cuatro meses solo se entienden si
 * primero se acepta de qué son la respuesta.
 * ============================================================ */
function Diagnostico() {
  const { t } = useTranslation();

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive grid gap-8 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <h2 className="display-l text-balance text-ink">{t('hoja.diagnostico.title')}</h2>
        <div>
          <p className="text-[1.0625rem] leading-[1.7] text-ink-2">{t('hoja.diagnostico.p1')}</p>
          <p className="mt-4 text-[1.0625rem] leading-[1.7] text-ink-2">{t('hoja.diagnostico.p2')}</p>
          {/* Cómo está el diagnóstico hoy, con fecha: los dos párrafos de arriba son de septiembre. */}
          <p className="bloque-negro mt-7 rounded-[24px] p-6 text-[1.0625rem] font-medium leading-[1.6] md:p-7">{t('hoja.diagnostico.p3')}</p>
        </div>
      </div>
    </section>
  );
}

/** El color y el dibujo de cada mes: amarillo y negro, uno y otro. */
const VISTA_DEL_MES: ReadonlyArray<{ fondo: string; pieza: NombreDePieza }> = [
  { fondo: 'sobre-miel', pieza: 'pago' },
  { fondo: 'sobre-negro', pieza: 'agente' },
  { fondo: 'sobre-miel', pieza: 'red' },
  { fondo: 'sobre-negro', pieza: 'panel' },
];

/* ============================================================
 * S4 · Los cuatro meses
 * ============================================================ */
function Meses() {
  const { t } = useTranslation();

  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="container-hive">
        <SectionHeader eyebrow={t('hoja.meses.eyebrow')} title={t('hoja.meses.title')} />

        {/* La regla que hace presentable el 1 de enero. Va aquí arriba porque
            se aplica a los cuatro meses, no a uno. */}
        <div className="mt-8 max-w-3xl rounded-[24px] bg-cream p-6 md:p-7">
          <p className="titulo-ficha">{t('hoja.regla.title')}</p>
          <p className="mt-2 leading-[1.65] text-ink-2">{t('hoja.regla.text')}</p>
        </div>

        <ol className="mt-10 flex flex-col gap-4 md:gap-5">
          {MESES_RUTA.map((m, i) => (
            <motion.li
              key={m.clave}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-10%' }}
              transition={{ duration: 0.6, ease: 'easeOut' }}
              className="grid overflow-clip rounded-[28px] bg-cream lg:grid-cols-[19rem_1fr]"
            >
              {/* El mes, en su bloque de color: se lee de lejos, y acompaña al texto
                  mientras se baja por un mes largo. */}
              <div className={cn('p-6 md:p-8', VISTA_DEL_MES[i % VISTA_DEL_MES.length].fondo)}>
                <div className="flex items-start justify-between gap-4 lg:sticky lg:top-28 lg:block">
                  <div>
                    <span className="block font-display text-[4.5rem] font-bold leading-[0.8] tracking-[-0.06em] lg:text-[7rem]" aria-hidden>
                      {i + 1}
                    </span>
                    <h3 className="mt-5 font-display text-[1.75rem] font-bold leading-[1.05] tracking-[-0.03em] text-ink">{t(m.nombre)}</h3>
                    <p className="mt-2 text-[0.9375rem] font-medium leading-snug text-ink-2">{t(m.tema)}</p>
                  </div>
                  <Pieza nombre={VISTA_DEL_MES[i % VISTA_DEL_MES.length].pieza} ancho={190} className="-my-2 w-32 sm:w-40 lg:-ms-3 lg:mt-6 lg:w-44" />
                </div>
              </div>

              <div className="min-w-0 p-6 md:p-9">
                <p className="titulo-seccion max-w-2xl text-balance">{t(m.tesis)}</p>

                <div className="mt-8 grid gap-x-10 gap-y-7 sm:grid-cols-2">
                  {m.puntos.map((p) => (
                    <div key={p.titulo} className="min-w-0">
                      <p className="titulo-ficha">{t(p.titulo)}</p>
                      <p className="mt-1.5 text-[0.9375rem] leading-[1.6] text-ink-2">{t(p.texto)}</p>
                    </div>
                  ))}
                </div>

                <div className="tarjeta-oliva mt-9 flex items-start gap-3.5 p-4 md:p-5">
                  <Celda Icono={Check} color={ESTADOS.aprobado.color} tamano={34} />
                  <p className="pt-1 leading-[1.6] text-ink-2">
                    <span className="font-semibold text-ink">{t('hoja.meses.check')} </span>
                    {t(m.check)}
                  </p>
                </div>
              </div>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ============================================================
 * S5 · Google Play, en paralelo
 * ============================================================ */
function Play() {
  const { t } = useTranslation();

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <div className="flex items-end justify-between gap-6">
          <div>
            <h2 className="display-l text-ink">{t('hoja.play.title')}</h2>
            <p className="mt-5 max-w-2xl text-[1.0625rem] leading-[1.65] text-ink-2">{t('hoja.play.text')}</p>
          </div>
          <Pieza nombre="telefono" ancho={190} className="-my-6 hidden w-44 md:block" />
        </div>

        <ol className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PASOS_PLAY.map((p, i) => (
            <li key={p.titulo} className="flex min-w-0 flex-col gap-4 rounded-[24px] bg-paper p-5 md:p-6">
              <Numero n={i + 1} tamano={44} />
              <div>
                <p className="titulo-ficha">{t(p.titulo)}</p>
                <p className="mt-1 text-[0.9375rem] text-ink-2">{t(p.cuando)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ============================================================
 * S6 · El 1 de enero, y lo que se queda para 2027
 * ============================================================ */
function Enero() {
  const { t } = useTranslation();

  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="container-hive">
        <Cartel
          pieza="reputacion"
          titulo={t('hoja.enero.title')}
          texto={
            <>
              <span className="rotulo mb-4">{t('hoja.enero.eyebrow')}</span>
              {t('hoja.enero.text')}
            </>
          }
        />

        <div className="mt-4 grid gap-4 md:mt-5 md:grid-cols-2 md:gap-5">
          <div className="min-w-0 rounded-[28px] bg-cream p-6 md:p-9">
            <h3 className="titulo-seccion">{t('hoja.apuesta.title')}</h3>
            <p className="mt-3 leading-[1.65] text-ink-2">{t('hoja.apuesta.text')}</p>
          </div>

          <div className="min-w-0 rounded-[28px] bg-cream p-6 md:p-9">
            <h3 className="titulo-seccion">{t('hoja.espera.title')}</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {ESPERA_2027.map((clave) => (
                <li key={clave} className="flex items-start gap-3 leading-[1.6] text-ink-2">
                  <Hexagon size={13} className="mt-[6px] shrink-0 fill-honey text-honey" aria-hidden />
                  <span className="min-w-0">{t(clave)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * La hoja de ruta, tal y como está en `ROADMAP.md`.
 *
 * La página no decide el plan: lo enseña. Lo que se discute y se corrige es el
 * archivo del repositorio, y el enlace de la portada lleva ahí a propósito.
 */
export default function HojaDeRuta() {
  const { t } = useTranslation();

  useEffect(() => {
    const previo = document.title;
    document.title = t('hoja.metaTitle');
    return () => {
      document.title = previo;
    };
  }, [t]);

  return (
    <>
      <Portada />
      <Hoy />
      <Diagnostico />
      <Meses />
      <Play />
      <Enero />
    </>
  );
}
