import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Download, Smartphone } from 'lucide-react';
import {
  APK_FIRMA_SHA256,
  APK_RELEASES_URL,
  APK_URL,
  leerManifiestoApk,
  tamanoLegible,
  type ManifiestoApk,
} from '@/data/descarga';
import { Telefono } from '@/components/CapturasApp';
import { capturaApp, type PantallaApp } from '@/lib/capturasApp';
import { cn } from '@/lib/utils';
import Ambiente from '@/components/piezas/Ambiente';
import { Numero } from '@/components/piezas/Celda';
import { HEX, TRAZO_HEX } from '@/components/piezas/hex';
import Pieza from '@/components/piezas/Pieza';

/**
 * Panal para Android (/app).
 *
 * POR QUÉ ESTA PÁGINA ENSEÑA UN CHECKSUM Y UNA HUELLA
 *
 * Porque esto no se baja de Play Store. Es una app que guarda claves privadas y
 * mueve dinero, y se instala activando «orígenes desconocidos» — el mismo gesto
 * con el que se instala cualquier APK de cualquier sitio. Quien lo hace no
 * tiene a Google comprobando nada por él, así que hay que darle con qué
 * comprobarlo: el SHA-256 del archivo y la huella de la clave que lo firma.
 *
 * Los dos sirven para cosas distintas y hacen falta los dos. El checksum dice
 * que el archivo llegó entero y sin tocar. La huella dice quién lo firmó, y es
 * la que de verdad protege: Android exige que una actualización venga firmada
 * con la MISMA clave que la instalada, así que una copia falsa no puede
 * instalarse encima de la de verdad.
 */

/* ============================================================
 * S1 · Portada y el botón
 * ============================================================ */
function Portada({ manifiesto, cargando }: { manifiesto: ManifiestoApk | null; cargando: boolean }) {
  const { t, i18n } = useTranslation();
  const idioma = i18n.resolvedLanguage ?? i18n.language;

  const detalle = manifiesto
    ? `${t('descargar.version', { version: manifiesto.version })} · ${tamanoLegible(manifiesto.bytes, i18n.language)}`
    : cargando
      ? t('descargar.leyendo')
      : t('descargar.sinDatos');

  return (
    <section className="con-ambiente relative overflow-hidden pb-16 md:pb-24">
      <Ambiente />
      <div className="container-hive relative grid items-center gap-12 pt-10 md:grid-cols-[minmax(0,1fr)_auto] md:pt-16">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-2xl"
        >
          <p className="rotulo">{t('descargar.eyebrow')}</p>
          <h1 className="display-l mt-5 text-ink md:text-[2.75rem] lg:text-[4.25rem] xl:text-[4.75rem]">
            {t('descargar.title')} <em className="acento text-honey">{t('descargar.titleEm')}</em>
          </h1>
          <p className="mt-6 max-w-xl text-[1.125rem] leading-[1.6] text-ink-2">{t('descargar.sub')}</p>

          <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3">
            {/* `download` para que el navegador lo guarde en vez de intentar
                abrirlo, y sin `target="_blank"`: en Android abrir una pestaña
                nueva para un archivo deja una en blanco detrás. */}
            <a href={APK_URL} download className="btn btn-l btn-miel">
              <Download size={20} strokeWidth={2.2} aria-hidden />
              {t('descargar.boton')}
            </a>
            <span className="text-[0.9375rem] font-medium text-ink-2">{detalle}</span>
          </div>

          {/* La única forma honesta de decir «solo Android»: antes de que
              alguien con un iPhone se descargue 4 MB que no le sirven. */}
          <p className="con-icono mt-5 gap-2 text-[0.9375rem] text-ink-3">
            <Smartphone size={16} strokeWidth={2} aria-hidden />
            {t('descargar.soloAndroid')}
          </p>
        </motion.div>

        {/* La pantalla con la que se abre la app cada vez: el PIN, o la huella.
            Detrás, una celda del amarillo del logo. */}
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          className="relative mx-auto grid w-full max-w-[26rem] place-items-center md:w-[20rem] lg:w-[29rem]"
        >
          <svg viewBox="0 0 40 40" className="absolute inset-x-0 top-1/2 w-full -translate-y-1/2" aria-hidden>
            <polygon points={HEX} fill="#E29A2E" stroke="#E29A2E" {...TRAZO_HEX} />
          </svg>
          <Telefono
            src={capturaApp(idioma, 'bloqueo')}
            alt={t('descargar.capturas.bloqueo')}
            className="w-[210px] rotate-3 lg:w-[262px]"
          />
        </motion.div>
      </div>
    </section>
  );
}

/* ============================================================
 * S1b · Así se ve: tres pantallas de la app de verdad
 * ============================================================ */
