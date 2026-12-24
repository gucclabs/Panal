/**
 * Analizar con cik: una dirección (veredicto en vivo, informe, sonda, riesgo y
 * atestación) o un bytecode suelto (verifyCode y sus 256 features).
 *
 * Todo es `eth_call`: no se firma nada y no hace falta wallet. El veredicto lo
 * da el contrato; aquí solo se pinta, y se dice de dónde sale cada número para
 * que quien mire pueda comprobarlo él mismo.
 */

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Check, Copy, Loader2, Search } from 'lucide-react';
import type { Address } from 'viem';
import { publicClient, EXPLORER_ADDRESS } from '@/contracts/config';
import { CIK } from '@/contracts/cik';
import {
  analizar,
  analizarCodigo,
  checkEnNodo,
  CLASES,
  corta,
  motivosDeRiesgo,
  NODOS,
  type Analisis,
  type AnalisisCodigo,
  type Parametros,
  type RespuestaNodo,
} from '@/lib/cik';
import { cn } from '@/lib/utils';
import { BOTON_MIEL, CAMPO } from '@/components/tablon/util';
import { codigoPegado, direccionPegada, EJEMPLOS, mon, PIEZA_DE_CLASE, PIEZA_DE_PASO, porcentaje, TONO_CLASE } from './comun';
import DatosDelToken from './Datos';
import { ResultadoDelegacion } from './Delegaciones';
import { CaminoDecision, DesgloseRiesgo, EscalaVeredicto, MapaFeatures, MedidorRiesgo, PalabraDelVeredicto, PruebaSonda } from './Graficas';
import Paso from './Paso';
import { Dinero } from '@/components/piezas/Pinta';
import Pieza from '@/components/piezas/Pieza';
import Frase from '@/components/piezas/Frase';

type Pestana = 'direccion' | 'codigo';

/** Una dirección que otro apartado manda analizar aquí (un token pegado en delegaciones). `n` distingue dos pedidos iguales. */
export type PedidoAnalisis = { direccion: Address; n: number };

