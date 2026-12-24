/**
 * Panal — /cik: probar cik, el modelo de IA que vive en Monad.
 *
 * Todo lo que cik sabe hacer, en una página y sin instalar nada: analizar un
 * contrato o un bytecode, probar una política de CiGuardV2 y atestiguar, retar
 * o retirar con la wallet. Los veredictos los dan los contratos; la página no
 * calcula ninguno, y cada número dice de dónde sale.
 *
 * Los parámetros de la portada (registro, pesos, stake, ventana, MODEL_HASH) se leen
 * de `Ci` al abrir, no van escritos: si cambiaran, la página lo diría sola.
 */

import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ArrowUpRight, FileCheck2 } from 'lucide-react';
import { publicClient } from '@/contracts/config';
import { CIK, SOURCIFY } from '@/contracts/cik';
import { analizar, CLASES, corta, leerParametros, type Analisis, type Parametros } from '@/lib/cik';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';
import Analizador, { type PedidoAnalisis } from '@/components/cik/Analizador';
import Delegaciones from '@/components/cik/Delegaciones';
import Politica from '@/components/cik/Politica';
import Atestar from '@/components/cik/Atestar';
import { mon, PIEZA_DE_PASO } from '@/components/cik/comun';
import { RedNeuronal } from '@/components/cik/Graficas';
import Cifra from '@/components/piezas/Cifra';
import Ambiente from '@/components/piezas/Ambiente';
import Frase from '@/components/piezas/Frase';
import Celda from '@/components/piezas/Celda';
import Cuadro, { type TonoDeCuadro } from '@/components/piezas/Cuadro';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';