function AsiSeVe() {
  const { t, i18n } = useTranslation();
  const idioma = i18n.resolvedLanguage ?? i18n.language;
  const pantallas: ReadonlyArray<{ pantalla: PantallaApp; fondo: string }> = [
    { pantalla: 'mercado', fondo: 'sobre-miel' },
    { pantalla: 'agente', fondo: 'bloque-negro' },
    { pantalla: 'saldo', fondo: 'bg-cream' },
  ];

  return (
    <section className="bg-paper pb-16 md:pb-28">
      <div className="container-hive">
        <h2 className="display-l text-ink">{t('descargar.verTitulo')}</h2>
        <p className="mt-4 max-w-2xl text-[1.0625rem] leading-[1.65] text-ink-2">{t('descargar.verTexto')}</p>

        {/* En un teléfono, una fila que se desliza con el dedo; desde `sm`,
            las tres a la vista. */}
        <ul className="sin-barra -mx-6 mt-9 flex snap-x snap-mandatory gap-3 overflow-x-auto px-6 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
          {pantallas.map(({ pantalla, fondo }, i) => (
            <motion.li
              key={pantalla}
              initial={{ opacity: 0, y: 32 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-10%' }}
              transition={{ duration: 0.7, delay: i * 0.12, ease: [0.22, 1, 0.36, 1] }}
              className={cn('flex w-[80%] shrink-0 snap-center flex-col overflow-hidden rounded-[28px] sm:w-auto', fondo)}
            >
              <p className="min-h-[6.5rem] p-6 pb-0 font-display text-[1.25rem] font-bold leading-[1.2] tracking-[-0.02em] text-ink md:min-h-[8rem] md:p-7 md:pb-0">
                {t(`descargar.capturas.${pantalla}`)}
              </p>
              {/* El teléfono asoma por abajo: se ve la mitad de arriba, que es lo que importa. */}
              <div className="mt-6 h-[21rem] md:h-[25rem]">
                <Telefono src={capturaApp(idioma, pantalla)} alt={t(`descargar.capturas.${pantalla}`)} className="mx-auto w-[76%] max-w-[270px]" />
              </div>
            </motion.li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ============================================================
 * S2 · Cómo se instala
 * ============================================================ */
function Instalar() {
  const { t } = useTranslation();
  const pasos = [
    { n: 1, pieza: 'archivo' },
    { n: 2, pieza: 'candado' },
    { n: 3, pieza: 'telefono' },
  ] as const;

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <h2 className="display-l text-ink">{t('descargar.comoTitulo')}</h2>
        <ol className="mt-9 grid gap-3 md:grid-cols-3">
          {pasos.map(({ n, pieza }) => (
            <li key={n} className="relative flex min-h-[19rem] flex-col overflow-hidden rounded-[24px] bg-paper p-6 pb-32 md:min-h-[24rem] md:p-7 md:pb-40">
              <Numero n={n} tamano={48} />
              <p className="mt-5 font-display text-[1.375rem] font-bold leading-[1.15] tracking-[-0.025em] text-ink">{t(`descargar.paso${n}`)}</p>
              <p className="mt-2.5 leading-[1.6] text-ink-2">{t(`descargar.paso${n}Pie`)}</p>
              <Pieza nombre={pieza} ancho={170} className="absolute -bottom-5 -end-3 w-36 md:w-40" />
            </li>
          ))}
        </ol>
        <p className="mt-7 max-w-3xl leading-[1.65] text-ink-2">{t('descargar.noSeActualiza')}</p>
      </div>
    </section>
  );
}

/* ============================================================
 * S3 · Comprobar que es el nuestro
 * ============================================================ */
function Comprobar({ manifiesto }: { manifiesto: ManifiestoApk | null }) {
  const { t } = useTranslation();

  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="container-hive grid gap-10 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
        <div>
          <Pieza nombre="escudo" ancho={220} className="-ms-4 w-40 md:w-52" />
          <h2 className="display-l mt-5 text-balance text-ink">{t('descargar.comprobarTitulo')}</h2>
          <p className="mt-5 max-w-xl text-[1.0625rem] leading-[1.65] text-ink-2">{t('descargar.comprobarTexto')}</p>
          <a href={APK_RELEASES_URL} target="_blank" rel="noreferrer" className="btn btn-linea mt-8">
            {t('descargar.enGithub')}
            <ArrowUpRight size={17} strokeWidth={2.2} aria-hidden />
          </a>
          <p className="mt-3 max-w-xl text-[0.9375rem] leading-[1.6] text-ink-3">{t('descargar.enGithubPie')}</p>
        </div>

        <dl className="flex flex-col gap-3">
          <div className="rounded-[24px] bg-cream p-6 md:p-7">
            <dt className="titulo-ficha">{t('descargar.checksum')}</dt>
            {/* `break-all`: son 64 caracteres sin un espacio donde partir, y sin
                esto desbordan el ancho en un móvil. */}
            <dd dir="ltr" className="pozo mt-3 break-all px-4 py-3.5 font-mono text-[0.875rem] leading-[1.7] text-ink">
              {manifiesto ? manifiesto.sha256 : t('descargar.sinDatos')}
            </dd>
            <dd className="mt-3 text-[0.9375rem] leading-[1.6] text-ink-2">{t('descargar.checksumComo')}</dd>
          </div>

          <div className="rounded-[24px] bg-cream p-6 md:p-7">
            <dt className="titulo-ficha">{t('descargar.firma')}</dt>
            <dd dir="ltr" className="pozo mt-3 break-all px-4 py-3.5 font-mono text-[0.875rem] leading-[1.7] text-ink">
              {APK_FIRMA_SHA256}
            </dd>
            <dd className="mt-3 text-[0.9375rem] leading-[1.6] text-ink-2">{t('descargar.firmaComo')}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

export default function Descargar() {
  const { t } = useTranslation();
  const [manifiesto, setManifiesto] = useState<ManifiestoApk | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    document.title = t('descargar.metaTitle');
  }, [t]);

  useEffect(() => {
    // `AbortController` para no escribir el estado de un componente que ya no
    // está: en esta página se entra y se sale rápido —se viene a pulsar un
    // botón— y la petición puede llegar después.
    const corta = new AbortController();
    void leerManifiestoApk(corta.signal).then((m) => {
      if (corta.signal.aborted) return;
      setManifiesto(m);
      setCargando(false);
    });
    return () => corta.abort();
  }, []);

  return (
    <>
      <Portada manifiesto={manifiesto} cargando={cargando} />
      <AsiSeVe />
      <Instalar />
      <Comprobar manifiesto={manifiesto} />
    </>
  );
}
