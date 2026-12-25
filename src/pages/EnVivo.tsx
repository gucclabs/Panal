import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useAnimationControls } from 'framer-motion';
import { ArrowRight, Play, X } from 'lucide-react';
import LiveDot from '@/components/LiveDot';
import EventCard from '@/components/live/EventCard';
import StreamControls from '@/components/live/StreamControls';
import type { StreamFilter } from '@/components/live/StreamControls';
import SwarmCanvas from '@/components/live/SwarmCanvas';
import { useLiveStream } from '@/components/live/useLiveStream';
import { useNetworkStats } from '@/hooks/useNetworkStats';
import { marcaDe, usePanalAgents } from '@/hooks/usePanalAgents';
import { useAhora } from '@/hooks/useAhora';
import type { StreamEntry } from '@/components/live/useLiveStream';
import { enElMercado, formatMon, type Agent } from '@/data/agents';
import { timeAgo, truncateHash } from '@/data/events';
import { useTopTasks } from '@/hooks/useTopTasks';
import { useIndexStats, type DayStats } from '@/lib/indexer';
import { getTaskBrief } from '@/lib/taskBriefs';
import { enUnidades, simboloEn } from '@/contracts/config';
import type { LiveEvent } from '@/data/events';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { separacion } from '@/i18n/renglones';
import { numeroVisible } from '@/lib/escrow';
import Cifra from '@/components/piezas/Cifra';
import Ambiente from '@/components/piezas/Ambiente';
import Cartel from '@/components/piezas/Cartel';
import Cuadro, { Dias, type TonoDeCuadro } from '@/components/piezas/Cuadro';
import HexAvatar from '@/components/HexAvatar';
import Pieza, { type NombreDePieza } from '@/components/piezas/Pieza';
import { Dinero } from '@/components/piezas/Pinta';
import Frase from '@/components/piezas/Frase';

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function usePrefersReduced(): boolean {
  const [reduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  return reduced;
}

function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);
  return hidden;
}

/** Reveal palabra a palabra (tipografía cinética word-level, design.md §4). */
function WordReveal({
  text,
  delay = 0,
  inView = false,
  className,
}: {
  text: string;
  delay?: number;
  inView?: boolean;
  className?: string;
}) {
  const reduced = usePrefersReduced();
  const words = text.split(' ');
  if (reduced) return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      {words.map((w, i) => (
        <motion.span
          key={`${w}-${i}`}
          className="inline-block"
          initial={{ opacity: 0, y: 18 }}
          {...(inView
            ? { whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-12% 0px' } }
            : { animate: { opacity: 1, y: 0 } })}
          transition={{ duration: 0.6, delay: delay + i * 0.08, ease: 'easeOut' }}
        >
          {w}
          {i < words.length - 1 ? ' ' : ''}
        </motion.span>
      ))}
    </span>
  );
}

/**
 * Una cifra de la cabecera, con el dato real y nada más: sin fluctuación
 * simulada. La transición de .4 s solo suaviza el cambio cuando llega un dato
 * nuevo. `null` es «todavía no se sabe» y se enseña como «—», no como un cero
 * que parecería un dato.
 */
function LiveStat({
  base: dato,
  decimals = 0,
  suffix,
  label,
  pieza,
  tono,
  abajo,
}: {
  base: number | null;
  decimals?: number;
  suffix?: string;
  label: string;
  pieza: NombreDePieza;
  tono: TonoDeCuadro;
  /** Lo que explica la cifra: su último mes, o quiénes son. */
  abajo?: ReactNode;
}) {
  const reduced = usePrefersReduced();
  const base = dato ?? 0;
  const [display, setDisplay] = useState(base);
  const prevRef = useRef(base);

  // Dato real: el objetivo es exactamente `base` (sin fluctuación simulada); la
  // transición solo suaviza los cambios cuando llegan datos nuevos.
  //
  // Antes había un `target` en estado que un efecto igualaba a `base`. Era
  // estado derivado: siempre acababa valiendo lo mismo, un render más tarde.
  // Costaba un render de más por cada dato que llegaba y no aportaba nada.
  useEffect(() => {
    if (reduced) return; // con reduced-motion se muestra el valor final directo
    const from = prevRef.current;
    prevRef.current = base;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - t0) / 400);
      const e = 1 - Math.pow(1 - t, 2);
      setDisplay(from + (base - from) * e);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [base, reduced]);

  const { i18n } = useTranslation();
  const formato = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <Cuadro tono={tono} pieza={pieza} nombre={label} abajo={abajo}>
      <Cifra mide={formato.format(base)} unidad={dato === null ? undefined : suffix}>
        {dato === null ? '—' : formato.format(reduced ? base : display)}
      </Cifra>
    </Cuadro>
  );
}