export default function Analizador({
  parametros,
  analisis,
  onAnalisis,
  pedido,
  onPedidoAtendido,
}: {
  parametros: Parametros | null;
  analisis: Analisis | null;
  onAnalisis: (a: Analisis | null) => void;
  pedido?: PedidoAnalisis | null;
  /** Se llama al lanzar el análisis pedido: quien lo pidió lo vacía, y volver a esta pestaña no lo repite. */
  onPedidoAtendido?: () => void;
}) {
  const { t } = useTranslation();
  const [pestana, setPestana] = useState<Pestana>('direccion');
  const seccion = useRef<HTMLElement>(null);

  // Un pedido de fuera vuelve a la pestaña de dirección (estado derivado, en el
  // render) y sube hasta aquí (el DOM, en un efecto).
  const [pedidoVisto, setPedidoVisto] = useState<number | null>(null);
  if (pedido && pedido.n !== pedidoVisto) {
    setPedidoVisto(pedido.n);
    setPestana('direccion');
  }
  useEffect(() => {
    if (pedido) seccion.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [pedido]);

  const pestanas = (
    <div className="segmentos" role="tablist">
      {(['direccion', 'codigo'] as const).map((p) => (
        <button
          key={p}
          type="button"
          role="tab"
          aria-selected={pestana === p}
          onClick={() => setPestana(p)}
          className={cn(
            'rounded-full px-4 py-1.5 text-[0.8125rem] font-medium transition-colors',
            pestana === p ? 'segmento-puesto text-ink' : 'text-ink-2 hover:text-ink',
          )}
        >
          {t(p === 'direccion' ? 'cik.analizar.tabDireccion' : 'cik.analizar.tabCodigo')}
        </button>
      ))}
    </div>
  );

  return (
    <section ref={seccion} id="analizar" className="scroll-mt-20 bg-cream py-16 md:py-24">
      <div className="container-hive">
        <h2 className="display-l max-w-3xl text-balance"><Frase texto={t('cik.analizar.title')} /></h2>
        <p className="bajada mt-4 max-w-2xl">{t('cik.analizar.sub')}</p>

        <div className="mt-8">
          {pestana === 'direccion' ? (
            <PorDireccion
              pestanas={pestanas}
              parametros={parametros}
              analisis={analisis}
              onAnalisis={onAnalisis}
              pedido={pedido}
              onPedidoAtendido={onPedidoAtendido}
            />
          ) : (
            <PorCodigo pestanas={pestanas} />
          )}
        </div>
      </div>
    </section>
  );
}

/** Donde se pega lo que hay que analizar: la herramienta de la página, en su tarjeta y con su dibujo. */
function Consola({ pestanas, children }: { pestanas: ReactNode; children: ReactNode }) {
  return (
    <div className="tarjeta celdas-en-la-esquina flex items-center gap-10 overflow-hidden !rounded-[28px] p-5 md:p-8">
      <div className="flex min-w-0 flex-1 flex-col items-start gap-5">
        {pestanas}
        {children}
      </div>
      <Pieza nombre="escudo" ancho={210} className="hidden w-[13rem] shrink-0 rtl:-scale-x-100 lg:block" />
    </div>
  );
}

/** Las tres fuentes, en su orden: se ve antes de analizar nada; con un resultado, lo que dijo cada una (`CaminoDecision`). */
function AsiDecide({ parametros }: { parametros: Parametros | null }) {
  const { t, i18n } = useTranslation();
  return (
    <div className="mt-5">
      <h3 className="titulo-seccion">
        <Frase texto={t('cik.pasos.title')} />
      </h3>
      <ol className="mt-5 grid gap-3 sm:grid-cols-3">
        {(['sonda', 'registro', 'modelo'] as const).map((p, i) => (
          <Paso key={p} n={i + 1} pieza={PIEZA_DE_PASO[p]} titulo={t(`cik.graf.paso.${p}`)}>
            {t(`cik.pasos.${p}`, { clones: parametros ? parametros.clones.toLocaleString(i18n.language) : '…' })}
          </Paso>
        ))}
      </ol>
    </div>
  );
}

/* ------------------------------------------------------------------ dirección */

function PorDireccion({
  pestanas,
  parametros,
  analisis,
  onAnalisis,
  pedido,
  onPedidoAtendido,
}: {
  pestanas: ReactNode;
  parametros: Parametros | null;
  analisis: Analisis | null;
  onAnalisis: (a: Analisis | null) => void;
  pedido?: PedidoAnalisis | null;
  onPedidoAtendido?: () => void;
}) {
  const { t } = useTranslation();
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lanzar = useCallback(
    async (direccion: Address) => {
      setCargando(true);
      setError(null);
      try {
        const a = await analizar(publicClient as never, direccion);
        onAnalisis(a);
        // Una cuenta delegada con EIP-7702 no es un token: sale su delegación, no un error.
        if (!a.esContrato && !a.delegacion) setError(t('cik.analizar.noContrato'));
      } catch {
        onAnalisis(null);
        setError(t('cik.analizar.error'));
      } finally {
        setCargando(false);
      }
    },
    [onAnalisis, t],
  );

  // Cada pedido de fuera, una vez: la dirección va a la casilla (en el render)
  // y se analiza (en un efecto: es leer la cadena).
  const [pedidoVisto, setPedidoVisto] = useState<number | null>(null);
  if (pedido && pedido.n !== pedidoVisto) {
    setPedidoVisto(pedido.n);
    setTexto(pedido.direccion);
  }
  const lanzado = useRef<number | null>(null);
  useEffect(() => {
    if (!pedido || pedido.n === lanzado.current) return;
    lanzado.current = pedido.n;
    void lanzar(pedido.direccion);
    onPedidoAtendido?.();
  }, [pedido, lanzar, onPedidoAtendido]);

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const d = direccionPegada(texto);
    if (!d) {
      setError(t('cik.analizar.malaDireccion'));
      return;
    }
    void lanzar(d);
  };

  return (
    <div className="flex flex-col gap-4">
      <Consola pestanas={pestanas}>
        <form onSubmit={enviar} className="flex w-full flex-col gap-3 sm:flex-row">
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={t('cik.analizar.hueco')}
            spellCheck={false}
            autoComplete="off"
            aria-label={t('cik.analizar.hueco')}
            className={cn(CAMPO, 'py-3 font-mono')}
          />
          <button type="submit" disabled={cargando || !texto.trim()} className={cn(BOTON_MIEL, 'shrink-0 px-6 py-3 text-[0.9375rem]')}>
            {cargando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Search size={16} aria-hidden />}
            {cargando ? t('cik.analizar.analizando') : t('cik.analizar.boton')}
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-ink-3">
          <span>{t('cik.analizar.ejemplos')}</span>
          {EJEMPLOS.map((e) => (
            <button
              key={e.direccion}
              type="button"
              disabled={cargando}
              onClick={() => {
                setTexto(e.direccion);
                void lanzar(e.direccion);
              }}
              className="btn btn-s btn-linea"
            >
              {e.nombre}
            </button>
          ))}
        </div>
        {error && <p className="text-[0.875rem] text-terra">{error}</p>}
      </Consola>

      {analisis?.esContrato ? (
        <Resultado a={analisis} parametros={parametros} />
      ) : analisis?.delegacion ? (
        <ResultadoDelegacion direccion={analisis.direccion} d={analisis.delegacion} />
      ) : (
        <AsiDecide parametros={parametros} />
      )}
    </div>
  );
}

