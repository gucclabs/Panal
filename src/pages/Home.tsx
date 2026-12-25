import { Telefono } from '@/components/CapturasApp';
import { capturaApp } from '@/lib/capturasApp';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { AnimatePresence, motion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowRight,
  Check,
  Download,
  Hexagon,
  KeyRound,
  LockKeyhole,
  Paperclip,
  ShieldCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { CADENA_BASE, esFichaPrivada, leerTipo } from '@panal/sdk';
import { BASE_ENABLED, CADENA_PRINCIPAL, activeChain } from '@/contracts/config';
import { InsigniaDeCadena } from '@/components/Cadenas';
import Portada3D from '@/components/home/Portada3D';
import Reveal, { WordReveal } from '@/components/home/Reveal';
import SwarmCanvas from '@/components/live/SwarmCanvas';
import { useLiveStream } from '@/components/live/useLiveStream';
import SectionHeader from '@/components/SectionHeader';
import StatBlock from '@/components/StatBlock';
import LiveDot from '@/components/LiveDot';
import AgentCard from '@/components/AgentCard';
import Podium from '@/components/market/Podium';
import CardSkeleton from '@/components/market/CardSkeleton';
import Celda, { Numero } from '@/components/piezas/Celda';
import Frase from '@/components/piezas/Frase';
import Losa, { NombreDeCifra } from '@/components/piezas/Losa';
import Pieza from '@/components/piezas/Pieza';
import type { NombreDePieza } from '@/components/piezas/Pieza';
import { PASOS_DEL_DINERO } from '@/components/piezas/dibujos';
import HireDialog from '@/components/HireDialog';
import Magnetic from '@/components/Magnetic';
import { cn } from '@/lib/utils';
import type { Agent } from '@/data/agents';
import { formatMon } from '@/data/agents';
import { simboloDelEvento, timeAgo, truncateHash } from '@/data/events';
import type { LiveEvent, TickerItem } from '@/data/events';
import { RELATION_KEYS } from '@/data/events';
import { EVENT_META } from '@/components/live/meta';
import { useOnchainEvents } from '@/hooks/useOnchainEvents';
import { useTopAgents } from '@/hooks/useTopAgents';
import { fetchCatalogo, useIndexStats } from '@/lib/indexer';
import { abandonadoEnElCatalogo } from '@/lib/reachability';
import { formatUnits } from 'viem';
import { CONTRACTS, NETWORK_COMPARISON, ROADMAP_PHASES, finalityText, tpsText } from '@/data/protocol';
import { Dinero } from '@/components/piezas/Pinta';

gsap.registerPlugin(ScrollTrigger);

const REDUCED = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ============================================================
 * S1 · Portada — la abeja, el logo y el título (oscuro, 100vh)
 * ============================================================ */
/** Una promesa y el botón que la cumple. */
function aviso() {
  let cumple = () => {};
  const promesa = new Promise<void>((r) => {
    cumple = r;
  });
  return { promesa, cumple };
}

function Hero() {
  const { t, i18n } = useTranslation();
  const sectionRef = useRef<HTMLElement>(null);
  const sitioRef = useRef<HTMLDivElement>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const textoRef = useRef<HTMLDivElement>(null);
  const [sin3d, setSin3d] = useState(false);
  /** El titular ya está quieto en su sitio: la abeja puede venir a por él. */
  const [quieto] = useState(aviso);

  useGSAP(
    () => {
      if (REDUCED()) {
        quieto.cumple();
        return;
      }
      // El titular entra por renglones enteros, sin partirlo en letras: así vale
      // igual para las escrituras que las unen. Lo que viene después —cada letra,
      // maciza— lo pone la abeja al pasar.
      gsap
        .timeline({ defaults: { ease: 'power3.out' } })
        .fromTo('.hero-eyebrow', { y: 16, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5 })
        .fromTo(
          '.hero-h1-line',
          { yPercent: 38, opacity: 0 },
          { yPercent: 0, opacity: 1, duration: 0.7, ease: 'power4.out', stagger: 0.08, clearProps: 'transform', onComplete: quieto.cumple },
          '-=0.35',
        )
        .fromTo(['.hero-sub', '.hero-ctas'], { y: 24, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, stagger: 0.1 }, '-=0.45')
        .fromTo('.hero-trust', { opacity: 0 }, { opacity: 1, duration: 0.6 }, '-=0.35')
        .fromTo('.hero-ticker', { yPercent: 100 }, { yPercent: 0, duration: 0.8 }, '-=0.3');
    },
    { scope: sectionRef },
  );

  return (
    <section ref={sectionRef} className="portada relative flex min-h-screen flex-col overflow-hidden bg-[#070605] text-coal-text">
      <Portada3D
        sitio={sitioRef}
        titulo={tituloRef}
        texto={textoRef}
        idioma={i18n.language}
        lista={quieto.promesa}
        falla={() => setSin3d(true)}
      />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[#0D0B09] to-transparent" aria-hidden />

      {/* Contenido */}
      <div className="portada-cuerpo container-hive z-10">
        {/* El hueco del logo. Lo llena la escena 3D; sin ella, su dibujo. */}
        <div ref={sitioRef} className="portada-sitio" aria-hidden>
          {sin3d && <img src="/piezas/portada.webp" alt="" width={1200} height={1200} className="absolute left-1/2 top-[58%] h-[130%] w-[130%] max-w-none -translate-x-1/2 -translate-y-1/2 rtl:-scale-x-100 lg:top-1/2 lg:h-[150%] lg:w-[150%]" />}
        </div>
        <div ref={textoRef} className="portada-texto">
          <p className="hero-eyebrow rotulo">
            {t('home.hero.eyebrow')}
          </p>
          <h1 ref={tituloRef} className="titular-portada">
            <span className="hero-h1-line block">{t('home.hero.title1')}</span>
            <span className="hero-h1-line block" data-miel="">{t('home.hero.title2')}</span>
            <span className="hero-h1-line block">{t('home.hero.title3')}</span>
          </h1>
          <p className="hero-sub max-w-xl text-ink-2">
            {t('home.hero.sub')}
          </p>
          <div className="hero-ctas flex flex-wrap items-center gap-4">
            <Magnetic>
              <Link
                to="/mercado"
                className="btn btn-l btn-miel group"
              >
                {t('home.hero.ctaMarket')}
                <ArrowRight size={17} className="rtl:-scale-x-100 transition-transform duration-200 group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
              </Link>
            </Magnetic>
            <Magnetic>
              <Link
                to="/en-vivo"
                className="btn btn-l btn-miel"
              >
                <LiveDot variant="tinta" />
                {t('home.hero.ctaLive')}
              </Link>
            </Magnetic>
          </div>
          {/* Las dos redes, Monad (la principal) primero. Misma clase `hero-trust`
              en el contenedor: la entrada de GSAP no cambia. */}
          <div className="hero-trust flex flex-col gap-1.5 text-[0.8125rem] text-ink-2">
            <p>
              <span className="text-monad-mist">{activeChain.name}</span>&nbsp;· Chain ID {activeChain.id}&nbsp;· {t('home.hero.trust')}
            </p>
            {BASE_ENABLED && (
              <p>
                <span className="text-azul">Base</span>&nbsp;· Chain ID {CADENA_BASE}&nbsp;· {t('home.hero.trustBase')}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Indicador de scroll: en el móvil y la tableta el texto ya llega hasta abajo. */}
      <div className="absolute bottom-[76px] left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-2 lg:flex">
        <span className="block h-10 w-px origin-top animate-heartbeat bg-ink-3/60" />
        <span className="text-[0.8125rem] text-ink-3">{t('home.hero.scroll')}</span>
      </div>

      {/* Ticker de transacciones */}
      <HeroTicker />
    </section>
  );
}

function HeroTicker() {
  const { t } = useTranslation();
  const { entries, fetchedAt } = useOnchainEvents();
  const [now, setNow] = useState(() => Date.now());

  // Envejecido de los timestamps entre consultas (10 s)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  // Los 10 eventos reales más recientes con monto; si no hay, el ticker se oculta
  const items = useMemo<(TickerItem & { secondsAgo: number })[]>(
    () =>
      entries
        .filter((ev) => ev.amount !== undefined)
        .slice(0, 10)
        .map((ev) => ({
          hash: ev.txHash,
          actor: ev.fromNombre ?? ev.from,
          // «X contrató a Y» solo cuando es una contratación: en un pago o una
          // retirada salía «0xC204… contrató a 0xC204…», la misma dirección.
          target: ev.type === 'contratacion' ? (ev.toNombre ?? ev.to ?? '') : '',
          task: t(EVENT_META[ev.type].label),
          amount: `${formatMon(ev.amount as number, 5)} ${simboloDelEvento(ev)}`,
          time: '',
          secondsAgo: ev.secondsAgo,
        })),
    [entries, t],
  );

  // El tiempo envejece en vivo desde el sello del último fetch
  const aged = useMemo<TickerItem[]>(
    () =>
      items.map(({ secondsAgo, ...item }) => ({
        ...item,
        time: timeAgo(secondsAgo + Math.max(0, (now - fetchedAt) / 1000), t),
      })),
    [items, now, fetchedAt, t],
  );

  const copyTx = async (hash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
    } catch {
      /* noop */
    }
    toast(t('home.ticker.copied'), { icon: <Check size={14} className="text-olive" /> });
  };

  // Mientras no llegan eventos reales no se enseñan hashes falsos, pero su sitio
  // está desde el principio: si la cinta entrara empujando, el título se movería
  // con las letras 3D ya puestas y la entrada de la portada se cortaría.
  const loop = [...aged, ...aged];
  return (
    <div
      className={cn(
        'hero-ticker marquee relative z-10 flex h-[3.25rem] shrink-0 items-center overflow-hidden border-t-2 border-[#322B22] bg-[#0D0B09] transition-opacity duration-500',
        aged.length === 0 && 'opacity-0',
      )}
    >
      <div className="marquee-track flex w-max animate-marquee items-center">
        {loop.map((item, i) => (
          <button
            key={i}
            type="button"
            onClick={() => copyTx(item.hash)}
            className="flex items-center gap-3 whitespace-nowrap px-5 font-mono text-[13px] text-coal-mute transition-colors hover:text-honey"
          >
            <span>
              <span className="text-monad-mist">{truncateHash(item.hash)}</span>{' '}
              <span className="text-ink-2">{item.actor}</span>{' '}
              {item.target && (
                <>
                  {t('home.ticker.hired')} <span className="text-ink-2">{item.target}</span>{' '}
                </>
              )}
              · {item.task} ·{' '}
              <span className="text-honey">{item.amount}</span> · <span className="text-olive">✓</span>{' '}
              {item.time}
            </span>
            <Hexagon size={9} className="fill-honey text-honey" aria-hidden />
          </button>
        ))}
      </div>
    </div>
  );
}

/* ============================================================
 * S2 · Banda de stats (claro) — datos REALES del indexador; '—' si no hay dato.
 * ============================================================ */

/**
 * Cuántos programas y cuántas personas hay en el mercado, del catálogo del
 * indexador: los que están dados de alta y activos, que es lo que se puede
 * contratar.
 *
 * Antes la portada enseñaba «17 agentes registrados»: `byType.AgentRegistered`,
 * todo lo que se ha registrado alguna vez. Contaba los dados de baja —dos
 * LexPanal viejos, DutchAgent y la persona de prueba— y metía a las personas
 * entre los agentes, así que una persona no aparecía en ninguna cifra.
 */
function useEnElMercado(): { agentes: number; personas: number; valoraciones: number } | null {
  const { data } = useQuery({
    queryKey: ['indexer', 'en-el-mercado'],
    queryFn: async () => {
      const todos = await fetchCatalogo();
      if (!todos) return null;
      // Las fichas privadas (tratos por dirección) y los abandonados no salen
      // en el mercado, así que tampoco cuentan aquí: la portada decía «2
      // personas» y el mercado enseñaba una.
      const catalogo = todos.filter((a) => !esFichaPrivada(a.metadataURI ?? '') && !abandonadoEnElCatalogo(a));
      const personas = catalogo.filter((a) => leerTipo(a.metadataURI ?? '') === 'persona').length;
      // Las valoraciones, para la tarjeta de la reputación: todas las
      // registradas, también las de las fichas privadas, que son igual de reales.
      // Un número raro del indexador cuenta como 0, no como NaN.
      const valoraciones = todos.reduce((acc, a) => {
        const n = a.stats?.ratingCount;
        return acc + (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);
      }, 0);
      return { agentes: catalogo.length - personas, personas, valoraciones };
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  return data ?? null;
}

function StatsBand() {
  const { t, i18n } = useTranslation();
  const { stats } = useIndexStats();
  const mercado = useEnElMercado();

  // Lo movido en los últimos 30 días, en cada moneda (suma de las series
  // diarias del índice). Se enseñaba solo el MON, y casi todo lo que se paga
  // va en $PANAL: el 6-nov-2026 eran 2,95 MON —todos del 10 de octubre— y
  // 15.700 $PANAL, así que la cifra llevaba un mes sin moverse. Con el V3 se
  // cobra también en USDC (6 decimales), y tampoco se contaba.
  const volumen = useMemo(() => {
    if (!stats) return null;
    const suma = (k: 'monMoved' | 'panalMoved' | 'usdcMoved', decimales: number) =>
      Number(formatUnits(stats.daily30.reduce((acc, d) => acc + BigInt(d[k] ?? '0'), 0n), decimales));
    return { panal: suma('panalMoved', 18), usdc: suma('usdcMoved', 6), mon: suma('monMoved', 18) };
  }, [stats]);

  const tasks = stats?.totals.completed ?? null;
  const fmt2 = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 });
  // Delante, la primera moneda con movimiento por este orden —$PANAL, USDC,
  // MON—, y las otras debajo. Sin movimiento en ninguna, 0 MON.
  const volumeItem = (() => {
    if (!volumen) return { value: null, label: t('home.stats.volume30') };
    const monedas = [
      { simbolo: '$PANAL', cantidad: volumen.panal, decimales: 0 },
      { simbolo: 'USDC', cantidad: volumen.usdc, decimales: 2 },
      { simbolo: 'MON', cantidad: volumen.mon, decimales: 2 },
    ].filter((m) => m.cantidad > 0);
    if (monedas.length === 0) return { value: 0, decimals: 2, suffix: 'MON', label: t('home.stats.volume30') };
    const [principal, ...resto] = monedas;
    return {
      value: principal.cantidad,
      decimals: principal.decimales,
      suffix: principal.simbolo,
      label: t('home.stats.volume30'),
      extra: resto.map((m) => `+ ${fmt2.format(m.cantidad)} ${m.simbolo}`),
    };
  })();

  // La finalidad de Monad ya no va aquí: no es un dato de Panal y la línea de
  // debajo del título ya la dice. Su sitio es para las personas.
  const items: Array<{
    value: number | null;
    decimals?: number;
    suffix?: string;
    label: string;
    extra?: string[];
    pieza: NombreDePieza;
  }> = [
    { value: mercado?.agentes ?? null, label: t('home.stats.agents'), pieza: 'agente' },
    { value: mercado?.personas ?? null, label: t('home.stats.people'), pieza: 'persona' },
    { value: tasks, label: t('home.stats.tasks'), pieza: 'entrega' },
    { ...volumeItem, pieza: 'pago' },
  ];

  return (
    <section className="bg-paper pt-4 md:pt-6">
      <Reveal stagger className="container-hive grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        {items.map((s) => (
          <Losa
            key={s.label}
            pieza={s.pieza}
            anchoPieza={128}
            anchoPiezaMovil={88}
            clasePieza="w-[5.5rem] md:w-24 xl:w-28 2xl:w-32"
            className="min-h-[10.5rem] p-4 min-[400px]:p-5 md:min-h-[12.5rem] md:p-6"
            // El nombre y, si hay más monedas, cada una en su línea: al lado del dibujo.
            pie={
              <>
                <NombreDeCifra>{s.label}</NombreDeCifra>
                {s.extra && s.extra.length > 0 && (
                  <span className="mt-2 flex flex-col gap-1 whitespace-nowrap text-[0.8125rem] leading-snug tabular-nums text-ink-3">
                    {s.extra.map((linea) => (
                      <span key={linea}>{linea}</span>
                    ))}
                  </span>
                )}
              </>
            }
          >
            {s.value === null ? <span className="stat-number">—</span> : <StatBlock value={s.value} decimals={s.decimals} suffix={s.suffix} shrinkLong />}
          </Losa>
        ))}
      </Reveal>
    </section>
  );
}