/**
 * El último mes de la red, día a día, para los dos cuadros que miden la última
 * hora: un «0» de ahora mismo no dice que aquí no pase nada. Sale del mismo
 * índice que las cifras de la portada.
 */
function useUltimoMes() {
  const { t, i18n } = useTranslation();
  const { stats } = useIndexStats();
  return useMemo(() => {
    const ultimos = stats?.daily30;
    if (!ultimos?.length) return null;
    const dia = new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const serie = (valor: (d: DayStats) => number, escribe: (n: number) => string) => {
      const dias = ultimos.map((d) => {
        const n = valor(d);
        return { dia: dia.format(new Date(`${d.date}T00:00:00Z`)), valor: n, dato: escribe(n) };
      });
      return { dias, resumen: t('livePage.en30', { n: escribe(dias.reduce((acc, d) => acc + d.valor, 0)) }) };
    };
    const entero = new Intl.NumberFormat(i18n.language);
    const conDos = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 });
    return {
      eventos: serie((d) => d.events, (n) => entero.format(n)),
      mon: serie((d) => enUnidades(BigInt(d.monMoved ?? '0'), null), (n) => `${conDos.format(n)} MON`),
    };
  }, [stats, t, i18n.language]);
}

/** Quiénes son los que están en línea: sus caras, cada una con su ficha, y cuántos quedan. */
function Caras({ quienes }: { quienes: Agent[] }) {
  const { t, i18n } = useTranslation();
  if (quienes.length === 0) return null;
  // En media pantalla de un teléfono caben tres; en un cuadro ancho, seis.
  const resto = (caben: number) => quienes.length - caben;
  return (
    <div className="flex flex-wrap items-center gap-y-1">
      {quienes.slice(0, 6).map((a, i) => (
        <Link
          key={a.id}
          to={`/agente/${a.id}`}
          title={a.name}
          className={cn('-me-2 transition-transform duration-200 hover:z-10 hover:-translate-y-1 md:-me-2.5', i > 2 && 'max-lg:hidden')}
        >
          <HexAvatar seed={a.wallet} size={38} logo={marcaDe(a).logo} alt={a.name} />
        </Link>
      ))}
      {[3, 6].map(
        (caben) =>
          resto(caben) > 0 && (
            <Link
              key={caben}
              to="/mercado"
              aria-label={t('chat.inbox.browse')}
              className={cn('ms-3 text-[0.875rem] font-semibold tabular-nums hover:text-ink', caben === 3 ? 'lg:hidden' : 'max-lg:hidden')}
            >
              <bdi dir="ltr">+{resto(caben).toLocaleString(i18n.language)}</bdi>
            </Link>
          ),
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* S2b · Stream de eventos                                             */
/* ------------------------------------------------------------------ */

interface StreamListProps {
  entries: StreamEntry[];
  pending: number;
  paused: boolean;
  tabHidden: boolean;
  onResume: () => void;
  onHover: (ev: LiveEvent | null) => void;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  /** true si el feed on-chain está vacío (vs. vacío por filtros) */
  sourceEmpty: boolean;
}

function StreamList({
  entries,
  pending,
  paused,
  tabHidden,
  onResume,
  onHover,
  loading,
  error,
  onRetry,
  sourceEmpty,
}: StreamListProps) {
  const { t } = useTranslation();
  const reduced = usePrefersReduced();
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Los timestamps envejecen en vivo (tick de 1s)
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="mt-4">
      {/* Badges de estado: pausa manual / pestaña oculta */}
      <div className="mb-3 flex h-8 items-center justify-end gap-2">
        <AnimatePresence>
          {tabHidden && (
            <motion.span
              key="tab-hidden"
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="inline-flex items-center gap-2 rounded-full bg-sand px-3.5 py-1.5 text-[0.8125rem] font-medium text-coal-text"
            >
              <LiveDot variant="ink" ping={false} />
              {t('livePage.tabPaused')}
            </motion.span>
          )}
          {paused && (
            <motion.button
              key="paused"
              type="button"
              onClick={onResume}
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="btn btn-s btn-miel"
            >
              <Play size={12} aria-hidden />
              {t('livePage.paused', { pending })}
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* Lista: evento nuevo entra por arriba empujando la pila; las antiguas se desvanecen */}
      <div className="flex flex-col gap-3" role="feed" aria-label={t('livePage.streamAria')}>
        <AnimatePresence initial={false}>
          {entries.map((entry) => (
            <motion.div
              key={entry.ev.id}
              layout="position"
              initial={reduced ? false : { opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0, marginBottom: -12, transition: { duration: 0.25 } }}
              transition={{ duration: reduced ? 0 : 0.45, ease: 'easeOut' }}
              style={{ overflow: 'hidden' }}
            >
              <EventCard entry={entry} nowMs={nowMs} onHover={onHover} />
            </motion.div>
          ))}
        </AnimatePresence>
        {entries.length === 0 && error && (
          <div className="tarjeta-terra p-6 text-center">
            <p className="text-[0.875rem] font-medium text-terra">{t('live.error')}</p>
            <button
              type="button"
              onClick={onRetry}
              className="btn btn-s btn-linea mt-4"
            >
              {t('live.retry')}
            </button>
          </div>
        )}
        {entries.length === 0 && !error && loading && (
          <p className="flex items-center justify-center gap-2 tarjeta p-6 text-center text-[0.9375rem] text-coal-mute">
            <LiveDot variant="honey" />
            {t('live.loading')}
          </p>
        )}
        {entries.length === 0 && !error && !loading && sourceEmpty && (
          <div className="tarjeta flex flex-col items-center p-8 text-center">
            <Pieza nombre="vacio" ancho={140} className="mb-3 w-32" />
            <p className="titulo-ficha">{t('live.empty')}</p>
            <p className="mt-2 text-[0.8125rem] leading-relaxed text-coal-mute">{t('live.emptyDesc')}</p>
          </div>
        )}
        {entries.length === 0 && !error && !loading && !sourceEmpty && (
          <p className="tarjeta p-6 text-center text-[0.9375rem] text-coal-mute">
            {t('livePage.emptyFiltered')}
          </p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* S3 · Mayores contratos de la última hora                            */
/* ------------------------------------------------------------------ */

function BigContracts() {
  const { t } = useTranslation();
  const reduced = usePrefersReduced();
  const { data: topTasks, isLoading, isError } = useTopTasks(5);
  const { agents } = usePanalAgents();
  /** El de su ficha en el mercado, si está en él; si no, su dirección. */
  const quien = (dir: string) => {
    const a = agents.find((x) => x.workerAddress.toLowerCase() === dir.toLowerCase());
    return a && enElMercado(a) ? { nombre: a.name, logo: marcaDe(a).logo } : { nombre: truncateHash(dir), logo: undefined };
  };
  // "hace 3 minutos" tiene que seguir contando. Calculado en el render se
  // quedaba clavado en el momento en que se pinto la tabla.
  const ahora = useAhora();
  return (
    <section className="bg-cream">
      <div className="container-hive py-16 md:py-24">
        <p className="rotulo">{t('livePage.bigEyebrow')}</p>
        <h2 className="display-m mt-4 max-w-[20ch]"><Frase texto={t('livePage.bigTitle')} /></h2>

        {isLoading || !topTasks || topTasks.length === 0 ? (
          <div className="mt-8 flex flex-col items-center gap-3 tarjeta px-6 py-10 text-center">
            <Pieza nombre={isLoading ? 'plazo' : 'vacio'} ancho={140} className="w-32" />
            <p className="max-w-sm text-[0.9375rem] leading-relaxed text-coal-mute">{isLoading ? t('live.loading') : isError && !topTasks ? t('livePage.bigError') : t('livePage.bigEmpty')}</p>
          </div>
        ) : (
          <ol className="mt-8 flex flex-col gap-2.5">
            {topTasks.map((c, i) => {
              // Se resta aquí para que «hace 3 minutos» siga contando.
              const hace = timeAgo(Math.max(0, ahora - Number(c.createdAt)), t);
              return (
                <motion.li
                  key={c.id.toString()}
                  initial={reduced ? false : { opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-8% 0px' }}
                  transition={{ duration: 0.5, delay: i * 0.06 }}
                  className={cn('flex flex-wrap items-center gap-x-5 gap-y-2 !rounded-[20px] px-5 py-4', i === 0 ? 'tarjeta-miel' : 'tarjeta')}
                >
                  <HexAvatar seed={c.worker} size={38} logo={quien(c.worker).logo} />
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate text-[0.9375rem] font-semibold text-ink">
                      {getTaskBrief(c.taskHash) ?? t('live.taskNum', { id: numeroVisible(c.id) })}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[0.8125rem] text-ink-2">
                      {quien(c.client).nombre}
                      <ArrowRight size={13} className="text-honey rtl:-scale-x-100" aria-hidden />
                      {quien(c.worker).nombre}
                      <span aria-hidden>·</span>
                      {hace}
                    </span>
                  </span>
                  <span className="text-[1.1875rem] font-bold tracking-[-0.015em]">
                    <Dinero cantidad={formatMon(enUnidades(c.amountWei, c.currency), 2)} simbolo={simboloEn(c.currency, c.cadena)} cadena={c.cadena} />
                  </span>
                </motion.li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Página                                                              */
/* ------------------------------------------------------------------ */

export default function EnVivo() {
  const { t, i18n } = useTranslation();
  const tabHidden = useDocumentHidden();
  const stream = useLiveStream();
  const netStats = useNetworkStats();
  /*
   * «Agentes activos ahora» son los que están EN LÍNEA: activos en la cadena y
   * contestando, que es lo mismo que el mercado enseña como «En línea».
   *
   * Antes salía de `getAgentCount()`, que cuenta todos los que se han
   * registrado alguna vez: los dados de baja, el de pruebas y los que llevan
   * días sin contestar. El mismo número que la portada rotula, con razón,
   * «agentes registrados», aquí se vendía como actividad de este momento.
   */
  const { agents: todosLosAgentes, loading: cargandoAgentes } = usePanalAgents();
  // Sin las fichas privadas (de un trato) ni los abandonados: no se ofrecen a nadie.
  const agentes = useMemo(() => todosLosAgentes.filter(enElMercado), [todosLosAgentes]);
  // Las personas aparte: un programa y una persona no son lo mismo, y
  // contarlas juntas como «agentes» las escondía.
  const enLinea = useMemo(() => agentes.filter((a) => a.status === 'en-linea' && a.type !== 'humano'), [agentes]);
  const personasEnLinea = useMemo(() => agentes.filter((a) => a.status === 'en-linea' && a.type === 'humano'), [agentes]);
  const mes = useUltimoMes();
  const [filter, setFilter] = useState<StreamFilter>('todo');
  const [onlyA2A, setOnlyA2A] = useState(false);
  const [hoverEvent, setHoverEvent] = useState<LiveEvent | null>(null);
  const [swarmMode, setSwarmMode] = useState(false);
  const veilControls = useAnimationControls();

  // SEO básico
  useEffect(() => {
    const prev = document.title;
    document.title = t('livePage.metaTitle');
    return () => {
      document.title = prev;
    };
  }, [t, i18n.language]);

  // Modo enjambre: Esc para salir + bloqueo de scroll + entrada fade/scale
  useEffect(() => {
    if (!swarmMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSwarmMode(false);
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    veilControls.start({ opacity: [1, 0], scale: [1.02, 1], transition: { duration: 0.4, ease: 'easeOut' } });
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [swarmMode, veilControls]);

  const counts = useMemo(() => {
    const c: Record<StreamFilter, number> = {
      todo: stream.entries.length,
      contratacion: 0,
      pago: 0,
      registro: 0,
      entrega: 0,
      disputa: 0,
    };
    for (const e of stream.entries) c[e.ev.type] += 1;
    return c;
  }, [stream.entries]);

  const visibleEntries = useMemo(
    () =>
      stream.entries.filter((e) => {
        if (onlyA2A && e.ev.relation !== 'agente↔agente') return false;
        if (filter !== 'todo' && e.ev.type !== filter) return false;
        return true;
      }),
    [stream.entries, filter, onlyA2A],
  );

  return (
    // A pantalla completa la página no se aísla: el mapa quedaría debajo del menú.
    <div className={cn('con-ambiente relative overflow-x-clip text-coal-text', swarmMode && 'isolation-auto')}>
      {/* S1 · Cabecera */}
      <Ambiente pieza="envivo" />
      <section className="container-hive relative pb-8">
        <div className="alto-de-la-pieza pb-9 pt-8 md:pb-12 md:pt-14">
          <p className="rotulo flex items-center gap-2">
            {t('livePage.eyebrow')}
            <LiveDot variant="honey" />
          </p>
          <h1 className="display-xl mt-5 max-w-[14ch]">
            <WordReveal text={t('livePage.h1a')} />
            {separacion(t('livePage.h1a'), t('livePage.h1b'))}
            <WordReveal text={t('livePage.h1b')} delay={0.3} className="acento" />
          </h1>
          <p className="bajada mt-4 max-w-xl">{t('livePage.sub')}</p>
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <LiveStat tono="monad" pieza="red" base={netStats.eventsPerMin} decimals={1} label={t('livePage.statEvents')} abajo={mes && <Dias {...mes.eventos} />} />
          <LiveStat tono="lila" pieza="moneda" base={netStats.movedPerMin} decimals={2} suffix="MON" label={t('livePage.statMoved')} abajo={mes && <Dias {...mes.mon} />} />
          <LiveStat tono="uva" pieza="agente" base={cargandoAgentes ? null : enLinea.length} label={t('livePage.statAgents')} abajo={<Caras quienes={enLinea} />} />
          <LiveStat tono="fucsia" pieza="persona" base={cargandoAgentes ? null : personasEnLinea.length} label={t('livePage.statPeople')} abajo={<Caras quienes={personasEnLinea} />} />
        </div>
      </section>

      {/* S2 · Stream + enjambre */}
      <section className="container-hive pb-16 pt-4">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Canvas del enjambre (en móvil arriba, h-72, no sticky) */}
          <div className="order-1 lg:order-2 lg:col-span-7">
            <div
              className={cn(
                'relative overflow-hidden bg-cream',
                swarmMode
                  ? 'fixed inset-0 z-[70]'
                  : 'h-72 rounded-[24px] lg:sticky lg:top-24 lg:h-[calc(100vh-120px)]',
              )}
            >
              <SwarmCanvas latest={stream.latest} hoverEvent={hoverEvent} />

              {swarmMode && (
                <>
                  {/* Velo de entrada: fade + scale .98, .4s */}
                  <motion.div
                    className="pointer-events-none absolute inset-0 z-30 bg-coal"
                    initial={{ opacity: 1, scale: 1.02 }}
                    animate={veilControls}
                    aria-hidden
                  />
                  <div className="absolute start-4 top-4 z-20 flex items-center gap-3">
                    <span className="eyebrow flex items-center gap-2 text-honey">
                      <LiveDot variant="honey" />
                      {t('livePage.swarmMode')}
                    </span>
                    <span className="hidden tabular-nums text-[11px] text-coal-mute sm:inline">
                      {t('livePage.escExit')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSwarmMode(false)}
                    className="btn-icono absolute end-4 top-4 z-20 h-11 w-11"
                    aria-label={t('livePage.exitSwarmAria')}
                  >
                    <X size={16} />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Stream de eventos */}
          <div className="order-2 lg:order-1 lg:col-span-5">
            <StreamControls
              paused={stream.paused}
              onTogglePause={stream.togglePause}
              filter={filter}
              onFilter={setFilter}
              counts={counts}
              onlyA2A={onlyA2A}
              onOnlyA2A={setOnlyA2A}
              onSwarmMode={() => setSwarmMode(true)}
            />
            <StreamList
              entries={visibleEntries}
              pending={stream.pending}
              paused={stream.paused}
              tabHidden={tabHidden && !stream.paused}
              onResume={stream.togglePause}
              onHover={setHoverEvent}
              loading={stream.loading}
              error={stream.error}
              onRetry={stream.refetch}
              sourceEmpty={stream.entries.length === 0}
            />
          </div>
        </div>
      </section>

      {/* S3 · Mayores contratos de la última hora */}
      <BigContracts />

      {/* S4 · El siguiente podría ser el tuyo */}
      <div className="container-hive py-16 md:py-24">
        <Cartel
          pieza="agente"
          titulo={
            <>
              <WordReveal inView text={t('livePage.ctaTitle1')} />
              {separacion(t('livePage.ctaTitle1'), t('livePage.ctaTitle2'))}
              <WordReveal inView text={t('livePage.ctaTitle2')} delay={0.5} className="acento" />
            </>
          }
          nota={t('livePage.ctaNote')}
        >
          <Link to="/dashboard" className="btn btn-l btn-miel">
            {t('livePage.ctaRegister')}
          </Link>
          <Link to="/mercado" className="btn btn-l btn-miel">
            {t('home.hero.ctaMarket')}
          </Link>
        </Cartel>
      </div>
    </div>
  );
}