function Resultado({ a, parametros }: { a: Analisis; parametros: Parametros | null }) {
  const { t } = useTranslation();
  const clase = a.clase === null ? null : CLASES[a.clase];
  const inf = a.informe;
  const motivos = inf && parametros ? motivosDeRiesgo(inf, parametros.minLiquidez, a.direccion) : [];
  const titulo = a.nombre || a.simbolo ? `${a.nombre}${a.simbolo && a.simbolo !== a.nombre ? ` · ${a.simbolo}` : ''}` : corta(a.direccion);

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        {/* Qué es y qué dijo. */}
        <div className="tarjeta flex flex-col p-6 md:p-7">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="eyebrow text-honey-clara">{t('cik.res.veredicto')}</p>
              <p className="nombre mt-2 break-words text-[1.375rem] text-ink">{titulo}</p>
              <a
                href={EXPLORER_ADDRESS(a.direccion)}
                target="_blank"
                rel="noreferrer"
                className="mt-1 inline-flex items-center gap-1 break-all font-mono text-[0.75rem] text-ink-3 hover:text-honey"
              >
                {a.direccion}
                <ArrowUpRight size={12} aria-hidden />
              </a>
            </div>
            {clase && <Pieza nombre={PIEZA_DE_CLASE[clase]} ancho={150} anchoMovil={84} className="w-20 shrink-0 md:w-36" />}
          </div>

          {clase && a.clase !== null ? (
            <div className="mt-3 md:-mt-3">
              <PalabraDelVeredicto clase={a.clase} />
              <p className="mt-2 max-w-md text-[1.0625rem] font-medium leading-relaxed text-ink">{t(`cik.res.claseDesc.${clase}`)}</p>
              <div className="mt-5">
                <EscalaVeredicto clase={a.clase} />
              </div>
            </div>
          ) : (
            <p className="mt-5 text-[0.875rem] text-terra">{t('cik.analizar.error')}</p>
          )}

          {a.implementacion && (
            <p className="mt-4 pozo px-4 py-3 text-[0.8125rem] leading-relaxed text-ink-2">
              {t('cik.res.proxy', { impl: corta(a.implementacion) })}
            </p>
          )}

          {inf && (
            <dl className="mt-auto grid gap-x-6 gap-y-4 pt-6 text-[0.8125rem] sm:grid-cols-3">
              <div>
                <dt className="text-ink-3">{t('cik.res.liquidez')}</dt>
                <dd className="mt-1 text-[1.0625rem] font-semibold tabular-nums"><Dinero cantidad={mon(inf.liquidity, 2)} simbolo="MON" /></dd>
              </div>
              <div>
                <dt className="text-ink-3">{t('cik.res.lpQuemado')}</dt>
                <dd className="mt-1 text-[1.0625rem] font-semibold tabular-nums text-honey">{porcentaje(inf.lpBurnedBps)}</dd>
              </div>
              <div>
                <dt className="text-ink-3">{t('cik.res.nombre')}</dt>
                <dd className="mt-1 text-[0.9375rem] font-medium text-ink">
                  {[inf.scamWord && t('cik.res.senalEstafa'), inf.nonAscii && t('cik.res.senalNoAscii')]
                    .filter(Boolean)
                    .join(' · ') || t('cik.res.senalNinguna')}
                </dd>
              </div>
            </dl>
          )}
        </div>

        {/* Riesgo */}
        {inf && (
          <div className="tarjeta p-6 md:p-7">
            <p className="eyebrow text-honey-clara">{t('cik.res.riesgo')}</p>
            <div className="mt-4">
              <MedidorRiesgo score={inf.riskScore} nivel={inf.riskLevel} />
            </div>
            <DesgloseRiesgo motivos={motivos} score={inf.riskScore} />
            <p className="mt-5 text-[0.75rem] leading-relaxed text-ink-3">{t('cik.res.concentracion')}</p>
          </div>
        )}
      </div>

      <CaminoDecision a={a} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <PruebaSonda s={a.sonda} honeypot={a.sondaHoneypot} />
        <div className="tarjeta p-6 md:p-7">
          <Atestacion a={a} parametros={parametros} />
          <Recalcula direccion={a.direccion} clase={a.clase} />
        </div>
      </div>
      <DatosDelToken a={a} />
    </>
  );
}