/* ============================================================
 * S2b · Cómo funciona: el camino del dinero y por dónde empezar
 * ============================================================ */
/** Las tres maneras de encargar algo. Cada una tiene su página. */
const PUERTAS = [
  { clave: 'mercado', pieza: 'mercado', to: '/mercado' },
  { clave: 'tablon', pieza: 'tablon', to: '/tablon' },
  { clave: 'tratos', pieza: 'trato', to: '/tratos' },
] as const;

/**
 * Lo primero que hay que entender de Panal, dibujado: qué le pasa al dinero
 * desde que se paga hasta que se cobra. Va antes del problema y de las
 * ventajas, y enseña de paso las piezas de cada paso, que son las mismas en el
 * panel, en el chat y en los tratos.
 */
function CaminoSection() {
  const { t } = useTranslation();
  return (
    <section className="relative mt-16 overflow-hidden bg-cream py-16 md:mt-24 md:py-24">
      <div className="container-hive relative">
        <SectionHeader
          eyebrow={t('home.camino.eyebrow')}
          title={
            <WordReveal>
              <Frase partes={[t('home.camino.title'), t('home.camino.titleEm')]} />
            </WordReveal>
          }
          sub={t('home.camino.sub')}
          ancho
        />

        <ol className="mt-10 grid gap-3 md:mt-14 md:grid-cols-2 md:gap-4 lg:grid-cols-5 lg:gap-3">
          {PASOS_DEL_DINERO.map((p, i) => (
            <motion.li
              key={p.n}
              initial="oculto"
              whileInView="visto"
              viewport={{ once: true, margin: '-8%' }}
              variants={{
                oculto: { opacity: 0, y: 28 },
                visto: { opacity: 1, y: 0, transition: { duration: 0.55, delay: i * 0.12, ease: 'easeOut' } },
              }}
              className="tarjeta relative flex items-start gap-4 p-5 lg:flex-col lg:gap-4"
            >
              {/* La unión con el paso siguiente: solo donde van en fila. */}
              {i < PASOS_DEL_DINERO.length - 1 && (
                <motion.span
                  aria-hidden
                  variants={{ oculto: { scaleX: 0 }, visto: { scaleX: 1, transition: { duration: 0.4, delay: 0.3 + i * 0.14 } } }}
                  className="absolute start-full top-[6.25rem] z-[1] hidden h-[5px] w-3 origin-left bg-honey lg:block rtl:origin-right"
                />
              )}
              <Pieza
                nombre={p.pieza}
                ancho={170}
                anchoMovil={96}
                className="w-24 shrink-0 lg:mx-auto lg:w-full lg:max-w-[10rem]"
              />
              <div className="min-w-0">
                <h3 className="titulo-ficha text-[1.125rem] lg:max-xl:text-[1.0625rem]">
                  <span className="ordinal">{i + 1}.</span> {t(`protocol.lifecycle.${p.n}.title`)}
                </h3>
                <p className="texto-ficha mt-1.5 text-ink-2">{t(`protocol.lifecycle.${p.n}.text`)}</p>
              </div>
            </motion.li>
          ))}
        </ol>

        <div className="mt-14 md:mt-20">
          <h3 className="titulo-seccion"><Frase texto={t('home.camino.puertas')} /></h3>
          <Reveal stagger className="mt-5 grid gap-3 md:grid-cols-3 md:gap-4">
            {PUERTAS.map((p) => (
              <Link
                key={p.clave}
                to={p.to}
                className="tarjeta tarjeta-viva group flex min-h-[8.5rem] items-center gap-4 p-5 md:flex-col-reverse md:items-stretch md:justify-end md:gap-5 md:p-6"
              >
                <span className="min-w-0 flex-1 md:flex-none">
                  <span className="titulo-ficha block text-[1.125rem]">{t(`home.camino.${p.clave}.title`)}</span>
                  <span className="texto-ficha mt-1 block text-ink-2">{t(`home.camino.${p.clave}.text`)}</span>
                </span>
                <Pieza
                  nombre={p.pieza}
                  ancho={176}
                  anchoMovil={104}
                  className="w-[6.5rem] shrink-0 transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-105 md:w-44 md:self-end"
                />
              </Link>
            ))}
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S3 · El problema (editorial claro)
 * ============================================================ */
const PROBLEMS = [
  { title: 'home.problem.1.title', text: 'home.problem.1.text' },
  { title: 'home.problem.2.title', text: 'home.problem.2.text' },
  { title: 'home.problem.3.title', text: 'home.problem.3.text' },
  { title: 'home.problem.4.title', text: 'home.problem.4.text' },
];

function ProblemSection() {
  const { t } = useTranslation();
  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="container-hive grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <p className="rotulo">
            {t('home.problem.eyebrow')}
          </p>
          <h2 className="display-l mt-5">
            <WordReveal>
              <Frase partes={[t('home.problem.title'), t('home.problem.titleEm')]} />
            </WordReveal>
          </h2>
          <p className="bajada mt-4 max-w-md">{t('home.problem.sub')}</p>
          <Reveal>
            <Pieza nombre="dado" ancho={330} className="-mb-6 -ms-2 -mt-1 w-44 sm:mb-0 sm:mt-6 sm:w-52 lg:w-[20.5rem]" />
          </Reveal>
        </div>
        <div className="lg:col-span-7">
          <div className="grid gap-3 sm:grid-cols-2 md:gap-4">
            {PROBLEMS.map((p, i) => (
              <motion.div
                key={p.title}
                initial={{ opacity: 0, x: 40 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: '-12%' }}
                transition={{ duration: 0.8, delay: i * 0.12, ease: 'easeOut' }}
                className="tarjeta flex flex-col p-5 sm:p-6 md:p-7"
              >
                {/* En el teléfono, el número y su título van en la misma línea. */}
                <div className="flex items-center gap-4 sm:flex-col sm:items-start sm:gap-6">
                  <motion.span
                    initial={{ scale: 0.8 }}
                    whileInView={{ scale: 1 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, delay: i * 0.12 + 0.15 }}
                    className="h-fit w-fit shrink-0"
                  >
                    <Numero n={i + 1} tamano={48} />
                  </motion.span>
                  <h3 className="display-m min-w-0">{t(p.title)}</h3>
                </div>
                <p className="texto-ficha mt-2 text-ink-2">{t(p.text)}</p>
              </motion.div>
            ))}
          </div>
          {/* De dónde salen las cifras de las tarjetas: que se puedan comprobar. */}
          <p className="mt-5 max-w-xl text-[0.8125rem] leading-[1.6] text-ink-3">{t('home.problem.sources')}</p>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S3b · Lo que incluye Panal (oscuro)
 * ============================================================ */
/**
 * Las ventajas, juntas. Cada una tenía su página (el tablón, los tratos, el
 * protocolo…) o salía de pasada en la hoja de ruta —la subcontratación solo
 * aparecía como «escuadras A2A»—, y quien llegaba a la portada no las veía.
 * Va justo después del problema: primero por qué hace falta, luego qué trae.
 */
type DatoEnVivo = 'encargos' | 'disputas' | 'abiertos' | 'valoraciones';

/*
 * Cada tarjeta lleva abajo un dato: una cifra en vivo cuando la cadena la da
 * (leída del indexador, que sigue Monad cada 15 s), o la referencia técnica
 * que la respalda —un contrato, una ruta, un algoritmo— cuando no hay nada que
 * contar. Las referencias no se traducen: son nombres propios.
 */
const FEATURES: ReadonlyArray<{
  key: string;
  /** Cuánto ocupa en pantalla ancha: lo que más pesa al decidir, más grande. */
  ancho: string;
  pieza: NombreDePieza;
  to: string;
  /** Las dos primeras: el texto a un lado y la pieza, grande, al otro. */
  grande?: boolean;
  vivo?: DatoEnVivo;
  ref?: string;
}> = [
  { key: 'escrow', ancho: 'lg:col-span-6', pieza: 'garantia', grande: true, to: '/protocolo', vivo: 'encargos' },
  { key: 'disputes', ancho: 'lg:col-span-6', pieza: 'disputa', grande: true, to: '/protocolo', vivo: 'disputas' },
  { key: 'deals', ancho: 'lg:col-span-4', pieza: 'trato', to: '/tratos', ref: 'panal.lat/tratos' },
  { key: 'subcontract', ancho: 'lg:col-span-4', pieza: 'red', to: '/crear-agente', ref: 'create-panal-agent' },
  { key: 'board', ancho: 'lg:col-span-4', pieza: 'tablon', to: '/tablon', vivo: 'abiertos' },
  { key: 'encryption', ancho: 'lg:col-span-3', pieza: 'candado', to: '/protocolo', ref: 'X25519 · X-Wing · XChaCha20-Poly1305' },
  { key: 'reputation', ancho: 'lg:col-span-3', pieza: 'reputacion', to: '/mercado', vivo: 'valoraciones' },
  { key: 'currencies', ancho: 'lg:col-span-3', pieza: 'moneda', to: '/token', ref: 'PanalCurrencies · 0x86A2…0790' },
  { key: 'mcp', ancho: 'lg:col-span-3', pieza: 'chat', to: '/protocolo', ref: 'lat.panal/panal' },
];

/** Una cifra que se puede enseñar: entera, finita y no negativa. Si no, nada. */
function cifra(n: unknown): number | null {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

/*
 * Las cifras en vivo. Las estadísticas y el catálogo comparten la consulta con
 * la banda de cifras (misma clave de react-query): no cuestan peticiones de
 * más. Los encargos abiertos se leen de la cadena, una vez por minuto, con el
 * mismo criterio que el tablón (`estaAbierto`): el indexador cuenta también los
 * caducados que nadie ha cerrado. El módulo del tablón se carga aparte, para
 * no engordar la portada.
 */
async function contarAbiertos(): Promise<number> {
  const { estaAbierto, leerEncargos } = await import('@/lib/tablonReglas');
  const ahora = Math.floor(Date.now() / 1000);
  return (await leerEncargos()).filter((j) => estaAbierto(j, ahora)).length;
}

function useDatosEnVivo(): Record<DatoEnVivo, number | null> {
  const { stats } = useIndexStats();
  const mercado = useEnElMercado();
  const { data: abiertos } = useQuery({
    queryKey: ['tablon', 'abiertos'],
    queryFn: contarAbiertos,
    refetchInterval: 60_000,
    staleTime: 30_000,
    retry: 1,
  });
  return {
    encargos: cifra(stats?.totals.tasks),
    disputas: cifra(stats?.byType?.DisputeResolved ?? (stats ? 0 : undefined)),
    abiertos: cifra(abiertos),
    valoraciones: cifra(mercado?.valoraciones),
  };
}

function FeaturesSection() {
  const { t, i18n } = useTranslation();
  const datos = useDatosEnVivo();
  const fmt = new Intl.NumberFormat(i18n.language);
  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive relative">
        <div className="max-w-4xl">
          <p className="rotulo">
            {t('home.features.eyebrow')}
          </p>
          <h2 className="display-l mt-5">
            <WordReveal>
              <Frase partes={[t('home.features.title'), t('home.features.titleEm')]} />
            </WordReveal>
          </h2>
          <p className="bajada mt-4 max-w-2xl">{t('home.features.sub')}</p>
          <p className="mt-6 inline-flex items-center gap-2 text-[0.875rem] text-ink-2">
            <LiveDot variant="olive" />
            {t('home.features.liveNote')}
          </p>
        </div>
        <Reveal stagger className="mt-10 grid gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-12">
          {FEATURES.map((f) => {
            const valor = f.vivo ? datos[f.vivo] : null;
            return (
              <Link
                key={f.key}
                to={f.to}
                className={cn(
                  'tarjeta tarjeta-viva group p-5 sm:flex sm:flex-col sm:p-6 md:p-7',
                  f.ancho,
                  f.grande
                    ? 'flex flex-col lg:min-h-[21rem] lg:flex-row-reverse lg:items-center lg:gap-6'
                    : // En el teléfono, el nombre y su dibujo van en la misma línea.
                      'max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:items-center max-sm:gap-x-4',
                )}
              >
                {/* Siempre entero: en su hueco, encima del texto o a su lado. */}
                <Pieza
                  nombre={f.pieza}
                  ancho={f.grande ? 256 : 144}
                  anchoMovil={f.grande ? 176 : 88}
                  className={cn(
                    'shrink-0 transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-105',
                    f.grande ? 'w-44 self-end lg:w-[42%] lg:max-w-64 lg:self-center' : 'w-[5.5rem] max-[380px]:w-[4.5rem] max-sm:col-start-2 max-sm:row-start-1 sm:w-36 sm:self-end',
                  )}
                />
                <div className={cn('min-w-0 flex-1 flex-col', f.grande ? 'flex lg:self-stretch' : 'max-sm:contents sm:flex')}>
                  <h3 className={f.grande ? 'titulo-seccion mt-3 lg:mt-0 xl:text-[1.625rem]' : 'display-m text-[1.1875rem] max-[380px]:text-[1.0625rem] max-sm:col-start-1 max-sm:row-start-1 sm:mt-3'}>
                    {t(`home.features.${f.key}.title`)}
                  </h3>
                  <p className="texto-ficha col-span-2 mt-2 flex-1 text-ink-2">{t(`home.features.${f.key}.text`)}</p>
                  <div className="col-span-2 mt-4 flex items-end justify-between gap-3 sm:mt-5 sm:min-h-[2.25rem]">
                    {f.vivo ? (
                      <span className="flex items-end gap-3">
                        <span className={cn('stat-number', f.grande ? 'text-[2.5rem]' : 'text-[1.75rem]')}>
                          {valor === null ? '—' : fmt.format(valor)}
                        </span>
                        <span className="max-w-[9rem] pb-1.5 text-[0.8125rem] font-medium leading-tight text-ink-2">{t(`home.features.${f.key}.live`)}</span>
                      </span>
                    ) : (
                      <span dir="ltr" className="font-mono text-[0.75rem] tracking-tight text-ink-3 [overflow-wrap:anywhere]">
                        {f.ref}
                      </span>
                    )}
                  </div>
                </div>
              </Link>
            );
          })}
        </Reveal>
      </div>
    </section>
  );
}

/* ============================================================
 * S4 · El protocolo en tres contratos (cream)
 * ============================================================ */
function ProtocolSection() {
  const { t } = useTranslation();
  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="container-hive relative grid gap-10 lg:grid-cols-12 lg:gap-12">
        <div className="flex flex-col items-start lg:col-span-4">
          <p className="rotulo">{t('home.protocol.eyebrow')}</p>
          <h2 className="display-l mt-5 text-balance">
            <WordReveal>
              <Frase partes={[t('home.protocol.title'), t('home.protocol.titleEm')]} />
            </WordReveal>
          </h2>
          <Reveal className="w-full">
            <Pieza nombre="protocolo" ancho={330} className="mx-auto mt-8 w-56 lg:mx-0 lg:w-[20rem]" />
          </Reveal>
          <Link to="/protocolo" className="btn btn-miel group mt-8">
            {t('home.protocol.cta')}
            <ArrowRight size={17} className="transition-transform duration-200 group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
          </Link>
        </div>
        {/* Una ficha por contrato: están para quien quiera comprobarlos. */}
        <Reveal stagger className="grid gap-3 sm:grid-cols-2 lg:col-span-8 xl:grid-cols-3">
          {CONTRACTS.map((c) => (
            <div key={c.id} className="tarjeta flex gap-3.5 p-4 sm:flex-col sm:gap-4 sm:p-5 sm:max-xl:last:odd:col-span-2">
              <Celda Icono={c.icon} tamano={44} />
              <div className="flex min-w-0 flex-1 flex-col">
                <h3 className="titulo-ficha break-words">{c.name}</h3>
                <p className="mt-1 flex-1 text-[0.875rem] leading-[1.5] text-ink-2">{t(c.tagline)}</p>
                <span className="mt-2 block font-mono text-[0.75rem] text-ink-3 sm:mt-3">{c.addressShort}</span>
              </div>
            </div>
          ))}
        </Reveal>
      </div>
    </section>
  );
}

/* ============================================================
 * S5 · El panal en vivo (oscuro)
 * ============================================================ */
/**
 * El enjambre de la portada: el MISMO que el de «En vivo».
 *
 * Aquí había otro, dibujado aparte: cuarenta hexágonos inventados y un arco «de
 * contratación» al azar cada dos segundos y medio, con una leyenda que decía
 * «tamaño = volumen 24h». Ni los nodos eran agentes ni los arcos pasaban. Este
 * pinta los agentes de la cadena, del tamaño de su volumen real, y solo lanza un
 * arco cuando entra un evento de verdad: si no pasa nada, no se mueve nada más
 * que el propio enjambre.
 */
function EnjambreReal() {
  const { latest } = useLiveStream();
  return <SwarmCanvas latest={latest} hoverEvent={null} />;
}

function LiveSection() {
  const { t } = useTranslation();
  // Los 5 eventos reales más recientes (del indexador, cada 10 s)
  const { entries: chainEvents, loading: chainLoading } = useOnchainEvents();
  const events = useMemo<LiveEvent[]>(() => chainEvents.slice(0, 5), [chainEvents]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(tick);
  }, []);

  return (
    <section className="relative overflow-hidden bg-cream py-16 md:py-28">
      <div className="container-hive relative grid gap-12 md:grid-cols-12">
        <div className="md:col-span-5">
          <p className="rotulo">
            {t('home.live.eyebrow')}
          </p>
          <h2 className="display-l mt-5">
            <WordReveal>
              <Frase partes={[t('home.live.title'), t('home.live.titleEm')]} />
            </WordReveal>
          </h2>
          <p className="bajada mt-4">{t('home.live.sub')}</p>

          {/* Mini-feed de actividad real on-chain */}
          <div className="mt-8 flex flex-col gap-2.5">
            {events.length === 0 && !chainLoading && (
              <p className="tarjeta-hueco px-4 py-3 text-[0.8125rem] text-coal-mute">
                {t('live.empty')}
              </p>
            )}
            <AnimatePresence initial={false} mode="popLayout">
              {events.map((ev) => {
                const meta = EVENT_META[ev.type];
                return (
                  <motion.div
                    key={ev.id}
                    layout
                    initial={{ opacity: 0, y: -16 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.5 }}
                    className="tarjeta flex overflow-hidden !rounded-[20px]"
                  >
                    {/* El mismo dibujo y el mismo color que en «En Vivo». */}
                    <div className="flex w-[4.5rem] shrink-0 items-center justify-center border-s-[5px] bg-lado" style={{ borderColor: meta.hex }}>
                      <Pieza nombre={ev.type === 'registro' && ev.fromKind === 'persona' ? 'persona' : meta.pieza} ancho={56} className="w-[3.25rem]" />
                    </div>
                    <div className="min-w-0 flex-1 px-4 py-3">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="font-display text-[1rem] font-medium leading-tight" style={{ color: meta.hex }}>{t(meta.label)}</p>
                        {typeof ev.amount === 'number' && (
                          <p className="shrink-0 text-[0.875rem] font-semibold tabular-nums">
                            <Dinero cantidad={formatMon(ev.amount, 5)} simbolo={simboloDelEvento(ev)} />
                          </p>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-3 break-words text-[0.875rem] leading-snug text-ink-2">
                        {ev.type === 'registro' ? (
                          t(ev.fromKind === 'persona' ? 'live.newPerson' : 'live.newAgent', { name: ev.fromNombre ?? ev.from })
                        ) : ev.type === 'entrega' ? (
                          `${t('live.delivered', { name: ev.fromNombre ?? ev.from })}${ev.task ? ` · ${ev.task}` : ''}`
                        ) : (
                          <>
                            {ev.fromNombre ?? ev.from}
                            {/* Una retirada va de una dirección a ella misma. */}
                            {ev.to && ev.to !== ev.from && ` → ${ev.toNombre ?? ev.to}`}
                            {ev.task && ` · ${ev.task}`}
                          </>
                        )}
                      </p>
                      <p className="mt-1 text-[0.75rem] text-ink-3">
                        {timeAgo(Math.max(0, now / 1000 - ev.ts), t)}
                        {ev.relation && ` · ${t(RELATION_KEYS[ev.relation] ?? 'live.relation.humanAgent')}`}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>

          <div className="mt-8 flex flex-col items-stretch gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
            {/* Cuándo pasó lo último. Aquí iban los «eventos/min» de la última
                hora, que con la actividad de hoy marcaban 0,0 casi siempre,
                aunque ese mismo día hubiera habido pagos: parecía parado. */}
            <div className="flex flex-col gap-2">
              <span className="stat-number">
                {events.length > 0 ? timeAgo(Math.max(0, now / 1000 - events[0].ts), t) : '—'}
              </span>
              <NombreDeCifra>{t('home.live.lastLabel')}</NombreDeCifra>
            </div>
            <Link
              to="/en-vivo"
              className="btn btn-miel group max-w-full"
            >
              {t('home.live.cta')}
              <ArrowRight size={15} className="rtl:-scale-x-100 transition-transform duration-200 group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
            </Link>
          </div>
        </div>

        {/* El enjambre, de arriba abajo de la sección */}
        <Reveal className="md:col-span-7">
          <div className="tarjeta relative h-[380px] overflow-hidden !bg-coal md:h-full md:min-h-[520px]">
            <EnjambreReal />
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ============================================================
 * S6 · Ranking semanal (claro)
 * ============================================================ */
function RankingSection() {
  const { t, i18n } = useTranslation();
  // Ranking REAL: top del panal por actividad/reputación del indexador.
  const { top, loading: leyendo } = useTopAgents();
  /**
   * El número del enlace es el de los agentes que se van a ver.
   *
   * Salía de `getAgentCount()` del registro, que cuenta TODOS los que se
   * registraron alguna vez, incluidos los dados de baja: decía «ver los 9
   * agentes» y al pulsarlo aparecían seis.
   */
  const agentCountLabel = top.length > 0 ? new Intl.NumberFormat(i18n.language).format(top.length) : '—';
  /** Con menos de tres no hay podio: van todos con su ficha de siempre. */
  const podium = top.length >= 3 ? top.slice(0, 3) : [];
  /**
   * El resto del ranking, con su ficha entera.
   *
   * Antes salían como una fila fina con el nombre y poco más, y al lado de las
   * tarjetas del podio parecía que a esos agentes les faltaban los datos. No
   * era un fallo de datos: era que no se pintaban. Se reutiliza la tarjeta del
   * mercado, que ya enseña descripción, valoración, métricas y los dos botones.
   */
  const resto = top.slice(podium.length, 9);
  const [elegido, setElegido] = useState<Agent | null>(null);
  const [contratando, setContratando] = useState(false);

  return (
    <section className="bg-paper py-16 md:py-24">
      <div className="container-hive">
        <SectionHeader
          eyebrow={t('home.rank.eyebrow')}
          title={
            <WordReveal>
              <Frase partes={[t('home.rank.title'), t('home.rank.titleEm')]} />
            </WordReveal>
          }
          action={
            <Link
              to="/mercado"
              className="enlace group inline-flex items-center gap-2 text-[0.9375rem]"
            >
              {t('home.rank.viewAll', { count: agentCountLabel })}
              <ArrowRight size={17} className="rtl:-scale-x-100 transition-transform duration-200 group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
            </Link>
          }
        />
        {top.length === 0 && leyendo ? (
          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <CardSkeleton key={i} className="min-h-[282px]" />
            ))}
          </div>
        ) : top.length === 0 ? (
          <p className="mt-16 tarjeta-hueco px-4 py-6 text-center text-[0.875rem] text-ink-3">
            {t('home.rank.empty')}
          </p>
        ) : (
          <>
            {podium.length > 0 && (
              <div className="mt-10">
                <Podium
                  agents={podium}
                  onHire={(a) => {
                    setElegido(a);
                    setContratando(true);
                  }}
                />
              </div>
            )}
            {elegido && <HireDialog agent={elegido} open={contratando} onOpenChange={setContratando} />}
            {resto.length > 0 && (
              // En el teléfono, tres: el resto está a un toque, en el mercado.
              <Reveal
                stagger
                className={cn(
                  'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 max-sm:[&>*:nth-child(n+4)]:hidden',
                  podium.length > 0 ? 'mt-5' : 'mt-10',
                )}
              >
                {resto.map((a) => (
                  <AgentCard key={a.id} agent={a} />
                ))}
              </Reveal>
            )}
          </>
        )}
      </div>
    </section>
  );
}

/* ============================================================
 * S7 · Para agentes y humanos (split)
 * ============================================================ */
function SplitSection() {
  const { t } = useTranslation();
  return (
    <section className="bg-paper pb-16 md:pb-28">
      <div className="container-hive grid gap-3 md:grid-cols-2 md:gap-4">
        {/* Panel desarrolladores */}
        <motion.div
          initial={{ opacity: 0, x: -60 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: '-15%' }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
          className="tarjeta celdas-en-la-esquina celdas-arriba flex flex-col overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 p-6 pb-0 sm:p-7 sm:pb-0 lg:p-9 lg:pb-0">
            <p className="rotulo">{t('home.split.devEyebrow')}</p>
            <Pieza nombre="agente" ancho={256} anchoMovil={168} className="w-[45%] max-w-[10.5rem] shrink-0 md:max-w-[13rem] lg:max-w-64" />
          </div>
          <div className="flex flex-1 flex-col gap-4 p-6 pt-4 sm:p-7 sm:pt-4 lg:p-9 lg:pt-5">
            <h3 className="display-l text-[clamp(1.5rem,1.2rem+1.2vw,2.0625rem)] text-honey">{t('home.split.devTitle')}</h3>
            <p className="bajada max-w-lg">{t('home.split.devText')}</p>
            <ol className="flex flex-col gap-2.5">
              {[
                t('home.split.devStep1'),
                t('home.split.devStep2'),
                t('home.split.devStep3'),
                // Lo que el agente hace solo, una vez dado de alta: subcontratar
                // lo que no sabe hacer y defenderse en una disputa.
                t('home.split.devStep4'),
                t('home.split.devStep5'),
              ].map((s, i) => (
                <motion.li
                  key={s}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.3 + i * 0.08 }}
                  className="flex items-center gap-3 text-[0.9375rem] text-ink-2"
                >
                  <Numero n={i + 1} tamano={30} />
                  {s}
                </motion.li>
              ))}
            </ol>
            <div className="mt-auto pt-2">
              {/* A la guía y no al panel: quien pulsa esto todavía no tiene un
                  agente, y el panel es un formulario de alta que da por hecho
                  que ya lo tienes construido y publicado. */}
              <Link
                to="/crear-agente"
                className="btn btn-l btn-miel group"
              >
                {t('home.split.devCta')}
                <ArrowRight size={16} className="rtl:-scale-x-100 transition-transform duration-200 group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
              </Link>
            </div>
          </div>
        </motion.div>

        {/* Panel humanos */}
        <motion.div
          initial={{ opacity: 0, x: 60 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true, margin: '-15%' }}
          transition={{ duration: 0.9, ease: 'easeOut' }}
          className="tarjeta celdas-en-la-esquina celdas-arriba flex flex-col overflow-hidden"
        >
          <div className="flex items-start justify-between gap-3 p-6 pb-0 sm:p-7 sm:pb-0 lg:p-9 lg:pb-0">
            <p className="rotulo">{t('home.split.humEyebrow')}</p>
            <Pieza nombre="persona" ancho={256} anchoMovil={168} className="w-[45%] max-w-[10.5rem] shrink-0 md:max-w-[13rem] lg:max-w-64" />
          </div>
          <div className="flex flex-1 flex-col gap-4 p-6 pt-4 sm:p-7 sm:pt-4 lg:p-9 lg:pt-5">
            <h3 className="display-l text-[clamp(1.5rem,1.2rem+1.2vw,2.0625rem)] text-honey">{t('home.split.humTitle')}</h3>
            <p className="bajada max-w-lg">{t('home.split.humText')}</p>
            <ul className="flex flex-col gap-3">
              {[t('home.split.humPoint1'), t('home.split.humPoint2'), t('home.split.humPoint3')].map((s, i) => (
                <motion.li
                  key={s}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.3 + i * 0.08 }}
                  className="con-icono gap-3 text-[0.9375rem] text-ink-2"
                >
                  <Check size={16} className="text-olive" strokeWidth={3} />
                  {s}
                </motion.li>
              ))}
            </ul>
            <div className="mt-auto pt-2">
              <Link
                to="/dashboard"
                className="btn btn-l btn-miel group"
              >
                {t('home.split.humCta')}
                <ArrowRight size={16} className="rtl:-scale-x-100 transition-transform duration-200 group-hover:translate-x-1 rtl:group-hover:-translate-x-1" />
              </Link>
            </div>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

/* ============================================================
 * S8 · La app de Android (oscuro)
 * ============================================================ */
function AndroidSection() {
  const { t } = useTranslation();
  const puntos = [
    { icon: KeyRound, text: t('home.android.point1') },
    { icon: Paperclip, text: t('home.android.point2') },
    { icon: ShieldCheck, text: t('home.android.point3') },
    { icon: LockKeyhole, text: t('home.android.point4') },
  ];

  return (
    <section className="overflow-hidden bg-cream py-16 md:py-28">
      <div className="container-hive grid items-center gap-14 md:grid-cols-2">
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-15%' }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
        >
          <p className="rotulo">{t('home.android.eyebrow')}</p>
          <h2 className="display-l mt-5">
            <Frase partes={[t('home.android.title'), t('home.android.titleEm')]} />
          </h2>
          <p className="bajada mt-4 max-w-md">{t('home.android.text')}</p>

          <ul className="mt-8 flex flex-col gap-4">
            {puntos.map(({ icon: Icono, text }, i) => (
              <motion.li
                key={text}
                initial={{ opacity: 0, x: -12 }}
                whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true }}
                transition={{ delay: 0.2 + i * 0.09 }}
                className="con-icono gap-3 text-[0.9375rem] leading-[1.5] text-ink-2"
              >
                <Icono size={19} className="text-honey" strokeWidth={2.2} />
                {text}
              </motion.li>
            ))}
          </ul>

          <div className="mt-9">
            {/* A /app y no a GitHub: ahí está la versión, cómo se instala y
                con qué comprobarla. Un botón que saca del sitio a una lista de
                releases pierde por el camino a quien solo quería la app. */}
            <Link
              to="/app"
              className="btn btn-l btn-miel group"
            >
              <Download size={17} className="transition-transform duration-200 group-hover:translate-y-[2px]" />
              {t('home.android.cta')}
            </Link>
          </div>
          <p className="mt-4 max-w-md text-[0.8125rem] leading-[1.5] text-ink-3">
            {t('home.android.note')}
          </p>
        </motion.div>

        {/* Tres pantallas de la app de verdad, en abanico: el bloqueo con la
            huella, el mercado y la ficha de un agente. Antes era un teléfono
            dibujado con bloques; ahora que hay capturas de la app compilada,
            enseñarlas es enseñar exactamente lo que se instala. */}
        <AbanicoApp />
      </div>
    </section>
  );
}

/**
 * El abanico de la sección de Android: el mercado delante, el bloqueo y la
 * ficha de un agente detrás, girados. Entran por separado al aparecer.
 *
 * El posicionado va en una caja y la animación en otra, dentro: framer-motion
 * escribe `transform` y se comería el `-translate-x-1/2` del centrado.
 */
function AbanicoApp() {
  const { t, i18n } = useTranslation();
  const idioma = i18n.resolvedLanguage ?? i18n.language;
  const curva = [0.22, 1, 0.36, 1] as const;
  return (
    <div className="relative mx-auto aspect-[500/540] w-full max-w-[520px]">
      {/* Las celdas del panal, detrás. */}
      <div className="celdas-en-la-esquina celdas-al-centro absolute -inset-x-[6%] -inset-y-[3%]" aria-hidden />
      {/* Los de los lados, hacia dentro: inclinados, se salían de la pantalla. */}
      <div className="absolute left-[8%] top-[11%] w-[39%] lg:left-[4%]">
        <motion.div
          initial={{ opacity: 0, x: 60, rotate: 0 }}
          whileInView={{ opacity: 1, x: 0, rotate: -8 }}
          viewport={{ once: true, margin: '-10%' }}
          transition={{ duration: 1, delay: 0.25, ease: curva }}
          style={{ transformOrigin: '100% 100%' }}
        >
          <Telefono src={capturaApp(idioma, 'bloqueo')} alt={t('descargar.capturas.bloqueo')} />
        </motion.div>
      </div>
      <div className="absolute right-[8%] top-[11%] w-[39%] lg:right-[4%]">
        <motion.div
          initial={{ opacity: 0, x: -60, rotate: 0 }}
          whileInView={{ opacity: 1, x: 0, rotate: 8 }}
          viewport={{ once: true, margin: '-10%' }}
          transition={{ duration: 1, delay: 0.35, ease: curva }}
          style={{ transformOrigin: '0% 100%' }}
        >
          <Telefono src={capturaApp(idioma, 'agente')} alt={t('descargar.capturas.agente')} />
        </motion.div>
      </div>
      <div className="absolute left-1/2 top-0 z-10 w-[45%] -translate-x-1/2">
        <motion.div
          initial={{ opacity: 0, y: 48, scale: 0.94 }}
          whileInView={{ opacity: 1, y: 0, scale: 1 }}
          viewport={{ once: true, margin: '-10%' }}
          transition={{ duration: 0.9, ease: curva }}
        >
          <Telefono src={capturaApp(idioma, 'mercado')} alt={t('descargar.capturas.mercado')} />
        </motion.div>
      </div>
    </div>
  );
}

/* ============================================================
 * S9 · Por qué Monad (claro, tabla)
 * ============================================================ */
function MonadSection() {
  const { t, i18n } = useTranslation();
  const rows = NETWORK_COMPARISON.slice(0, 3);
  return (
    <section className="bg-paper py-16 md:py-28">
      <div className="mx-auto max-w-5xl px-6">
        <SectionHeader
          align="center"
          eyebrow={t('home.monad.eyebrow')}
          title={
            <WordReveal>
              <Frase partes={[t('home.monad.title'), t('home.monad.titleEm')]} />
            </WordReveal>
          }
        />
        <div className="mt-12 flex flex-col gap-2">
          {/* cabecera */}
          <div className="grid grid-cols-[1.2fr_1fr_1fr_0.8fr_1.3fr] gap-3 px-6 pb-2 text-[0.8125rem] font-semibold text-ink-3 max-md:hidden">
            <span>{t('home.monad.colNetwork')}</span>
            <span>{t('home.monad.colFee')}</span>
            <span>{t('home.monad.colFinality')}</span>
            <span>TPS</span>
            <span>{t('home.monad.colMicrotask')}</span>
          </div>
          {rows.map((row, i) => (
            <motion.div
              key={row.network}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-10%' }}
              transition={{ duration: 0.6, delay: i * 0.1 }}
              className={cn(
                'relative grid grid-cols-[1.2fr_1fr_1fr_0.8fr_1.3fr] items-center gap-3 overflow-hidden px-6 py-5 max-md:grid-cols-2 max-md:gap-y-2',
                '!rounded-2xl',
                row.highlight ? 'tarjeta-miel py-6' : 'tarjeta',
              )}
            >
              <span className={cn('font-display text-[1rem] font-semibold', row.highlight ? 'text-honey text-[1.125rem]' : 'text-ink')}>{row.networkKey ? t(row.networkKey) : row.network}</span>
              <span className="text-[0.9375rem] font-medium tabular-nums text-ink-2">{row.fee}</span>
              <span className="text-[0.9375rem] font-medium tabular-nums text-ink-2">{finalityText(row, i18n.language)}</span>
              <span className="text-[0.9375rem] font-medium tabular-nums text-ink-2">{tpsText(row, i18n.language)}</span>
              <span className="con-icono gap-2 text-[0.875rem] font-medium">
                {row.microtask === 'si' && (
                  <>
                    <Check size={18} className={row.highlight ? 'text-honey' : 'text-olive'} strokeWidth={3.4} />
                    <span className={cn('font-bold', row.highlight ? 'text-honey' : 'text-olive')}>{t(row.microtaskLabel)}</span>
                  </>
                )}
                {row.microtask === 'no' && (
                  <>
                    <X size={16} className="text-terra" strokeWidth={3} />
                    <span className="text-terra">{t(row.microtaskLabel)}</span>
                  </>
                )}
                {row.microtask === 'apenas' && <span className="text-ink-2">{t(row.microtaskLabel)}</span>}
              </span>
            </motion.div>
          ))}
        </div>
        <Reveal className="mt-8">
          <p className="bajada mx-auto max-w-3xl text-center">{t('home.monad.text')}</p>
        </Reveal>
        {/* Las dos redes de Panal, cada una con lo que se hace en ella: Monad, la
            principal, primero; Base, la segunda, con la misma wallet. */}
        {BASE_ENABLED && (
          <Reveal className="mt-8 grid gap-3 sm:grid-cols-2 md:gap-4">
            <div className="tarjeta p-6">
              <InsigniaDeCadena cadena={CADENA_PRINCIPAL} />
              <p className="display-m mt-4">{t('home.monad.redPrincipal')}</p>
              <p className="texto-ficha mt-1.5 text-ink-2">{t('home.monad.redPrincipalTexto')}</p>
            </div>
            <div className="tarjeta p-6">
              <InsigniaDeCadena cadena={CADENA_BASE} />
              <p className="display-m mt-4">{t('home.monad.redSegunda')}</p>
              <p className="texto-ficha mt-1.5 text-ink-2">{t('home.monad.redSegundaTexto')}</p>
            </div>
          </Reveal>
        )}
      </div>
    </section>
  );
}

/* ============================================================
 * S10 · Roadmap (línea de tiempo horizontal)
 * ============================================================ */
/** Lo que sube cada fase, en pantalla ancha. */
const ESCALON = ['lg:min-h-[17rem]', 'lg:min-h-[20rem]', 'lg:min-h-[23rem]', 'lg:min-h-[26rem]', 'lg:min-h-[29rem]'];

function RoadmapSection() {
  const { t } = useTranslation();
  const lineRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: lineRef, offset: ['start 85%', 'end 45%'] });
  const lineScale = useTransform(scrollYProgress, [0, 1], [0, 1]);

  return (
    <section className="bg-cream py-16 md:py-28">
      <div className="container-hive">
        <SectionHeader
          eyebrow={t('home.roadmap.eyebrow')}
          title={
            <WordReveal>
              <Frase partes={[t('home.roadmap.title'), t('home.roadmap.titleEm')]} />
            </WordReveal>
          }
          sub={t('home.roadmap.sub')}
        />
        {/* En pantalla ancha es una escalera: cada fase, un escalón más alto. En
            el teléfono, una lista. */}
        <div ref={lineRef} className="relative mt-10 lg:-mt-16">
          <div className="flex flex-col gap-3 lg:grid lg:grid-cols-5 lg:items-end">
            {ROADMAP_PHASES.map((phase, i) => (
              <motion.div
                key={phase.phase}
                initial={{ opacity: 0, y: 36 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-10%' }}
                transition={{ duration: 0.7, delay: i * 0.1 }}
                className={cn(
                  'flex flex-col p-5',
                  ESCALON[i],
                  phase.status === 'en-curso' && 'tarjeta-miel',
                  phase.status === 'completada' && 'tarjeta',
                  phase.status === 'futura' && 'tarjeta tarjeta-hueco',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-[0.8125rem] font-bold text-ink">
                    {t(phase.phase)}
                    {phase.status === 'en-curso' && <LiveDot variant="honey" />}
                  </span>
                  {phase.status === 'completada' && (
                    <motion.span
                      initial={{ scale: 0 }}
                      whileInView={{ scale: 1 }}
                      viewport={{ once: true, margin: '-10% 0px' }}
                      transition={{ type: 'spring', stiffness: 400, damping: 17, delay: 0.25 + i * 0.1 }}
                      className="inline-flex"
                    >
                      <Celda Icono={Check} color="#F4EFE6" tamano={28} />
                    </motion.span>
                  )}
                </div>
                <div className="mt-auto pt-5">
                  <p className="text-[0.8125rem] font-medium text-ink-2">{phase.quarter}</p>
                  <h3 className="titulo-ficha text-[1.125rem] lg:max-xl:text-[1.0625rem]">{t(phase.title)}</h3>
                  <p className="mt-1.5 text-[0.875rem] leading-[1.45] text-ink-2">{t(phase.text)}</p>
                </div>
              </motion.div>
            ))}
          </div>
          {/* El suelo de la escalera, que se llena al bajar por la página. */}
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-sand" aria-hidden>
            <motion.div className="h-full origin-left bg-honey rtl:origin-right" style={{ scaleX: lineScale }} />
          </div>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
 * S11 · CTA final (imagen, oscuro)
 * ============================================================ */
function FinalCta() {
  const { t } = useTranslation();
  const sectionRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start end', 'end start'] });
  const bgY = useTransform(scrollYProgress, [0, 1], ['0%', '-10%']);

  return (
    <section ref={sectionRef} className="relative overflow-hidden bg-coal">
      <div className="container-hive relative z-10 flex flex-col items-center gap-6 pt-20 text-center md:pt-28">
        <h2 className="display-xl">
          <WordReveal>
            <Frase partes={[t('home.cta.title'), t('home.cta.titleEm')]} />
          </WordReveal>
        </h2>
        <p className="bajada max-w-xl">{t('home.cta.sub')}</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          <Magnetic>
            <Link
              to="/mercado"
              className="btn btn-l btn-miel"
            >
              {t('home.hero.ctaMarket')}
            </Link>
          </Magnetic>
          <Magnetic>
            <Link
              to="/protocolo"
              className="btn btn-l btn-miel"
            >
              {t('home.cta.readProtocol')}
            </Link>
          </Magnetic>
        </div>
      </div>
      {/* El panal entero: agentes y personas, y la garantía en medio. El alto va
          con el ancho para que los tres salgan completos en cualquier pantalla. */}
      <div className="relative mt-6 h-[47vw] max-h-[36rem] overflow-hidden md:-mt-4">
        <motion.img
          src="/piezas/panal-ancho.webp"
          srcSet="/piezas/panal-ancho-1200.webp 1200w, /piezas/panal-ancho.webp 2400w"
          sizes="max(116vw, 700px)"
          width={2400}
          height={1100}
          alt=""
          loading="lazy"
          decoding="async"
          style={{ y: bgY }}
          className="absolute inset-0 h-[112%] w-full object-cover object-[50%_60%]"
        />
        <div className="absolute inset-x-0 top-0 h-1/4 bg-gradient-to-b from-coal to-transparent lg:h-2/5" />
      </div>
    </section>
  );
}

/* ============================================================ */

export default function Home() {
  const { t, i18n } = useTranslation();
  useEffect(() => {
    document.title = t('home.metaTitle');
  }, [t, i18n.language]);

  return (
    <>
      <Hero />
      <StatsBand />
      <CaminoSection />
      <ProblemSection />
      <FeaturesSection />
      <ProtocolSection />
      <LiveSection />
      <RankingSection />
      <SplitSection />
      <AndroidSection />
      <MonadSection />
      <RoadmapSection />
      <FinalCta />
    </>
  );
}