export default function Cik() {
  useTituloDePagina('cik.metaTitle');
  const [parametros, setParametros] = useState<Parametros | null>(null);
  const [analisis, setAnalisis] = useState<Analisis | null>(null);
  // Un token pegado en delegaciones se manda a analizar arriba, como token.
  const [pedido, setPedido] = useState<PedidoAnalisis | null>(null);
  const atendido = useCallback(() => setPedido(null), []);

  useEffect(() => {
    let vivo = true;
    leerParametros(publicClient as never)
      .then((p) => vivo && setParametros(p))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  // Tras atestiguar, retar o retirar: el veredicto en la cadena ha cambiado.
  const refrescar = useCallback(() => {
    if (!analisis) return;
    analizar(publicClient as never, analisis.direccion)
      .then(setAnalisis)
      .catch(() => undefined);
  }, [analisis]);

  return (
    <>
      <Portada parametros={parametros} />
      <Analizador
        parametros={parametros}
        analisis={analisis}
        onAnalisis={setAnalisis}
        pedido={pedido}
        onPedidoAtendido={atendido}
      />
      <Delegaciones onAnalizarToken={(direccion) => setPedido({ direccion, n: Date.now() })} />
      <Politica analisis={analisis} />
      <Atestar analisis={analisis} parametros={parametros} onCambio={refrescar} />
      <Detras parametros={parametros} />
    </>
  );
}

function Portada({ parametros }: { parametros: Parametros | null }) {
  const { t, i18n } = useTranslation();
  const n = (v: number) => v.toLocaleString(i18n.language);
  const tanto = (v: number) => new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(v);
  // Debajo de cada cifra, lo que la explica: también sale del contrato, menos el
  // reparto del stake, que en `Ci` es fijo.
  const cifras: { valor: string; unidad?: string | null; nombre: string; pieza: NombreDePieza; tono: TonoDeCuadro; abajo?: ReactNode }[] = [
    {
      valor: parametros ? n(parametros.clones) : '…',
      nombre: t('cik.hero.stats.clones'),
      pieza: 'protocolo',
      tono: 'monad',
      abajo: CLASES.map((c) => t(`cik.res.clase.${c}`)).join(' · '),
    },
    {
      valor: parametros ? n(parametros.pesos) : '…',
      nombre: t('cik.hero.stats.pesos'),
      pieza: 'red',
      tono: 'lila',
      abajo: parametros && <Capas capas={parametros.capas} />,
    },
    {
      valor: parametros ? mon(parametros.minStake) : '…',
      unidad: parametros && 'MON',
      nombre: t('cik.hero.stats.stake'),
      pieza: 'garantia',
      tono: 'uva',
      abajo: t('cik.hero.siMientes', { reto: tanto(0.8), quema: tanto(0.2) }),
    },
    {
      valor: parametros ? String(Math.round(parametros.challengeWindow / 60)) : '…',
      unidad: parametros && 'min',
      nombre: t('cik.hero.stats.ventana'),
      pieza: 'plazo',
      tono: 'fucsia',
      abajo: <Plazo />,
    },
  ];

  return (
    <section className="con-ambiente relative overflow-x-clip pb-16 md:pb-24">
      <Ambiente pieza="revision" />
      <div className="container-hive relative">
        <div className="alto-de-la-pieza pb-10 pt-8 md:pb-14 md:pt-16">
          <p className="rotulo">{t('cik.hero.eyebrow')}</p>
          <h1 className="display-xl mt-5 max-w-[16ch]">
            <Frase partes={[t('cik.hero.title1'), t('cik.hero.title2')]} />
          </h1>
          <p className="bajada mt-5 max-w-xl">{t('cik.hero.sub')}</p>
        </div>

        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cifras.map((c) => (
            <Cuadro key={c.nombre} como="li" tono={c.tono} pieza={c.pieza} nombre={c.nombre} abajo={c.abajo}>
              <Cifra unidad={c.unidad}>{c.valor}</Cifra>
            </Cuadro>
          ))}
        </ul>
        {parametros && (
          <p className="mt-5 break-all font-mono text-[0.75rem] text-ink-3">
            {t('cik.hero.modelo')}: {parametros.modelHash}
          </p>
        )}
      </div>
    </section>
  );
}

/** Las capas de la red, cada una tan alta como neuronas tiene. */
function Capas({ capas }: { capas: number[] }) {
  const mayor = Math.max(...capas);
  return (
    <span className="flex items-end gap-1.5 tabular-nums">
      {capas.map((n, i) => (
        <span key={i} className="flex min-w-0 flex-1 flex-col items-center gap-1">
          <span className="cuadro-barra w-full rounded-t-[4px]" style={{ height: `${Math.max(4, Math.round((n / mayor) * 26))}px` }} />
          <span>{n}</span>
        </span>
      ))}
    </span>
  );
}

/** De atestiguar a que el veredicto sea final: lo que dura la ventana para retarlo. */
function Plazo() {
  const { t } = useTranslation();
  return (
    <span className="flex flex-col gap-2">
      <span className="flex items-center" aria-hidden>
        <span className="cuadro-barra celda size-4" />
        <span className="cuadro-barra h-1 flex-1 opacity-60" />
        <span className="cuadro-barra celda size-4" />
      </span>
      <span className="flex flex-wrap justify-between gap-x-2">
        <span>{t('cik.atestar.botonAtestiguar')}</span>
        <span>{t('cik.res.atestFinal')}</span>
      </span>
    </span>
  );
}

function Detras({ parametros }: { parametros: Parametros | null }) {
  const { t, i18n } = useTranslation();
  const contratos = [
    { nombre: 'Ci', direccion: CIK.ci },
    { nombre: 'CiView', direccion: CIK.view },
    { nombre: 'CiRisk', direccion: CIK.risk },
    { nombre: 'CiModels', direccion: CIK.models },
    { nombre: 'CiProbe', direccion: CIK.probe },
    { nombre: 'CiDelegate', direccion: CIK.delegate },
  ];
  return (
    <section id="detras" className="bg-paper py-16 md:py-28">
      <div className="container-hive">
        <h2 className="display-l max-w-3xl text-balance"><Frase texto={t('cik.detras.title')} /></h2>
        <div className="mt-9 grid gap-3 lg:grid-cols-2">
          <div className="tarjeta flex flex-col p-6 md:p-8">
            <h3 className="titulo-seccion">{t('cik.detras.p1t')}</h3>
            <p className="mt-2 leading-[1.65] text-ink-2">
              {t('cik.detras.p1', {
                red: parametros ? parametros.capas.map((c) => c.toLocaleString(i18n.language)).join(' → ') : '…',
                pesos: parametros ? parametros.pesos.toLocaleString(i18n.language) : '…',
              })}
            </p>
            {parametros && (
              <div className="mt-auto pt-7">
                <RedNeuronal capas={parametros.capas} />
              </div>
            )}
          </div>
          <div className="tarjeta flex flex-col p-6 md:p-8">
            <h3 className="titulo-seccion">{t('cik.detras.p2t')}</h3>
            <p className="mt-2 leading-[1.65] text-ink-2">
              {t('cik.detras.p2', { clones: parametros ? parametros.clones.toLocaleString(i18n.language) : '…' })}
            </p>
            <ol className="mt-auto flex items-start gap-1 pt-7">
              {(['sonda', 'registro', 'modelo'] as const).map((p, i) => (
                <Fragment key={p}>
                  {i > 0 && <ArrowRight size={22} strokeWidth={2.6} className="mt-10 shrink-0 text-honey rtl:-scale-x-100 md:mt-14" aria-hidden />}
                  <li className="flex min-w-0 flex-1 flex-col items-center gap-3 text-center">
                    <Pieza nombre={PIEZA_DE_PASO[p]} ancho={136} anchoMovil={84} className="w-full max-w-[5.25rem] md:max-w-[8.5rem]" />
                    <span className="text-[0.8125rem] font-semibold leading-snug text-honey-clara md:text-[0.9375rem]">{t(`cik.graf.paso.${p}`)}</span>
                  </li>
                </Fragment>
              ))}
            </ol>
          </div>
        </div>

        <div className="tarjeta mt-3 flex items-start gap-8 p-6 md:p-8">
          <div className="min-w-0 flex-1">
            <h3 className="titulo-seccion">{t('cik.detras.p3t')}</h3>
            <ul className="mt-4 grid gap-x-10 gap-y-3 leading-[1.6] text-ink-2 md:grid-cols-2">
              {(['l1', 'l2', 'l3', 'l4'] as const).map((l) => (
                <li key={l} className="flex items-start gap-3">
                  <span aria-hidden className="celda mt-[0.4em] size-3 bg-honey" />
                  <span className="min-w-0">{t(`cik.detras.${l}`)}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <h3 className="titulo-seccion mt-14"><Frase texto={t('cik.detras.contratos')} /></h3>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {contratos.map((c) => (
            <li key={c.nombre}>
              <a
                href={SOURCIFY(c.direccion)}
                target="_blank"
                rel="noreferrer"
                className="tarjeta tarjeta-viva flex items-center gap-4 px-5 py-4"
              >
                <Celda Icono={FileCheck2} tamano={40} />
                <span className="min-w-0 flex-1">
                  <span className="titulo-ficha block">{c.nombre}</span>
                  <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[0.8125rem]">
                    <span className="font-mono text-ink-3">{corta(c.direccion)}</span>
                    <span className="inline-flex items-center gap-1 font-semibold text-honey">
                      {t('cik.detras.verificado')}
                      <ArrowUpRight size={12} aria-hidden />
                    </span>
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
