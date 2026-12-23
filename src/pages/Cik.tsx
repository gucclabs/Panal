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

import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight } from 'lucide-react';
import { publicClient } from '@/contracts/config';
import { CIK, SOURCIFY } from '@/contracts/cik';
import { analizar, corta, leerParametros, type Analisis, type Parametros } from '@/lib/cik';
import { useTituloDePagina } from '@/hooks/useTituloDePagina';
import Analizador, { type PedidoAnalisis } from '@/components/cik/Analizador';
import Delegaciones from '@/components/cik/Delegaciones';
import Politica from '@/components/cik/Politica';
import Atestar from '@/components/cik/Atestar';
import { mon } from '@/components/cik/comun';
import Ambiente from '@/components/piezas/Ambiente';
import Losa from '@/components/piezas/Losa';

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
  const cifras = [
    { valor: parametros ? n(parametros.clones) : '…', etiqueta: t('cik.hero.stats.clones'), fondo: 'miel', pieza: 'protocolo' },
    { valor: parametros ? n(parametros.pesos) : '…', etiqueta: t('cik.hero.stats.pesos'), fondo: 'negro', pieza: 'red' },
    { valor: parametros ? `${mon(parametros.minStake)} MON` : '…', etiqueta: t('cik.hero.stats.stake'), fondo: 'carbon', pieza: 'garantia' },
    { valor: parametros ? `${Math.round(parametros.challengeWindow / 60)} min` : '…', etiqueta: t('cik.hero.stats.ventana'), fondo: 'carbon', pieza: 'plazo' },
  ] as const;

  return (
    <section className="con-ambiente relative overflow-hidden pb-16 md:pb-24">
      <Ambiente pieza="revision" />
      <div className="container-hive relative pt-8 md:pt-16">
        <p className="rotulo">{t('cik.hero.eyebrow')}</p>
        <h1 className="display-l mt-5 max-w-[14ch] text-ink md:text-[4.75rem]">
          {t('cik.hero.title1')} <em className="acento text-honey">{t('cik.hero.title2')}</em>
        </h1>
        <p className="mt-6 max-w-xl text-[1.125rem] leading-[1.6] text-ink-2">{t('cik.hero.sub')}</p>

        <dl className="mt-10 grid grid-cols-2 gap-3 md:mt-14 lg:grid-cols-4">
          {cifras.map((c) => (
            <Losa key={c.etiqueta} fondo={c.fondo} pieza={c.pieza} anchoPieza={112} clasePieza="md:w-28" className="min-h-[11.5rem] md:min-h-[13.5rem] md:[--p:1.5rem]">
              <dd className="stat-number whitespace-nowrap !text-[clamp(1.5rem,3vw,2.5rem)] tabular-nums text-ink">{c.valor}</dd>
              <dt className="mt-2 max-w-[16ch] text-[0.9375rem] font-medium leading-snug text-ink-2">{c.etiqueta}</dt>
            </Losa>
          ))}
        </dl>
        {parametros && (
          <p className="mt-5 break-all font-mono text-[0.75rem] text-ink-3">
            {t('cik.hero.modelo')}: {parametros.modelHash}
          </p>
        )}
      </div>
    </section>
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
        <h2 className="display-l max-w-3xl text-balance text-ink">{t('cik.detras.title')}</h2>
        <div className="mt-9 grid gap-3 md:grid-cols-2">
          <div className="rounded-[24px] bg-cream p-6 md:p-8">
            <h3 className="titulo-seccion">{t('cik.detras.p1t')}</h3>
            <p className="mt-2 leading-[1.65] text-ink-2">
              {t('cik.detras.p1', {
                red: parametros ? parametros.capas.map((c) => c.toLocaleString(i18n.language)).join(' → ') : '…',
                pesos: parametros ? parametros.pesos.toLocaleString(i18n.language) : '…',
              })}
            </p>
          </div>
          <div className="rounded-[24px] bg-cream p-6 md:p-8">
            <h3 className="titulo-seccion">{t('cik.detras.p2t')}</h3>
            <p className="mt-2 leading-[1.65] text-ink-2">
              {t('cik.detras.p2', { clones: parametros ? parametros.clones.toLocaleString(i18n.language) : '…' })}
            </p>
          </div>
        </div>

        <div className="bloque-negro mt-3 rounded-[24px] p-6 md:p-8">
          <h3 className="titulo-seccion">{t('cik.detras.p3t')}</h3>
          <ul className="mt-4 grid gap-x-10 gap-y-3 leading-[1.6] text-ink-2 md:grid-cols-2">
            {(['l1', 'l2', 'l3', 'l4'] as const).map((l) => (
              <li key={l} className="flex items-start gap-3">
                <span aria-hidden className="mt-[0.45em] size-2.5 shrink-0 rounded-full bg-honey" />
                <span className="min-w-0">{t(`cik.detras.${l}`)}</span>
              </li>
            ))}
          </ul>
        </div>

        <h3 className="titulo-seccion mt-14">{t('cik.detras.contratos')}</h3>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {contratos.map((c) => (
            <li key={c.nombre}>
              <a
                href={SOURCIFY(c.direccion)}
                target="_blank"
                rel="noreferrer"
                className="tarjeta tarjeta-viva flex items-center justify-between gap-3 bg-cream px-5 py-4"
              >
                <span>
                  <span className="titulo-ficha block">{c.nombre}</span>
                  <span className="font-mono text-[0.8125rem] text-ink-3">{corta(c.direccion)}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-[0.8125rem] font-semibold text-honey">
                  {t('cik.detras.verificado')}
                  <ArrowUpRight size={12} aria-hidden />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