function Atestacion({ a, parametros }: { a: Analisis; parametros: Parametros | null }) {
  const { t, i18n } = useTranslation();
  const v = a.atestacion;
  return (
    <div>
      <h3 className="titulo-seccion">{t('cik.res.atestacion')}</h3>
      {!v ? (
        <p className="mt-2 text-[0.9375rem] text-ink-2">{t('cik.res.atestNinguna')}</p>
      ) : (
        <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">
          {t('cik.res.atestDe', {
            quien: corta(v.attestor),
            clase: t(`cik.res.clase.${CLASES[v.classId] ?? 'ok'}`),
            stake: mon(v.stake),
          })}{' '}
          ·{' '}
          {v.challenged
            ? t('cik.res.atestRetada')
            : v.final || !parametros
              ? t('cik.res.atestFinal')
              : t('cik.res.atestVentana', {
                  hora: new Date((v.postedAt + parametros.challengeWindow) * 1000).toLocaleTimeString(i18n.language, {
                    hour: '2-digit',
                    minute: '2-digit',
                  }),
                })}
        </p>
      )}
    </div>
  );
}

function Recalcula({ direccion, clase }: { direccion: Address; clase: number | null }) {
  const { t } = useTranslation();
  const comando = `cast call ${CIK.ci} 'check(address)(uint8)' ${direccion} --rpc-url https://rpc.monad.xyz`;
  return (
    <div className="mt-6 border-t border-line pt-5">
      <h3 className="titulo-ficha">{t('cik.res.recalcula')}</h3>
      <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-ink-3">{t('cik.res.recalculaTexto')}</p>
      <Copiable texto={comando} className="mt-2" />
      <EnOtroNodo direccion={direccion} clase={clase} />
    </div>
  );
}

/** Un bloque de código con su botón de copiar. */
function Copiable({ texto, className }: { texto: string; className?: string }) {
  const { t } = useTranslation();
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1500);
    } catch {
      /* portapapeles no disponible */
    }
  };
  return (
    <div className={cn('flex items-start gap-2 pozo px-3 py-2.5', className)}>
      <code className="min-w-0 flex-1 break-all font-mono text-[0.6875rem] leading-relaxed text-ink-2">{texto}</code>
      <button
        type="button"
        onClick={() => void copiar()}
        aria-label={t('cik.res.copiar')}
        className="shrink-0 text-ink-3 transition-colors hover:text-ink"
      >
        {copiado ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
      </button>
    </div>
  );
}

/**
 * Lo mismo que el comando, sin terminal: el navegador le pregunta `check` a
 * otro nodo de Monad directamente, sin pasar por Panal, y se compara con el
 * veredicto de arriba. La petición y la respuesta se enseñan en crudo.
 */
function EnOtroNodo({ direccion, clase }: { direccion: Address; clase: number | null }) {
  const { t } = useTranslation();
  const [propio, setPropio] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [preguntando, setPreguntando] = useState<string | null>(null);
  const [r, setR] = useState<{ nodo: string; res: RespuestaNodo } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const preguntar = async (url: string) => {
    let nodo: string;
    try {
      const u = new URL(url.trim());
      const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
      if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('protocolo');
      nodo = u.host;
    } catch {
      setError(t('cik.res.nodoMalo'));
      return;
    }
    setPreguntando(url);
    setError(null);
    setR(null);
    try {
      setR({ nodo, res: await checkEnNodo(url.trim(), direccion) });
    } catch {
      setError(t('cik.res.nodoFalla', { nodo }));
    } finally {
      setPreguntando(null);
    }
  };

  const boton =
    'btn btn-s btn-linea';

  return (
    <div className="mt-4">
      <p className="text-[0.75rem] leading-relaxed text-ink-3">{t('cik.res.enWeb')}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {NODOS.map((n) => (
          <button key={n.url} type="button" disabled={!!preguntando} onClick={() => void preguntar(n.url)} className={boton}>
            {preguntando === n.url && <Loader2 size={12} className="animate-spin" aria-hidden />}
            {n.nombre}
          </button>
        ))}
        <button type="button" disabled={!!preguntando} onClick={() => setAbierto((v) => !v)} className={boton}>
          {t('cik.res.otroNodo')}
        </button>
      </div>

      {abierto && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void preguntar(propio);
          }}
          className="mt-2 flex gap-2"
        >
          <input
            value={propio}
            onChange={(e) => setPropio(e.target.value)}
            placeholder={t('cik.res.nodoHueco')}
            spellCheck={false}
            className={cn(CAMPO, 'py-1.5 font-mono text-[0.75rem]')}
          />
          <button type="submit" disabled={!!preguntando || !propio.trim()} className={cn(boton, 'shrink-0')}>
            {preguntando === propio && <Loader2 size={12} className="animate-spin" aria-hidden />}
            {t('cik.res.preguntar')}
          </button>
        </form>
      )}

      {error && <p className="mt-2 text-[0.75rem] leading-relaxed text-terra">{error}</p>}

      {r && (
        <div className="pozo mt-3 px-4 py-3">
          <p className="text-[0.8125rem] text-ink">
            {t('cik.res.respondio', {
              nodo: r.nodo,
              ms: r.res.ms,
              clase: t(`cik.res.clase.${CLASES[r.res.clase] ?? 'ok'}`),
            })}
          </p>
          {clase !== null && (
            <p className={cn('mt-1 text-[0.75rem]', r.res.clase === clase ? 'text-olive' : 'text-terra')}>
              {r.res.clase === clase ? t('cik.res.coincide') : t('cik.res.noCoincide')}
            </p>
          )}
          <details className="mt-2">
            <summary className="cursor-pointer py-2 text-[0.75rem] text-ink-3 hover:text-ink-2">{t('cik.res.verPeticion')}</summary>
            <p className="mt-2 text-[0.75rem] leading-relaxed text-ink-3">{t('cik.res.peticionPista')}</p>
            <Copiable texto={r.res.peticion} className="mt-2" />
            <p className="mt-2 break-all font-mono text-[0.6875rem] text-ink-2">result: {r.res.resultado}</p>
          </details>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ bytecode */

function PorCodigo({ pestanas }: { pestanas: ReactNode }) {
  const { t } = useTranslation();
  const [texto, setTexto] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [r, setR] = useState<AnalisisCodigo | null>(null);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const c = codigoPegado(texto);
    if (!c) {
      setError(t('cik.codigo.malo'));
      return;
    }
    setCargando(true);
    setError(null);
    try {
      setR(await analizarCodigo(publicClient as never, c));
    } catch {
      setR(null);
      setError(t('cik.analizar.error'));
    } finally {
      setCargando(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Consola pestanas={pestanas}>
        <p className="max-w-2xl text-[0.875rem] leading-relaxed text-ink-2">{t('cik.codigo.sub')}</p>
        <form onSubmit={(e) => void enviar(e)} className="flex w-full flex-col gap-3">
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={5}
            placeholder={t('cik.codigo.hueco')}
            spellCheck={false}
            aria-label={t('cik.codigo.hueco')}
            className={cn(CAMPO, 'resize-y break-all font-mono text-[0.75rem]')}
          />
          <button type="submit" disabled={cargando || !texto.trim()} className={cn(BOTON_MIEL, 'self-start px-6 py-3 text-[0.9375rem]')}>
            {cargando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Search size={16} aria-hidden />}
            {cargando ? t('cik.analizar.analizando') : t('cik.analizar.boton')}
          </button>
        </form>
        {error && <p className="text-[0.875rem] text-terra">{error}</p>}
      </Consola>

      {r && (
        <div className="tarjeta p-6">
          <div className="flex flex-wrap gap-6">
            <div>
              <p className="text-[0.8125rem] text-ink-3">{t('cik.codigo.clase')}</p>
              <span
                className={cn(
                  'mt-1 inline-flex rounded-full border px-3 py-0.5 tabular-nums text-[0.875rem] font-semibold uppercase',
                  TONO_CLASE[CLASES[r.clase] ?? 'ok'],
                )}
              >
                {t(`cik.res.clase.${CLASES[r.clase] ?? 'ok'}`)}
              </span>
            </div>
            <div>
              <p className="text-[0.8125rem] text-ink-3">{t('cik.codigo.soloModelo')}</p>
              <span
                className={cn(
                  'mt-1 inline-flex rounded-full border px-3 py-0.5 tabular-nums text-[0.875rem] font-semibold uppercase',
                  TONO_CLASE[CLASES[r.soloModelo] ?? 'ok'],
                )}
              >
                {t(`cik.res.clase.${CLASES[r.soloModelo] ?? 'ok'}`)}
              </span>
            </div>
          </div>
          {r.enRegistro && <p className="mt-3 text-[0.8125rem] text-ink-2">{t('cik.codigo.enRegistro')}</p>}

          <div className="mt-6">
            <MapaFeatures features={r.features} />
          </div>
        </div>
      )}
    </div>
  );
}
